// Snowfall. One draw call per layer, zero per-frame CPU work: the fall and unified
// wind drift are computed in the vertex shader with seamless volume wrapping.
import * as THREE from 'three';
import { dotTexture, flakeTexture } from './textures.js';

const HEIGHT = 15;

function layer(ctx, { count, radius, minSize, maxSize, minSpeed, maxSpeed, map, opacity, blending, maxPx = 14, nearFade = 0.6 }) {
  const pos = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const phase = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = Math.random() * HEIGHT;
    pos[i * 3 + 2] = Math.sin(a) * r;
    const depth = Math.random();              // 0 far .. 1 near
    size[i] = minSize + (maxSize - minSize) * depth * depth;
    speed[i] = minSpeed + (maxSpeed - minSpeed) * depth;
    phase[i] = Math.random() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const uniforms = {
    uTime: { value: 0 }, uFall: { value: 0 }, uHeight: { value: HEIGHT },
    uRadius: { value: radius },
    uWind: { value: new THREE.Vector2(0, 0) },
    uWindOffset: { value: new THREE.Vector2(0, 0) },
    uPxPerUnit: { value: 1500 },
    uMaxPx: { value: maxPx },
    uNearFade: { value: nearFade },
    uOpacity: { value: opacity }, uBaseOpacity: { value: opacity },
    uWeatherOpacity: { value: 1.0 },
    uMap: { value: map },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms,
    blending: blending || THREE.NormalBlending,
    vertexShader: `
      attribute float aSpeed; attribute float aPhase; attribute float aSize;
      uniform float uTime; uniform float uFall; uniform float uHeight; uniform float uRadius;
      uniform vec2 uWind; uniform vec2 uWindOffset;
      uniform float uPxPerUnit; uniform float uMaxPx; uniform float uNearFade;
      varying float vAlpha;
      void main(){
        vec3 p = position;
        float fall = mod(p.y - uFall * aSpeed, uHeight);
        float span = uRadius * 2.0;
        float fallDist = uHeight - fall;
        float swayX = sin(uTime * 0.33 + aPhase) * 0.38 + sin(uTime * 0.11 + aPhase * 2.0) * 0.55;
        float swayZ = cos(uTime * 0.27 + aPhase * 1.7) * 0.38;
        float driftScale = 0.65 + 0.55 * aSpeed;
        p.y = fall;
        p.x = mod(p.x + swayX + uWindOffset.x * driftScale + uWind.x * fallDist * 0.22 + uRadius, span) - uRadius;
        p.z = mod(p.z + swayZ + uWindOffset.y * driftScale + uWind.y * fallDist * 0.22 + uRadius, span) - uRadius;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        // a flake drifting right up to the lens must never become a screen-filling blob
        gl_PointSize = min(aSize * uPxPerUnit / max(0.5, -mv.z), uMaxPx);
        vAlpha = smoothstep(0.0, 0.7, fall) * smoothstep(uHeight, uHeight - 1.6, fall)
               * smoothstep(uNearFade, uNearFade + 2.2, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform float uOpacity; uniform float uWeatherOpacity; varying float vAlpha;
      void main(){
        vec4 t = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(t.rgb, t.a * vAlpha * uOpacity * uWeatherOpacity);
      }`,
    defines: { },
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  ctx.scene.add(points);
  return uniforms;
}

export function buildSnow(ctx) {
  const { q } = ctx;
  ctx.snowUniforms = [
    layer(ctx, {
      count: q.snowMid + q.snowFar, radius: 19, minSize: 0.024, maxSize: 0.072,
      minSpeed: 0.35, maxSpeed: 1.05, map: dotTexture(), opacity: 0.58,
      maxPx: 6 * ctx.q.dpr, nearFade: 0.8,
    }),
    // a few big crystals that drift close to the lens
    layer(ctx, {
      count: q.snowNear, radius: 12, minSize: 0.055, maxSize: 0.12,
      minSpeed: 0.75, maxSpeed: 1.5, map: flakeTexture(), opacity: 0.26,
      blending: THREE.AdditiveBlending,
      maxPx: 14 * ctx.q.dpr, nearFade: 1.6,
    }),
  ];
}
