// Snowy clearing campfire & interactive marshmallow roasting system.
// Features: merged stone ring & crossed charred logs, original lightweight Three.js
// GLSL fBm flame shader, additive radial snow warm glow (no dynamic PointLight/SpotLight),
// pooled rising embers & unified-wind smoke (consuming ctx.wind), quality-gated subtle
// heat shimmer (disabled on saver), fireside marshmallow plate/skewers, holiday-only
// miniature Christmas cocoa cup, interactive 3D roasting skewer, and owl/robin linkages.
import {
  advanceRoastDoneness,
  computeRoastHeatFactor,
  getMarshmallowTier,
  sampleMarshmallowColor,
} from '@anson-tree/shared';
import * as THREE from 'three';
import { burst } from './effects.js';
import { visitCampfireRobin } from './groundExtras.js';
import { LAYOUT } from './layout.js';
import { triggerOwlCampfireGlance } from './owl.js';
import { physical, standard } from './pbr.js';
import { glowSprite, glowTexture, poolTexture } from './textures.js';

// Shared clearing terrain elevation (matches ground.js, groundExtras.js, train.js)
function groundYAt(x, z) {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, 9.5, 23);
  const hills =
    (Math.sin(x * 0.15 + 1.3) * Math.cos(z * 0.13) * 1.15 +
      Math.sin(x * 0.08 - z * 0.1 + 0.8) * 0.85 +
      Math.cos(x * 0.27 + z * 0.23) * 0.32) *
    k;
  const inner = 1 - THREE.MathUtils.smoothstep(r, 6.5, 11);
  const gentle =
    (Math.sin(x * 1.3 + 0.4) * Math.cos(z * 1.15) * 0.022 +
      Math.sin(x * 2.1 - z * 1.7) * 0.012) *
    inner;
  const bowl = Math.min(0.1, r * r * 0.0012) * (1 - k);
  return hills + gentle - 0.026 - bowl;
}

// Lightweight geometry merger (1 draw call per material group)
class GeoBucket {
  constructor() {
    this.pos = [];
    this.col = [];
    this.idx = [];
  }

  add(geo, matrix, colorFn) {
    const p = geo.attributes.position;
    const base = this.pos.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const localY = v.y;
      v.applyMatrix4(matrix);
      this.pos.push(v.x, v.y, v.z);
      const [r, g, b] = colorFn(v, localY, i);
      this.col.push(r, g, b);
    }
    const gIdx = geo.index;
    if (gIdx) {
      for (let i = 0; i < gIdx.count; i++) this.idx.push(base + gIdx.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    }
  }

  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setIndex(this.idx);
    geo.computeVertexNormals();
    return geo;
  }
}

// Original lightweight Three.js GLSL fBm flame material (soft winter firelight, zero external libs)
function createFlameMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDaylight: { value: 0 },
      uWind: { value: new THREE.Vector2(0, 0) },
      uBoost: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWind;
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec3 p = position;
        float h = clamp(uv.y, 0.0, 1.0);
        float sway = sin(uTime * 3.1 + h * 4.2 + aPhase) * 0.042
                   + cos(uTime * 5.2 - h * 3.1 + aPhase * 1.7) * 0.018;
        p.x += (sway + uWind.x * 0.14) * h * h;
        p.z += (sway * 0.55 + uWind.y * 0.14) * h * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDaylight;
      uniform float uBoost;
      varying vec2 vUv;
      varying float vPhase;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm(vec2 p) {
        float s = 0.0;
        float a = 0.52;
        for (int i = 0; i < 3; i++) {
          s += a * vnoise(p);
          p = p * 2.08 + vec2(4.1, 2.7);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec2 uv = vUv;
        float x = (uv.x - 0.5) * 2.0;
        float y = clamp(uv.y, 0.0, 1.0);

        // Multi-tongue organic wood-fire silhouette with soft feathered edges
        float n1 = fbm(vec2(x * 1.9 + vPhase, y * 2.6 - uTime * 2.05));
        float n2 = fbm(vec2(x * 3.4 - vPhase * 0.8, y * 4.2 - uTime * 3.05));
        float turb = n1 * 0.62 + n2 * 0.38;

        // Secondary licking tongues on either side of the main hearth flame
        float tongueL = exp(-pow((x + 0.34 - (n1 - 0.5) * 0.28) / max(0.10, 0.34 * (1.0 - y * 0.72)), 2.0))
                      * (1.0 - smoothstep(0.32, 0.76, y + (n2 - 0.5) * 0.25));
        float tongueR = exp(-pow((x - 0.30 + (n2 - 0.5) * 0.26) / max(0.10, 0.32 * (1.0 - y * 0.74)), 2.0))
                      * (1.0 - smoothstep(0.36, 0.80, y + (n1 - 0.5) * 0.25));

        float width = mix(0.92, 0.08, pow(y, 0.76));
        float dx = abs(x + (turb - 0.5) * (0.46 * y + 0.14)) / max(0.08, width);
        float mainBody = (1.0 - smoothstep(0.28, 1.02, dx))
                       * (1.0 - smoothstep(0.56, 0.98, y + (turb - 0.44) * 0.38));

        float shape = max(mainBody, max(tongueL, tongueR) * 0.78) * smoothstep(0.0, 0.14, y);
        float intensity = clamp(shape * (0.74 + turb * 0.68), 0.0, 1.0);
        if (intensity < 0.015) discard;

        // Warm winter fire palette: rich ember red-orange -> warm amber gold -> soft cream core
        float core = smoothstep(0.50, 0.94, intensity) * (1.0 - smoothstep(0.06, 0.62, y));
        vec3 deepOrange = vec3(0.90, 0.24, 0.03);
        vec3 warmGold = vec3(1.0, 0.62, 0.18);
        vec3 brightCore = vec3(1.0, 0.91, 0.68);

        vec3 col = mix(deepOrange, warmGold, smoothstep(0.16, 0.74, intensity));
        col = mix(col, brightCore, core * 0.74);

        float dayDim = mix(1.0, 0.38, uDaylight);
        float alpha = clamp(intensity * 0.84 * dayDim * uBoost, 0.0, 0.92);
        gl_FragColor = vec4(col * dayDim * uBoost, alpha);
      }
    `,
  });
}

// Charcoal hearth bed with softly pulsing glowing ember cracks (zero textures)
function createEmberBedMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDaylight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDaylight;
      varying vec3 vPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float r = length(vPos.xz) / 0.30;
        float nA = vnoise(vPos.xz * 19.0 + vec2(1.4, -2.1));
        float nB = vnoise(vPos.xz * 34.0 - vec2(3.2, 1.7));
        float crack = smoothstep(0.46, 0.78, nA * 0.65 + nB * 0.35);
        float centerHeat = 1.0 - smoothstep(0.28, 1.0, r);
        float pulse = 0.82 + 0.18 * sin(uTime * 2.4 + nA * 6.28);
        float glow = crack * centerHeat * pulse * mix(1.0, 0.42, uDaylight);

        vec3 ash = vec3(0.06, 0.045, 0.04);
        vec3 ember = mix(vec3(0.85, 0.20, 0.02), vec3(1.0, 0.58, 0.14), smoothstep(0.35, 0.92, glow));
        vec3 col = mix(ash, ember, clamp(glow * 1.15, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Subtle rising warm-air shimmer card above the fire (disabled on saver quality)
function createHeatShimmerMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDaylight: { value: 0 },
      uWind: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWind;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float h = uv.y;
        p.x += sin(uTime * 3.8 + h * 6.5) * 0.025 * h + uWind.x * 0.18 * h * h;
        p.z += uWind.y * 0.18 * h * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDaylight;
      varying vec2 vUv;
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float radial = exp(-x * x * 3.8);
        float vert = smoothstep(0.0, 0.25, y) * (1.0 - smoothstep(0.65, 1.0, y));
        float wave = 0.5 + 0.5 * sin(y * 16.0 - uTime * 5.2 + sin(x * 5.0 + uTime * 2.3) * 1.4);
        float alpha = radial * vert * (0.045 + 0.045 * wave) * mix(1.0, 0.55, uDaylight);
        vec3 col = mix(vec3(1.0, 0.72, 0.36), vec3(1.0, 0.92, 0.80), uDaylight);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// Create a small plump marshmallow cylinder with softly rounded caps
function createMarshmallowMesh(mat, radius = 0.032, height = 0.056) {
  const geo = new THREE.CylinderGeometry(radius, radius * 0.96, height, 12, 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ny = Math.abs(y) / (height * 0.5);
    const bulge = 1 + 0.1 * (1 - ny * ny);
    p.setXYZ(i, x * bulge, y, z * bulge);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

// Create 3 crossed slightly-curved flame cards merged into 1 draw call with per-card phase
function createCrossedFlamesGeometry() {
  const planes = [];
  const angles = [0, Math.PI / 3, (Math.PI * 2) / 3];
  const sizes = [
    [0.62, 0.72],
    [0.54, 0.66],
    [0.48, 0.60],
  ];
  const pos = [];
  const uv = [];
  const phase = [];
  const idx = [];

  for (let p = 0; p < 3; p++) {
    const [w, h] = sizes[p];
    const g = new THREE.PlaneGeometry(w, h, 4, 8);
    g.translate(0, h * 0.5, 0);
    g.rotateY(angles[p]);
    const pa = g.attributes.position;
    const ua = g.attributes.uv;
    const base = pos.length / 3;
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      uv.push(ua.getX(i), ua.getY(i));
      phase.push(p * 2.13 + 0.4);
    }
    const gi = g.index;
    for (let i = 0; i < gi.count; i++) idx.push(base + gi.getX(i));
    g.dispose();
    planes.push(p);
  }
  void planes;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildCampfire(ctx) {
  const [cx, cz] = LAYOUT.campfire;
  const cy = groundYAt(cx, cz);

  const root = new THREE.Group();
  root.name = 'campfire';
  root.position.set(cx, cy, cz);
  ctx.scene.add(root);

  // 1. Stone ring (11 irregular cool-slate stones + soft outer snow rim, 2 draw calls)
  const stoneBucket = new GeoBucket();
  const stoneSnowBucket = new GeoBucket();
  const STONE_N = 11;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const tr = new THREE.Vector3();
  const euler = new THREE.Euler();

  const unitStone = new THREE.IcosahedronGeometry(1, 1);
  const unitCap = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.46);

  for (let i = 0; i < STONE_N; i++) {
    const a = (i / STONE_N) * Math.PI * 2 + 0.18;
    const ringR = 0.42 + Math.sin(i * 2.3) * 0.028;
    const sx = Math.cos(a) * ringR;
    const sz = Math.sin(a) * ringR;
    const rx = 0.11 + (i % 3) * 0.018;
    const ry = 0.072 + ((i + 1) % 3) * 0.014;
    const rz = 0.095 + ((i + 2) % 3) * 0.016;
    tr.set(sx, ry * 0.42, sz);
    euler.set(Math.sin(i * 1.9) * 0.14, a + 0.4, Math.cos(i * 1.3) * 0.12);
    q.setFromEuler(euler);
    sc.set(rx, ry, rz);
    m.compose(tr, q, sc);

    stoneBucket.add(unitStone, m, (worldV) => {
      const distToCenter = Math.hypot(worldV.x, worldV.z);
      const innerWarm = THREE.MathUtils.clamp(1 - (distToCenter - 0.30) / 0.22, 0, 1);
      const topShade = THREE.MathUtils.clamp(0.65 + worldV.y * 2.1, 0.55, 1.0);
      return [
        (0.19 + innerWarm * 0.12) * topShade,
        (0.22 + innerWarm * 0.06) * topShade,
        (0.28 - innerWarm * 0.04) * topShade,
      ];
    });

    // Delicate snow dusting on outer stone tops
    tr.set(sx * 1.03, ry * 0.72, sz * 1.03);
    sc.set(rx * 0.72, ry * 0.42, rz * 0.72);
    m.compose(tr, q, sc);
    stoneSnowBucket.add(unitCap, m, () => [0.76, 0.83, 0.93]);
  }
  unitStone.dispose();
  unitCap.dispose();

  const stoneMesh = new THREE.Mesh(
    stoneBucket.build(),
    standard({ color: 0xffffff, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.24, vertexColors: true }),
  );
  stoneMesh.name = 'campfire-stones';
  root.add(stoneMesh);

  const stoneSnowMesh = new THREE.Mesh(
    stoneSnowBucket.build(),
    standard({ color: 0xffffff, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.22, vertexColors: true }),
  );
  stoneSnowMesh.name = 'campfire-stone-snow';
  root.add(stoneSnowMesh);

  // 2. Crossed charred logs (5 logs merged into 1 draw call)
  const logBucket = new GeoBucket();
  const unitLog = new THREE.CylinderGeometry(0.046, 0.056, 0.62, 8);
  const logSpecs = [
    [0.0, 0.09, 0.0, 0.32, 0.2, 1.08],
    [0.02, 0.10, -0.02, -0.28, 1.38, -1.04],
    [-0.03, 0.11, 0.02, 0.25, 2.52, 1.12],
    [0.02, 0.08, 0.03, -0.18, 3.85, -1.24],
    [-0.02, 0.09, -0.03, 0.22, 5.10, 1.18],
  ];
  for (const [lx, ly, lz, rx, ry, rz] of logSpecs) {
    tr.set(lx, ly, lz);
    euler.set(rx, ry, rz);
    q.setFromEuler(euler);
    sc.set(1, 1, 1);
    m.compose(tr, q, sc);
    logBucket.add(unitLog, m, (v) => {
      const centerGlow = THREE.MathUtils.clamp(1 - Math.hypot(v.x, v.z) / 0.24, 0, 1);
      return [
        0.16 + centerGlow * 0.28,
        0.10 + centerGlow * 0.08,
        0.07 + centerGlow * 0.02,
      ];
    });
  }
  unitLog.dispose();

  const logsMesh = new THREE.Mesh(
    logBucket.build(),
    standard({ color: 0xffffff, roughness: 0.92, metalness: 0.02, envMapIntensity: 0.15, vertexColors: true }),
  );
  logsMesh.name = 'campfire-logs';
  root.add(logsMesh);

  // 3. Glowing charcoal & ember-crack hearth bed
  const emberBedMat = createEmberBedMaterial();
  const emberBed = new THREE.Mesh(
    new THREE.SphereGeometry(0.30, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
    emberBedMat,
  );
  emberBed.scale.set(1, 0.24, 1);
  emberBed.position.y = 0.012;
  emberBed.name = 'campfire-embers-bed';
  root.add(emberBed);

  // 4. Original lightweight GLSL fBm crossed flames
  const flameMat = createFlameMaterial();
  const flameMesh = new THREE.Mesh(createCrossedFlamesGeometry(), flameMat);
  flameMesh.position.y = 0.08;
  flameMesh.renderOrder = 4;
  flameMesh.name = 'campfire-flames';
  root.add(flameMesh);

  // Soft restrained core glow sprite
  const coreGlow = glowSprite(0xff9b42, 1.35, 0.34);
  coreGlow.position.set(0, 0.34, 0);
  coreGlow.renderOrder = 3;
  root.add(coreGlow);

  // 5. Radial snow warm glow patch flush on snow surface (NO PointLight/SpotLight!)
  const snowGlowMat = new THREE.MeshBasicMaterial({
    map: poolTexture(),
    color: 0xff8a36,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    toneMapped: true,
  });
  const snowGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), snowGlowMat);
  snowGlow.rotation.x = -Math.PI * 0.5;
  snowGlow.position.y = 0.008;
  snowGlow.renderOrder = 2;
  snowGlow.name = 'campfire-snow-glow';
  root.add(snowGlow);

  // 6. Subtle rising heat-shimmer distortion card (hidden on saver tier!)
  const heatMat = createHeatShimmerMaterial();
  const heatGeo = new THREE.PlaneGeometry(0.56, 0.68, 2, 6);
  heatGeo.translate(0, 0.34, 0);
  const heatMesh = new THREE.Mesh(heatGeo, heatMat);
  heatMesh.position.set(0, 0.56, 0);
  heatMesh.renderOrder = 5;
  heatMesh.name = 'campfire-heat-shimmer';
  const showHeat = ctx.quality !== 'saver';
  heatMesh.visible = showHeat;
  root.add(heatMesh);

  // 7. Pooled rising sparks/embers & unified-wind smoke (zero per-frame allocations)
  const sparkCount = ctx.quality === 'high' ? 8 : ctx.quality === 'balanced' ? 5 : 2;
  const smokeCount = ctx.quality === 'high' ? 6 : ctx.quality === 'balanced' ? 4 : 2;
  const softTex = glowTexture();

  const sparkPool = [];
  for (let i = 0; i < sparkCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: softTex,
      color: i % 2 === 0 ? 0xffb44c : 0xff7728,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 5;
    root.add(sp);
    sparkPool.push({
      sprite: sp,
      phase: i / sparkCount,
      speed: 0.32 + (i % 3) * 0.07,
      radius: 0.07 + (i % 4) * 0.032,
      swirl: (i % 2 === 0 ? 1 : -1) * (1.8 + (i % 3) * 0.5),
    });
  }

  const smokePool = [];
  for (let i = 0; i < smokeCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: softTex,
      color: 0xb8bcc6,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 5;
    root.add(sp);
    smokePool.push({
      sprite: sp,
      phase: i / smokeCount,
      speed: 0.16 + (i % 3) * 0.025,
    });
  }

  // 8. Fireside stump, marshmallow plate, resting skewers & holiday-only cocoa cup
  // Placed at (+0.52, 0, +0.36) in campfire local space (well clear of track & stones)
  const stumpGroup = new THREE.Group();
  stumpGroup.name = 'campfire-marshmallow-stump';
  stumpGroup.position.set(0.52, 0, 0.36);
  stumpGroup.rotation.y = -0.55;
  root.add(stumpGroup);

  const barkMat = standard({ color: 0x3b271a, roughness: 0.92, envMapIntensity: 0.16 });
  const woodTopMat = standard({ color: 0x6e4d32, roughness: 0.84, envMapIntensity: 0.2 });
  const plateMat = standard({ color: 0x865b39, roughness: 0.72, envMapIntensity: 0.24 });
  const skewerWoodMat = standard({ color: 0x9b7752, roughness: 0.78, envMapIntensity: 0.2 });
  const whiteMallowMat = standard({ color: 0xfffaf0, roughness: 0.82, envMapIntensity: 0.24 });

  const stumpBody = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.20, 0.24, 10), barkMat);
  stumpBody.position.y = 0.12;
  const stumpTop = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.165, 0.012, 10), woodTopMat);
  stumpTop.position.y = 0.241;
  stumpGroup.add(stumpBody, stumpTop);

  // Wooden dish holding plump marshmallows
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.088, 0.022, 12), plateMat);
  plate.position.set(-0.03, 0.256, 0.02);
  stumpGroup.add(plate);

  const plateMallowPos = [
    [-0.06, 0.286, 0.01, 0.14],
    [-0.01, 0.286, 0.05, -0.22],
    [0.02, 0.286, -0.01, 0.35],
    [-0.03, 0.312, 0.02, 0.1],
  ];
  for (const [mx, my, mz, rz] of plateMallowPos) {
    const mm = createMarshmallowMesh(whiteMallowMat, 0.024, 0.042);
    mm.position.set(mx, my, mz);
    mm.rotation.z = rz;
    stumpGroup.add(mm);
  }

  // Two resting wooden skewers across the stump (one hides when picked up for roasting)
  const makeRestingSkewer = (offsetZ, rotY) => {
    const g = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.56, 6), skewerWoodMat);
    stick.rotation.z = Math.PI * 0.5;
    g.add(stick);
    const tip = createMarshmallowMesh(whiteMallowMat, 0.025, 0.046);
    tip.position.set(-0.24, 0, 0);
    tip.rotation.z = Math.PI * 0.5;
    g.add(tip);
    g.position.set(0.04, 0.278, offsetZ);
    g.rotation.y = rotY;
    return g;
  };
  const restingSkewerIdle = makeRestingSkewer(-0.04, 0.28);
  const restingSkewerActive = makeRestingSkewer(0.06, -0.18);
  stumpGroup.add(restingSkewerIdle, restingSkewerActive);

  // Holiday-only miniature warm Christmas hot-cocoa cup beside the marshmallow plate
  const holidayCup = new THREE.Group();
  holidayCup.name = 'campfire-holiday-cocoa';
  holidayCup.position.set(0.095, 0.248, -0.055);
  const cupBodyMat = physical({
    color: 0x6b2c20,
    roughness: 0.42,
    metalness: 0.05,
    clearcoat: 0.22,
    envMapIntensity: 0.5,
  });
  const cupRimMat = standard({ color: 0xe6c896, roughness: 0.36, metalness: 0.28 });
  const cocoaTopMat = standard({ color: 0x3b2012, roughness: 0.32 });
  const cupBody = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 0.095, 12), cupBodyMat);
  cupBody.position.y = 0.048;
  const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.005, 6, 14), cupRimMat);
  cupRim.rotation.x = Math.PI * 0.5;
  cupRim.position.y = 0.094;
  const cupHandle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 6, 12, Math.PI * 1.15), cupBodyMat);
  cupHandle.position.set(0.042, 0.052, 0);
  cupHandle.rotation.z = -Math.PI * 0.55;
  const cupLiquid = new THREE.Mesh(new THREE.CircleGeometry(0.039, 10), cocoaTopMat);
  cupLiquid.rotation.x = -Math.PI * 0.5;
  cupLiquid.position.y = 0.088;
  const miniCream = new THREE.Mesh(new THREE.SphereGeometry(0.015, 7, 6), whiteMallowMat);
  miniCream.position.set(0.006, 0.092, -0.004);
  miniCream.scale.set(1.1, 0.65, 1.1);
  holidayCup.add(cupBody, cupRim, cupHandle, cupLiquid, miniCream);
  holidayCup.visible = Boolean(ctx.santaHolidayWindow);
  stumpGroup.add(holidayCup);

  // Generous invisible tap sphere over the fireside marshmallow dish & adjacent hearth edge
  const marshmallowHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  marshmallowHit.position.set(-0.12, 0.34, -0.06);
  marshmallowHit.name = 'marshmallow-hit';
  stumpGroup.add(marshmallowHit);

  // 9. Interactive 3D roasting skewer + live color-changing marshmallow + over-roast smoke pool
  const roastRig = new THREE.Group();
  roastRig.name = 'campfire-roast-skewer';
  roastRig.visible = false;
  root.add(roastRig);

  const roastMallowMat = physical({
    color: 0xfffaf0,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xffe6b8),
    envMapIntensity: 0.34,
  });
  const roastStick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0065, 0.0095, 0.92, 8),
    skewerWoodMat,
  );
  // Stick extends along +Z from marshmallow tip (0,0,0) back toward visitor's hand (+0.92)
  roastStick.rotation.x = Math.PI * 0.5;
  roastStick.position.set(0, 0, 0.45);
  roastRig.add(roastStick);

  const roastMallow = createMarshmallowMesh(roastMallowMat, 0.044, 0.074);
  roastMallow.rotation.x = Math.PI * 0.5;
  roastMallow.position.set(0, 0, 0.02);
  roastRig.add(roastMallow);

  const mallowSmokePool = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.SpriteMaterial({
      map: softTex,
      color: 0xd0ccc8,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    sp.renderOrder = 6;
    root.add(sp);
    mallowSmokePool.push({ sprite: sp, phase: i / 3 });
  }

  // Camera framing anchor (relative to campfire local origin)
  // Camera sits in the open pocket facing campfire from front-left-clearing toward right-back
  const state = {
    root,
    centerWorld: new THREE.Vector3(cx, cy, cz),
    emberBedMat,
    flameMat,
    flameMesh,
    coreGlow,
    snowGlowMat,
    heatMat,
    heatMesh,
    sparkPool,
    smokePool,
    restingSkewerActive,
    holidayCup,
    roastRig,
    roastMallow,
    roastMallowMat,
    mallowSmokePool,
    stage: 'idle', // 'idle' | 'roasting' | 'ready'
    doneness: 0,
    isSmoking: false,
    dragging: false,
    pointerNdcX: 0.58,
    pointerNdcY: 0.05,
    tipPos: new THREE.Vector3(0.48, 0.44, 0.14),
    targetTipPos: new THREE.Vector3(0.48, 0.44, 0.14),
    camBlend: 0,
    savedOrbit: null,
    onRoastProgress: null,
    lastReportedDoneness: -1,
    scratch: {
      camPos: new THREE.Vector3(),
      lookAt: new THREE.Vector3(),
      camFwd: new THREE.Vector3(),
      camRight: new THREE.Vector3(),
      handPos: new THREE.Vector3(),
      tipWorld: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
    },
  };

  ctx.campfire = state;
  ctx.marshmallowHit = marshmallowHit;
  ctx.campfireBuilt = true;
  ctx.campfireHeatDistortionVisible = showHeat;
  ctx.campfireHolidayCupVisible = holidayCup.visible;
  ctx.roastStage = 'idle';
  ctx.roastDoneness = 0;
  ctx.roastSmoking = false;
}

function syncRoastColor(state) {
  const sample = sampleMarshmallowColor(state.doneness);
  state.roastMallowMat.color.setRGB(sample.r, sample.g, sample.b);
  state.roastMallowMat.roughness = 0.78 - state.doneness * 0.16;
  state.isSmoking = sample.isSmoking;
}

export function setCampfireHolidayCup(ctx, visible) {
  const next = Boolean(visible);
  ctx.campfireHolidayCupVisible = next;
  if (ctx.campfire && ctx.campfire.holidayCup) {
    ctx.campfire.holidayCup.visible = next;
  }
}

export function startRoastMarshmallow(ctx, opts = {}) {
  const state = ctx.campfire;
  if (!state) return false;
  const keepDoneness = Boolean(opts && opts.keepDoneness);

  if (state.stage === 'idle') {
    state.savedOrbit = {
      tAz: ctx.orbit.tAz,
      tPol: ctx.orbit.tPol,
      tDist: ctx.orbit.tDist,
      tFov: ctx.tFov,
      tViewTargetY: ctx.tViewTargetY,
      autoRotate: ctx.autoRotate,
    };
  }

  ctx.autoRotate = false;
  ctx.spinVel = 0;
  ctx.polVel = 0;

  if (!keepDoneness) {
    state.doneness = 0;
    state.isSmoking = false;
  }
  state.stage = 'roasting';
  state.dragging = false;
  // Start poised safely beside the fire so user drag actively brings it into heat
  state.pointerNdcX = 0.62;
  state.pointerNdcY = 0.04;
  state.targetTipPos.set(0.46, 0.44, 0.16);
  if (!keepDoneness) {
    state.tipPos.copy(state.targetTipPos);
  }
  state.restingSkewerActive.visible = false;
  state.roastRig.visible = true;
  syncRoastColor(state);

  ctx.roastStage = 'roasting';
  ctx.roastDoneness = state.doneness;
  ctx.roastSmoking = state.isSmoking;

  // Cozy cross-prop linkages: owl glances toward the campfire & robin visits safe outer spot
  triggerOwlCampfireGlance(ctx, 5.5);
  visitCampfireRobin(ctx);
  return true;
}

export function setRoastPointer(ctx, ndcX, ndcY, dragging = true) {
  const state = ctx.campfire;
  if (!state || state.stage !== 'roasting') return;
  if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) return;
  state.pointerNdcX = THREE.MathUtils.clamp(ndcX, -1, 1);
  state.pointerNdcY = THREE.MathUtils.clamp(ndcY, -1, 1);
  state.dragging = Boolean(dragging);
}

export function finishRoastHold(ctx) {
  const state = ctx.campfire;
  if (!state || state.stage !== 'roasting') return false;
  state.dragging = false;
  state.stage = 'ready';
  ctx.roastStage = 'ready';
  ctx.roastDoneness = state.doneness;
  ctx.roastSmoking = state.isSmoking;
  return true;
}

function restoreFromRoast(ctx, state) {
  state.stage = 'idle';
  state.dragging = false;
  state.doneness = 0;
  state.isSmoking = false;
  state.roastRig.visible = false;
  state.restingSkewerActive.visible = true;
  for (let i = 0; i < state.mallowSmokePool.length; i++) {
    state.mallowSmokePool[i].sprite.visible = false;
  }
  ctx.roastStage = 'idle';
  ctx.roastDoneness = 0;
  ctx.roastSmoking = false;

  const saved = state.savedOrbit;
  if (saved) {
    ctx.orbit.tAz = saved.tAz;
    ctx.orbit.tPol = saved.tPol;
    ctx.orbit.tDist = saved.tDist;
    ctx.tFov = saved.tFov;
    ctx.tViewTargetY = saved.tViewTargetY;
    ctx.autoRotate = saved.autoRotate;
    state.savedOrbit = null;
  }
}

export function eatMarshmallow(ctx) {
  const state = ctx.campfire;
  if (!state || state.stage === 'idle') {
    return { doneness: 0, stage: 'raw' };
  }
  const finalDoneness = state.doneness;
  const tier = getMarshmallowTier(finalDoneness);

  // Joyful cozy sparkle burst at the marshmallow before putting the skewer down
  state.roastMallow.getWorldPosition(state.scratch.tipWorld);
  const n = ctx.quality === 'saver' ? 12 : 24;
  burst(
    ctx,
    state.scratch.tipWorld,
    [0xfff8e6, 0xffd584, 0xf2b462, 0xffffff],
    n,
    0.85,
    1.15,
    0.05,
    -0.8,
  );

  restoreFromRoast(ctx, state);
  return { doneness: finalDoneness, stage: tier };
}

export function cancelRoastMarshmallow(ctx) {
  const state = ctx.campfire;
  if (!state || state.stage === 'idle') return false;
  restoreFromRoast(ctx, state);
  return true;
}

export function updateCampfire(ctx, t, dt, fadeDt) {
  const state = ctx.campfire;
  if (!state) return;

  const dl = ctx._daylight || 0;
  const nightAmt = Math.max(0, 1 - dl * 0.88);
  const wind = ctx.wind || { x: 0.2, z: -0.07, strength: 0.22 };
  const motionMul = ctx._motionMul == null ? 1 : ctx._motionMul;

  // 1. Flame shader, ember bed & radial snow warm glow (dim smoothly in daylight)
  const flicker = 0.94 + Math.sin(t * 5.7) * 0.045 + Math.sin(t * 11.3 + 0.8) * 0.025;
  state.flameMat.uniforms.uTime.value = t;
  state.flameMat.uniforms.uDaylight.value = dl;
  state.flameMat.uniforms.uWind.value.set(wind.x, wind.z);
  state.flameMat.uniforms.uBoost.value = flicker;

  state.emberBedMat.uniforms.uTime.value = t;
  state.emberBedMat.uniforms.uDaylight.value = dl;
  state.coreGlow.material.opacity = (0.08 + 0.26 * nightAmt) * flicker;
  state.coreGlow.scale.setScalar(1.25 + (flicker - 0.94) * 1.4);
  state.snowGlowMat.opacity = (0.06 + 0.40 * nightAmt) * flicker;

  // 2. Quality-gated subtle heat shimmer (strictly hidden on saver tier)
  const allowHeat = ctx.quality !== 'saver';
  state.heatMesh.visible = allowHeat;
  ctx.campfireHeatDistortionVisible = allowHeat;
  if (allowHeat) {
    state.heatMat.uniforms.uTime.value = t;
    state.heatMat.uniforms.uDaylight.value = dl;
    state.heatMat.uniforms.uWind.value.set(wind.x, wind.z);
    if (ctx.camera) {
      state.heatMesh.lookAt(ctx.camera.position.x, state.centerWorld.y + 0.8, ctx.camera.position.z);
    }
  }

  // 3. Pooled gentle rising sparks
  for (let i = 0; i < state.sparkPool.length; i++) {
    const p = state.sparkPool[i];
    const life = (t * p.speed * motionMul + p.phase) % 1;
    const angle = life * p.swirl * Math.PI + p.phase * 6.28;
    const rad = p.radius * (1 + life * 1.2);
    p.sprite.position.set(
      Math.cos(angle) * rad + wind.x * life * life * 0.55,
      0.16 + life * 1.25,
      Math.sin(angle) * rad + wind.z * life * life * 0.55,
    );
    const sc = (0.055 - life * 0.03) * (0.85 + 0.3 * Math.sin(t * 9 + i));
    p.sprite.scale.setScalar(Math.max(0.015, sc));
    p.sprite.material.opacity = Math.sin(Math.min(1, life * 1.1) * Math.PI) * (0.28 + 0.58 * nightAmt);
  }

  // 4. Pooled rising smoke consuming the unified wind field ctx.wind
  for (let i = 0; i < state.smokePool.length; i++) {
    const p = state.smokePool[i];
    const life = (t * p.speed * motionMul + p.phase) % 1;
    const drift = life * life * 1.55;
    p.sprite.position.set(
      Math.sin(life * 4.5 + p.phase * 9.0) * 0.08 * life + wind.x * drift,
      0.62 + life * 1.85,
      Math.cos(life * 3.8 + p.phase * 7.0) * 0.08 * life + wind.z * drift,
    );
    const sc = 0.22 + life * 0.62;
    p.sprite.scale.set(sc, sc * 0.88, 1);
    p.sprite.material.opacity = Math.sin(Math.min(1, life * 1.15) * Math.PI) * (0.14 + 0.06 * dl);
  }

  // 5. Roasting camera blend & interactive skewer positioning / heating
  const targetBlend = state.stage === 'idle' ? 0 : 1;
  const blendStep = Math.min(1, (fadeDt || dt) * 4.8);
  state.camBlend += (targetBlend - state.camBlend) * blendStep;
  if (Math.abs(targetBlend - state.camBlend) < 0.002) state.camBlend = targetBlend;

  const sc = state.scratch;
  if (state.camBlend > 0.001 && ctx.camera) {
    const aspect = ctx.camera.aspect || 1;
    const isPortrait = aspect < 0.8;
    const distMul = isPortrait ? 1.28 : 1.0;
    // Campfire close-up camera sits in the clear snowy pocket looking warmly across fire & stump
    sc.camPos.set(
      state.centerWorld.x - 1.04 * distMul,
      state.centerWorld.y + (isPortrait ? 1.14 : 0.98),
      state.centerWorld.z + 1.84 * distMul,
    );
    sc.lookAt.set(
      state.centerWorld.x + (isPortrait ? 0.04 : 0.08),
      state.centerWorld.y + (isPortrait ? 0.28 : 0.36),
      state.centerWorld.z + 0.04,
    );
    ctx.camera.position.lerp(sc.camPos, state.camBlend);
    // Blend camera target smoothly from tree center (0, viewTargetY, 0) to campfire hearth
    sc.handPos.set(0, ctx.viewTargetY, 0).lerp(sc.lookAt, state.camBlend);
    ctx.camera.lookAt(sc.handPos);
  }

  if (state.stage !== 'idle' && ctx.camera) {
    // Compute camera basis vectors for intuitive screen-space roasting drag
    sc.camFwd.subVectors(sc.lookAt, sc.camPos).normalize();
    sc.camRight.crossVectors(sc.camFwd, sc.up).normalize();

    if (state.stage === 'roasting') {
      const horiz = state.pointerNdcX * 0.78;
      const vert = THREE.MathUtils.clamp(0.42 + state.pointerNdcY * 0.44, 0.16, 0.96);
      state.targetTipPos.set(
        sc.camRight.x * horiz,
        vert,
        sc.camRight.z * horiz,
      );
      const damp = Math.min(1, (fadeDt || dt) * 14);
      state.tipPos.lerp(state.targetTipPos, damp);

      // Accumulate doneness smoothly using fadeDt (robust at 1 FPS SwiftShader!)
      if (state.dragging) {
        const radialDist = Math.hypot(state.tipPos.x, state.tipPos.z);
        const heat = computeRoastHeatFactor(radialDist, state.tipPos.y);
        if (heat > 0) {
          state.doneness = advanceRoastDoneness(state.doneness, heat, fadeDt || dt);
          syncRoastColor(state);
        }
      }
      ctx.roastDoneness = state.doneness;
      ctx.roastSmoking = state.isSmoking;

      // Gentle hand tremor while holding skewer
      const wobbleX = Math.sin(t * 2.6) * 0.008;
      const wobbleY = Math.cos(t * 3.1) * 0.007;
      state.roastRig.position.set(
        state.tipPos.x + wobbleX,
        state.tipPos.y + wobbleY,
        state.tipPos.z,
      );
      // Point skewer handle cleanly back toward lower-right foreground
      sc.handPos
        .copy(state.roastRig.position)
        .addScaledVector(sc.camRight, 0.56)
        .addScaledVector(sc.camFwd, -0.78);
      sc.handPos.y -= 0.14;
      state.roastRig.lookAt(
        state.centerWorld.x + sc.handPos.x,
        state.centerWorld.y + sc.handPos.y,
        state.centerWorld.z + sc.handPos.z,
      );
    } else if (state.stage === 'ready') {
      // Showcase pose: smoothly bring toasted marshmallow closer toward the camera cleanly above bottom bar
      const aspect = ctx.camera.aspect || 1;
      const showcaseLift = aspect < 0.8 ? 0.69 : 0.58;
      state.targetTipPos
        .copy(sc.camPos)
        .sub(state.centerWorld)
        .addScaledVector(sc.camFwd, 0.94)
        .addScaledVector(sc.camRight, -0.02);
      state.targetTipPos.y = showcaseLift + Math.sin(t * 2.2) * 0.014;
      const damp = Math.min(1, (fadeDt || dt) * 7.5);
      state.tipPos.lerp(state.targetTipPos, damp);
      state.roastRig.position.copy(state.tipPos);
      sc.handPos
        .copy(state.roastRig.position)
        .addScaledVector(sc.camRight, 0.44)
        .addScaledVector(sc.camFwd, -0.45);
      sc.handPos.y -= 0.24;
      state.roastRig.lookAt(
        state.centerWorld.x + sc.handPos.x,
        state.centerWorld.y + sc.handPos.y,
        state.centerWorld.z + sc.handPos.z,
      );
    }

    // Gentle light smoke wisp from the marshmallow when lightly charred (doneness >= 0.86)
    for (let i = 0; i < state.mallowSmokePool.length; i++) {
      const mp = state.mallowSmokePool[i];
      if (!state.isSmoking) {
        mp.sprite.visible = false;
        continue;
      }
      mp.sprite.visible = true;
      const life = (t * 0.48 + mp.phase) % 1;
      mp.sprite.position.set(
        state.roastRig.position.x + Math.sin(life * 5.2 + i * 2.0) * 0.02 + wind.x * life * 0.22,
        state.roastRig.position.y + 0.03 + life * 0.28,
        state.roastRig.position.z + wind.z * life * 0.22,
      );
      const ms = 0.045 + life * 0.09;
      mp.sprite.scale.setScalar(ms);
      mp.sprite.material.opacity = Math.sin(Math.min(1, life * 1.1) * Math.PI) * 0.34;
    }

    if (
      typeof state.onRoastProgress === 'function' &&
      Math.abs(state.doneness - state.lastReportedDoneness) > 0.004
    ) {
      state.lastReportedDoneness = state.doneness;
      state.onRoastProgress(state.doneness, state.isSmoking);
    }
  }
}
