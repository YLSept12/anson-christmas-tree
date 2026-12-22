// The 1,146 warm light points that make the fir glow: 286 larger "hero"
// points spiralling up the crown + 860 smaller filler points, all drawn as
// one additive point cloud with a custom shader (filament, glass bulb, soft
// aura, random four-point glints). Supports per-point phases, bottom-to-top
// ignition, three modes (warm gold / golden wave / vintage multicolor) and a
// starburst boost.
import * as THREE from '/vendor/three.module.min.js';
import { TREE, TREE_H, radiusAt } from './treeShape.js';
import { seededRandom } from './fir.js';

const TAU = Math.PI * 2;
export const LIGHT_COUNTS = { large: 286, small: 860, total: 1146 };

export function createTreeLights(ctx) {
  const largeRnd = seededRandom(18091224);
  const smallRnd = seededRandom(12241908);
  const count = LIGHT_COUNTS.total;
  const pos = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const size = new Float32Array(count);
  const heightNorm = new Float32Array(count);
  const altColor = new Float32Array(count * 3);

  // Low-saturation vintage accents for mode 2: warm red, brass, sage, dusty
  // blue, candle cream.
  const accents = [0xc65a4a, 0xd9a25e, 0x7fa887, 0x7896c2, 0xead9b8]
    .map((hex) => new THREE.Color(hex));

  let k = 0;
  // 286 larger lights: golden-angle spiral, bottom-weighted height distribution
  for (let i = 0; i < LIGHT_COUNTS.large; i++) {
    const h = 0.075 + 0.865 * (1 - Math.sqrt(largeRnd()));
    const theta = (i * 2.3999632 + largeRnd() * 0.32) % TAU;
    const r = radiusAt(h, theta) * (0.971 + 0.078 * largeRnd());
    pos[k * 3] = Math.cos(theta) * r;
    pos[k * 3 + 1] = TREE.baseY + h * TREE_H;
    pos[k * 3 + 2] = Math.sin(theta) * r;
    phase[k] = largeRnd() * TAU;
    size[k] = 0.69 + 0.51 * largeRnd() + 0.22 * Math.pow(largeRnd(), 3);
    heightNorm[k] = h;
    const ac = accents[i % accents.length];
    altColor[k * 3] = ac.r; altColor[k * 3 + 1] = ac.g; altColor[k * 3 + 2] = ac.b;
    k++;
  }
  // 860 smaller points: spiral fill concentrated through the inner/mid crown
  for (let i = 0; i < LIGHT_COUNTS.small; i++) {
    const h = 0.035 + 0.945 * (1 - Math.sqrt(smallRnd()));
    const theta = i * 2.39996 + smallRnd() * 0.71;
    const r = radiusAt(h, theta) * (0.91 + 0.2 * smallRnd());
    pos[k * 3] = Math.cos(theta) * r;
    pos[k * 3 + 1] = TREE.baseY + h * TREE_H;
    pos[k * 3 + 2] = Math.sin(theta) * r;
    phase[k] = smallRnd() * TAU;
    size[k] = 0.27 + 0.24 * smallRnd() + 0.14 * Math.pow(smallRnd(), 3);
    heightNorm[k] = h;
    const ac = accents[(i + 2) % accents.length];
    altColor[k * 3] = ac.r; altColor[k * 3 + 1] = ac.g; altColor[k * 3 + 2] = ac.b;
    k++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aHeightNorm', new THREE.BufferAttribute(heightNorm, 1));
  geo.setAttribute('aAltColor', new THREE.BufferAttribute(altColor, 3));

  const uniforms = {
    uTime: { value: 0 },
    uIgnite: { value: 1 },
    uMode: { value: 0 },
    uStarburst: { value: 0 },
    uBoost: { value: 1 },
    uScreenHeight: { value: 1080 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */`
      attribute float aPhase;
      attribute float aSize;
      attribute float aHeightNorm;
      attribute vec3 aAltColor;
      varying float vPhase;
      varying float vBrightness;
      varying float vGlint;
      varying vec3 vColor;
      uniform float uTime;
      uniform float uIgnite;
      uniform float uMode;
      uniform float uStarburst;
      uniform float uBoost;
      uniform float uScreenHeight;

      void main() {
        vPhase = aPhase;
        float reveal = smoothstep(aHeightNorm - 0.10, aHeightNorm + 0.035, uIgnite * 1.1)
                     * smoothstep(0.0, 0.035, uIgnite);
        float temper = fract(aPhase * 7.617);
        float pulse = 0.5 + 0.5 * sin(uTime * (0.75 + 0.75 * temper) + aPhase);
        float brightness = 0.57 + 0.49 * temper + 0.15 * pulse;
        vGlint = step(0.85, fract(aPhase * 3.703)) * pow(pulse, 3.8) + uStarburst * 0.55;
        vec3 warmGold = mix(vec3(1.0, 0.32, 0.058), vec3(1.0, 0.70, 0.31), temper);

        if (uMode > 0.5 && uMode < 1.5) {
          // Mode 1: golden shimmer travelling up the tree
          float wave = 0.5 + 0.5 * sin(aHeightNorm * 15.0 - uTime * 2.7 + 0.5 * sin(aPhase));
          brightness = 0.33 + 0.93 * wave * wave + 0.12 * pulse;
          vColor = mix(warmGold, vec3(1.0, 0.90, 0.66), wave);
        } else if (uMode >= 1.5 && uMode < 2.5) {
          // Mode 2: cozy vintage multicolor
          vColor = mix(aAltColor, vec3(1.0, 0.73, 0.39), 0.045);
          brightness = 0.68 + 0.29 * pulse;
        } else {
          // Mode 0: signature warm starry bokeh
          vColor = warmGold;
        }

        brightness *= uBoost;
        brightness += uStarburst * (0.35 + 0.5 * pulse);
        vBrightness = brightness * reveal * 1.18;

        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uScreenHeight * 0.150 / max(1.0, -mvPosition.z), 2.5, 78.0)
                     * (0.82 + 0.18 * reveal + uStarburst * 0.14) * (1.0 + 0.87 * vGlint);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */`
      varying float vPhase;
      varying float vBrightness;
      varying float vGlint;
      varying vec3 vColor;

      void main() {
        if (vBrightness < 0.01) discard;
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;

        float tilt = 0.64 * sin(vPhase * 4.0);
        vec2 bulb = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * uv * (1.0 + 0.87 * vGlint);
        float fil = exp(-dot(bulb * vec2(1.25, 0.81), bulb * vec2(1.25, 0.81)) * 164.0);
        float glass = exp(-dot(bulb, bulb) * 68.0);
        float aura = 0.205 * exp(-d * d * 16.0) * (1.0 - smoothstep(0.3, 0.5, d));
        vec2 spoke = mat2(0.985, -0.174, 0.174, 0.985) * uv;
        float rays = (exp(-abs(spoke.x) * 95.0 - abs(spoke.y) * 5.0)
                    + exp(-abs(spoke.y) * 95.0 - abs(spoke.x) * 5.0)) * vGlint
                    * (1.0 - smoothstep(0.37, 0.50, d));
        vec3 filament = mix(vColor, vec3(1.0, 0.89, 0.56), 0.32);
        vec3 light = filament * fil * 3.1 + vColor * (0.80 * glass + aura + 1.35 * rays);
        gl_FragColor = vec4(light * vBrightness, 1.0);
      }
    `,
  });
  mat.name = 'TreeLights';

  const points = new THREE.Points(geo, mat);
  points.name = 'tree-lights';
  points.frustumCulled = false;
  points.renderOrder = 4;

  ctx.treeLights = points;
  ctx.treeLightsMat = mat;
  ctx.treeLightUniforms = uniforms;
  ctx.lightStats = {
    bulbs: count,
    large: LIGHT_COUNTS.large,
    small: LIGHT_COUNTS.small,
    total: count,
  };
  return points;
}
