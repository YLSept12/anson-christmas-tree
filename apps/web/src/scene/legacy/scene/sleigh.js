// 3D Santa sleigh, seated Santa Claus & 4 leaping reindeer formation driven by
// the unified 7-state Santa cruise state machine (`@anson-tree/shared`).
// Lazily loads /assets/sleigh.glb via shared loadGLB() (zero blob: URLs) on
// entering `herald` so first-load request/byte budgets stay untouched and the
// full CC0 model is ready before `approach` begins.
import * as THREE from 'three';
import {
  getSantaFlightProgress,
  getSantaModeConfig,
  getSantaPhaseProgress,
  isSantaVisiblePhase,
  stepSantaState,
} from '@anson-tree/shared';
import { registerEnvMaterial, physical } from './pbr.js';
import { glowSprite, dotTexture } from './textures.js';
import { loadGLB, disposeObjectGeometries, disposeObjectResources } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';
import { TREE } from './tree.js';

export const SANTA_Z = -20;

// 2x2 flying wedge (total formation length ~6.4 m along +X)
const DEER_SLOTS = [
  { name: 'rear-l', pos: [0.68, 0.04, -0.52], scale: 0.94, phase: 0.0, rotY: 0.03 },
  { name: 'rear-r', pos: [0.84, 0.08, 0.52], scale: 0.96, phase: 1.62, rotY: -0.03 },
  { name: 'lead-l', pos: [2.24, 0.18, -0.46], scale: 0.98, phase: 3.12, rotY: 0.02 },
  { name: 'rudolph', pos: [2.46, 0.24, 0.46], scale: 1.02, phase: 4.70, rotY: -0.02, isRudolph: true },
];

// Local anchor coordinates relative to each ReindeerMaster origin (Three.js space, scaled 0.86)
const DEER_NECK_LOCAL = new THREE.Vector3(0.2507, 0.1754, -0.0389);
const DEER_NOSE_LOCAL = new THREE.Vector3(0.6882, 0.1395, 0.1353);

// Real-time GPU dual-joint gallop pivots (Three.js space, scaled 0.86)
const FRONT_PIVOT = [0.1013, -0.1548];
const FRONT_KNEE_Y = -0.4472;
const BACK_PIVOT = [-0.4998, -0.1204];
const BACK_HOCK_Y = -0.4214;

const GALLOP_VERTEX_DECL = /* glsl */`
attribute vec4 aLegW;
uniform float uGallopPhase;
vec2 deerRot2(vec2 v, float a){ float c=cos(a), s=sin(a); return vec2(v.x*c-v.y*s, v.x*s+v.y*c); }
void deerCalcAngles(vec3 p, out float hipA, out float hipX, out float hipY, out float kneeA, out float kneeY){
  float wFL=aLegW.r, wFR=aLegW.g, wBL=aLegW.b, wBR=aLegW.a;
  float pFL=uGallopPhase, pFR=uGallopPhase+0.65, pBL=uGallopPhase+2.6916, pBR=uGallopPhase+3.5916;
  float aFL=0.12+0.70*sin(pFL), aFR=0.12+0.70*sin(pFR), aBL=-0.11+0.67*sin(pBL), aBR=-0.11+0.67*sin(pBR);
  float kFL=-max(0.0,sin(pFL+0.75))*0.62, kFR=-max(0.0,sin(pFR+0.75))*0.62;
  float kBL=max(0.0,sin(pBL+0.55))*0.42-max(0.0,-sin(pBL))*0.16, kBR=max(0.0,sin(pBR+0.55))*0.42-max(0.0,-sin(pBR))*0.16;
  float kMF=smoothstep(${(FRONT_KNEE_Y + 0.055).toFixed(4)},${(FRONT_KNEE_Y - 0.065).toFixed(4)},p.y);
  float kMB=smoothstep(${(BACK_HOCK_Y + 0.055).toFixed(4)},${(BACK_HOCK_Y - 0.065).toFixed(4)},p.y);
  hipA=wFL*aFL+wFR*aFR+wBL*aBL+wBR*aBR;
  kneeA=(wFL*kFL+wFR*kFR)*kMF+(wBL*kBL+wBR*kBR)*kMB;
  float tB=clamp((wBL+wBR)/max(wFL+wFR+wBL+wBR,1e-4),0.0,1.0);
  hipX=mix(${FRONT_PIVOT[0].toFixed(4)},${BACK_PIVOT[0].toFixed(4)},tB);
  hipY=mix(${FRONT_PIVOT[1].toFixed(4)},${BACK_PIVOT[1].toFixed(4)},tB);
  kneeY=mix(${FRONT_KNEE_Y.toFixed(4)},${BACK_HOCK_Y.toFixed(4)},tB);
}`;

function createDeerGallopMaterial(baseMat, initialPhase) {
  const mat = baseMat.clone();
  mat.vertexColors = false;
  const phaseUniform = { value: initialPhase };
  mat.customProgramCacheKey = () => 'reindeer-gallop-v2';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGallopPhase = phaseUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${GALLOP_VERTEX_DECL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n{float hA,hX,hY,kA,kY;deerCalcAngles(position,hA,hX,hY,kA,kY);float nA=hA+kA;if(abs(nA)>5e-4)objectNormal.xy=deerRot2(objectNormal.xy,nA);}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n{float hA,hX,hY,kA,kY;deerCalcAngles(position,hA,hX,hY,kA,kY);if(abs(kA)>5e-4){vec2 kp=vec2(hX,kY);transformed.xy=kp+deerRot2(transformed.xy-kp,kA);}if(abs(hA)>5e-4){vec2 hp=vec2(hX,hY);transformed.xy=hp+deerRot2(transformed.xy-hp,hA);}}`);
  };
  mat.needsUpdate = true;
  registerEnvMaterial(mat);
  return { mat, phaseUniform };
}

// Smooth 3D spline routes for regular vs Dec 24-25 holiday flights.
// Both sweep from far back-left horizon, arch gracefully past the moon and hero
// tree (closer & lower on Dec 24-25), then bank away into distant mountains.
const FLIGHT_CURVES = {
  regular: new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-38, 10.2, -44),
      new THREE.Vector3(-22, 8.4, -28),
      new THREE.Vector3(-11, 7.7, -20.5),
      new THREE.Vector3(0.5, 7.35, -18.0),
      new THREE.Vector3(12, 7.8, -20.5),
      new THREE.Vector3(24, 8.9, -31),
      new THREE.Vector3(40, 11.2, -48),
    ],
    false,
    'catmullrom',
    0.5,
  ),
  holiday: new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-34, 9.6, -40),
      new THREE.Vector3(-18, 7.6, -22),
      new THREE.Vector3(-8.5, 6.75, -14.5),
      new THREE.Vector3(0.0, 6.35, -11.8),
      new THREE.Vector3(9.5, 6.85, -14.5),
      new THREE.Vector3(21, 8.1, -26),
      new THREE.Vector3(36, 10.6, -46),
    ],
    false,
    'catmullrom',
    0.5,
  ),
};

// Monotone non-uniform speed curve: brisk approach/depart, unhurried glide near moon & tree.
function easeFlightU(u) {
  const c = Math.max(0, Math.min(1, u));
  return Math.max(0, Math.min(1, c + 0.075 * Math.sin(Math.PI * 2 * c)));
}

const _wPos = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
const _curvePos = new THREE.Vector3();
const _curveTan = new THREE.Vector3();
const _tanPrev = new THREE.Vector3();
const _tanNext = new THREE.Vector3();
const _heraldPos = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();

// ---------- Warm-gold breathing herald starlight near the moon ----------
function createHeraldStar(ctx) {
  const group = new THREE.Group();
  group.name = 'santa-herald-star';
  group.visible = false;

  const core = glowSprite(0xfff5d8, 1.35, 0.92);
  const halo = glowSprite(0xffcb70, 3.6, 0.56);
  const rayH = glowSprite(0xffe7b0, 1.0, 0.65);
  rayH.scale.set(3.4, 0.24, 1);
  const rayV = glowSprite(0xffe7b0, 1.0, 0.52);
  rayV.scale.set(0.24, 2.5, 1);

  const sprites = [core, halo, rayH, rayV];
  for (const sp of sprites) {
    sp.material.fog = false;
    sp.renderOrder = 3;
    group.add(sp);
  }
  ctx.scene.add(group);
  return { group, core, halo, rayH, rayV, sprites };
}

function updateHeraldStar(ctx, herald, t, phaseProgress, mode) {
  if (!herald) return;
  const env = Math.sin(Math.max(0, Math.min(1, phaseProgress)) * Math.PI);
  const breathe = 0.78 + 0.22 * Math.sin(t * 7.2);
  const boost = mode === 'holiday' ? 1.18 : 1.0;
  const alpha = env * breathe;

  // Anchor slightly below-right of the moon (or upper-left sky if moon hidden in day)
  if (ctx.moonGroup) {
    _heraldPos.copy(ctx.moonGroup.position).sub(ctx.camera.position);
    const dist = Math.max(12, _heraldPos.length());
    _heraldPos.normalize().multiplyScalar(Math.min(44, dist * 0.74));
    ctx.camera.getWorldDirection(_camFwd);
    _camRight.crossVectors(_camFwd, THREE.Object3D.DEFAULT_UP).normalize();
    _camUp.crossVectors(_camRight, _camFwd).normalize();
    herald.group.position
      .copy(ctx.camera.position)
      .add(_heraldPos)
      .addScaledVector(_camRight, 2.4)
      .addScaledVector(_camUp, -1.35);
  } else {
    herald.group.position.set(-16, 10.4, -30);
  }

  herald.group.visible = alpha > 0.01;
  herald.core.scale.setScalar((1.15 + 0.45 * breathe) * boost);
  herald.core.material.opacity = Math.min(1, alpha * 0.96);
  herald.halo.scale.setScalar((3.2 + 0.9 * breathe) * boost);
  herald.halo.material.opacity = alpha * 0.54;
  herald.rayH.scale.set((3.0 + 1.1 * breathe) * boost, 0.24 * boost, 1);
  herald.rayH.material.opacity = alpha * 0.62;
  herald.rayV.scale.set(0.24 * boost, (2.2 + 0.8 * breathe) * boost, 1);
  herald.rayV.material.opacity = alpha * 0.5;
}

// ---------- Delicate warm-gold stardust particle trail (ring buffer) ----------
function createStardustTrail(ctx) {
  const isSaver = ctx.q && ctx.q.name === 'saver';
  const count = isSaver ? 60 : 120;
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const age = new Float32Array(count);
  const size = new Float32Array(count);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    age[i] = 99;
    life[i] = 1;
    pos[i * 3 + 1] = -999;
    seed[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(count), 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: dotTexture() },
      uTime: { value: 0 },
      uPxPerUnit: { value: ctx.pxPerUnit || 1200 },
      uColorA: { value: new THREE.Color(0xdca955) },
      uColorB: { value: new THREE.Color(0xf6dfaa) },
      uGlobalFade: { value: 0 },
    },
    vertexShader: `
      attribute float aAlpha;
      attribute float aSize;
      attribute float aSeed;
      uniform float uTime;
      uniform float uPxPerUnit;
      varying float vAlpha;
      varying float vTwinkle;
      varying float vMix;
      void main() {
        vAlpha = aAlpha;
        vTwinkle = 0.58 + 0.42 * sin(uTime * 7.5 + aSeed * 5.0);
        vMix = fract(aSeed * 1.73);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = max(1.0, -mv.z);
        gl_PointSize = clamp(aSize * uPxPerUnit / dist, 1.2, 15.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uGlobalFade;
      varying float vAlpha;
      varying float vTwinkle;
      varying float vMix;
      void main() {
        if (vAlpha <= 0.01) discard;
        float d = texture2D(uMap, gl_PointCoord).a;
        vec3 col = mix(uColorA, uColorB, vMix);
        gl_FragColor = vec4(col, d * vAlpha * vTwinkle * uGlobalFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'santa-stardust';
  points.frustumCulled = false;
  points.visible = false;
  ctx.scene.add(points);

  return {
    points, geo, mat, count,
    pos, vel, life, age, size,
    alpha: geo.getAttribute('aAlpha').array,
    cursor: 0,
    acc: 0,
    spawnLocal(group, lx, ly, lz, sMin, sMax, lifeMin, lifeMax) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      _wPos.set(lx, ly, lz).applyMatrix4(group.matrixWorld);
      this.pos[i * 3] = _wPos.x + (Math.random() - 0.5) * 0.24;
      this.pos[i * 3 + 1] = _wPos.y + (Math.random() - 0.5) * 0.20;
      this.pos[i * 3 + 2] = _wPos.z + (Math.random() - 0.5) * 0.20;
      this.vel[i * 3] = -0.28 - Math.random() * 0.50;
      this.vel[i * 3 + 1] = -0.14 + Math.random() * 0.28;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.18;
      this.life[i] = lifeMin + Math.random() * (lifeMax - lifeMin);
      this.age[i] = 0;
      this.size[i] = sMin + Math.random() * (sMax - sMin);
    },
    clear() {
      for (let i = 0; i < this.count; i++) {
        this.age[i] = 99;
        this.alpha[i] = 0;
      }
      this.geo.getAttribute('aAlpha').needsUpdate = true;
    },
    preseed(group) {
      const steps = Math.min(26, this.count >> 1);
      for (let k = 0; k < steps; k++) {
        const back = (k / steps) * 4.8;
        const side = k % 2 === 0 ? -0.44 : 0.44;
        const i = this.cursor;
        this.cursor = (this.cursor + 1) % this.count;
        _wPos.set(-3.0 - back, -0.52 - Math.sin(back * 0.65) * 0.12 + (Math.random() - 0.5) * 0.26, side + (Math.random() - 0.5) * 0.26)
          .applyMatrix4(group.matrixWorld);
        this.pos[i * 3] = _wPos.x;
        this.pos[i * 3 + 1] = _wPos.y;
        this.pos[i * 3 + 2] = _wPos.z;
        this.vel[i * 3] = -0.22 - Math.random() * 0.34;
        this.vel[i * 3 + 1] = (Math.random() - 0.5) * 0.16;
        this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.14;
        this.life[i] = 2.1;
        this.age[i] = (k / steps) * 1.65;
        this.size[i] = 0.13 + Math.random() * 0.15;
        this.alpha[i] = Math.max(0, 1 - this.age[i] / this.life[i]) * 0.42;
      }
      this.geo.getAttribute('position').needsUpdate = true;
      this.geo.getAttribute('aAlpha').needsUpdate = true;
      this.geo.getAttribute('aSize').needsUpdate = true;
    },
    update(group, t, dt, fade, pxPerUnit, rateMul = 1) {
      this.mat.uniforms.uTime.value = t;
      this.mat.uniforms.uPxPerUnit.value = pxPerUnit;
      this.mat.uniforms.uGlobalFade.value = fade;
      if (!group.visible || fade <= 0.01) {
        this.points.visible = false;
        return;
      }
      this.points.visible = true;
      const rate = (isSaver ? 9 : 16) * rateMul;
      this.acc += dt * rate;
      while (this.acc >= 1) {
        this.acc -= 1;
        this.spawnLocal(group, -2.98, -0.52, -0.44, 0.12, 0.25, 1.3, 2.3);
        this.spawnLocal(group, -2.98, -0.52, 0.44, 0.12, 0.25, 1.3, 2.3);
      }
      for (let i = 0; i < this.count; i++) {
        if (this.age[i] >= this.life[i]) {
          this.alpha[i] = 0;
          continue;
        }
        this.age[i] += dt;
        const k = this.age[i] / this.life[i];
        if (k >= 1) {
          this.alpha[i] = 0;
          continue;
        }
        this.pos[i * 3] += this.vel[i * 3] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        this.vel[i * 3 + 1] += 0.04 * dt;
        this.alpha[i] = Math.pow(1 - k, 1.45) * 0.44;
      }
      this.geo.getAttribute('position').needsUpdate = true;
      this.geo.getAttribute('aAlpha').needsUpdate = true;
      this.geo.getAttribute('aSize').needsUpdate = true;
    },
  };
}

// ---------- Lightweight fallback if sleigh.glb ever fails to load ----------
function buildFallbackGroup() {
  const g = new THREE.Group();
  g.name = 'sleigh-fallback';
  const red = physical({ color: 0x5c1118, roughness: 0.35, metalness: 0.15, emissive: 0x240609, emissiveIntensity: 0.38 });
  const gold = physical({ color: 0xd4ac64, roughness: 0.26, metalness: 0.9, emissive: 0x3b2609, emissiveIntensity: 0.32 });
  const deerMat = physical({ color: 0x6b4730, roughness: 0.85, emissive: 0x1e120b, emissiveIntensity: 0.42 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.52, 0.82), red);
  body.position.set(-1.85, -0.04, 0);
  g.add(body);
  for (const s of [-0.42, 0.42]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.05, 0.05), gold);
    r.position.set(-1.85, -0.56, s);
    g.add(r);
  }
  for (const d of DEER_SLOTS) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), deerMat);
    m.scale.set(1.8, 0.9, 0.65);
    m.position.set(d.pos[0], d.pos[1], d.pos[2]);
    g.add(m);
  }
  const lanternGlow = glowSprite(0xffc970, 0.95, 0.68);
  lanternGlow.position.set(-0.73, 0.58, 0);
  g.add(lanternGlow);
  return { group: g, materials: [red, gold, deerMat], sprites: [{ sprite: lanternGlow, baseOp: 0.68, baseScale: 0.95, pulse: 5.0 }] };
}

// ---------- Tune GLB PBR materials for quiet winter night sky ----------
function tuneMaterial(mat, kind) {
  if (!mat) return;
  if (mat.map) {
    mat.map.colorSpace = THREE.SRGBColorSpace;
    mat.emissiveMap = mat.map;
    mat.emissive = new THREE.Color(0xffffff);
    mat.emissiveIntensity = kind === 'deer' ? 0.30 : kind === 'santa' ? 0.34 : 0.28;
  } else {
    mat.emissive = new THREE.Color(0x281812);
    mat.emissiveIntensity = 0.20;
  }
  if (kind === 'sleigh') {
    mat.envMapIntensity = 1.1;
  } else if (kind === 'santa') {
    mat.envMapIntensity = 0.55;
  } else {
    mat.envMapIntensity = 0.52;
  }
  mat.side = THREE.DoubleSide;
  mat.transparent = false;
  mat.depthWrite = true;
  mat.needsUpdate = true;
  registerEnvMaterial(mat);
}

// ---------- Build delicate antique gold curved reins ----------
function buildReins(sleighPos, leftAnchor, rightAnchor, deerEntries) {
  const matGold = physical({
    color: 0xdab464,
    metalness: 0.92,
    roughness: 0.26,
    envMapIntensity: 1.6,
    emissive: 0x3b2609,
    emissiveIntensity: 0.36,
  });
  const group = new THREE.Group();
  group.name = 'sleigh-reins';
  const addCurve = (p0, p1, sag, rad) => {
    const mid = p0.clone().lerp(p1, 0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, rad, 4, false), matGold);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  };
  const rearL = deerEntries[0];
  const rearR = deerEntries[1];
  const leadL = deerEntries[2];
  const leadR = deerEntries[3];

  const neckPos = (entry) => DEER_NECK_LOCAL.clone().multiplyScalar(entry.slot.scale).add(entry.basePos);
  const nRL = neckPos(rearL);
  const nRR = neckPos(rearR);
  const nLL = neckPos(leadL);
  const nLR = neckPos(leadR);

  // Outer harness traces from sleigh prow sides to rear deer & onward to lead deer
  const prowL = sleighPos.clone().add(new THREE.Vector3(0.92, -0.18, -0.34));
  const prowR = sleighPos.clone().add(new THREE.Vector3(0.92, -0.18, 0.34));
  addCurve(prowL, nRL.clone().add(new THREE.Vector3(-0.02, -0.14, -0.22)), 0.14, 0.011);
  addCurve(prowR, nRR.clone().add(new THREE.Vector3(-0.02, -0.14, 0.22)), 0.14, 0.011);
  addCurve(nRL.clone().add(new THREE.Vector3(0.02, -0.14, -0.22)), nLL.clone().add(new THREE.Vector3(-0.02, -0.14, -0.20)), 0.09, 0.010);
  addCurve(nRR.clone().add(new THREE.Vector3(0.02, -0.14, 0.22)), nLR.clone().add(new THREE.Vector3(-0.02, -0.14, 0.20)), 0.09, 0.010);

  // Steering lines directly from Santa's left/right gloved hands to left/right deer
  addCurve(leftAnchor, nRL, 0.12, 0.008);
  addCurve(rightAnchor, nRR, 0.12, 0.008);
  addCurve(leftAnchor, nLL, 0.20, 0.007);
  addCurve(rightAnchor, nLR, 0.20, 0.007);

  return { group, matGold };
}

// ---------- Assemble loaded CC0 GLB into animated rig ----------
function buildLoadedRig(ctx, gltf) {
  const root = gltf.scene;
  const sleighRoot = root.getObjectByName('SleighRoot');
  const deerMaster = root.getObjectByName('ReindeerMaster');
  if (!sleighRoot || !deerMaster) return null;

  const group = new THREE.Group();
  group.name = 'sleigh-cc0-rig';

  sleighRoot.parent && sleighRoot.parent.remove(sleighRoot);
  sleighRoot.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
      const isSanta = /santa/i.test(o.name);
      tuneMaterial(o.material, isSanta ? 'santa' : 'sleigh');
    }
  });
  group.add(sleighRoot);

  sleighRoot.updateMatrixWorld(true);
  const lanternObj = sleighRoot.getObjectByName('LanternAnchor');
  const reinsLObj = sleighRoot.getObjectByName('ReinsLeftAnchor');
  const reinsRObj = sleighRoot.getObjectByName('ReinsRightAnchor');
  const lanternPos = lanternObj ? lanternObj.position.clone().add(sleighRoot.position) : new THREE.Vector3(-0.71, 0.68, 0);
  const reinsL = reinsLObj ? reinsLObj.position.clone().add(sleighRoot.position) : new THREE.Vector3(-1.60, 0.42, -0.24);
  const reinsR = reinsRObj ? reinsRObj.position.clone().add(sleighRoot.position) : new THREE.Vector3(-1.60, 0.42, 0.24);

  // Hanging vintage warm-amber lantern visual + short-radius local PointLight
  const lanternCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.048, 0.13, 6),
    new THREE.MeshBasicMaterial({ color: 0xffdea0, fog: false }),
  );
  lanternCore.position.copy(lanternPos);
  group.add(lanternCore);

  const capMat = physical({ color: 0xdab464, metalness: 0.92, roughness: 0.24, envMapIntensity: 1.6, emissive: 0x3b2609, emissiveIntensity: 0.3 });
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.075, 6), capMat);
  lanternCap.position.set(lanternPos.x, lanternPos.y + 0.095, lanternPos.z);
  group.add(lanternCap);

  const lanternSprite = glowSprite(0xffca72, 1.15, 0.78);
  lanternSprite.position.copy(lanternPos);
  group.add(lanternSprite);

  const isSaver = ctx.q && ctx.q.name === 'saver';
  let lanternLight = null;
  if (!isSaver) {
    lanternLight = new THREE.PointLight(0xffbd66, 3.2, 7.5, 1.8);
    lanternLight.castShadow = false;
    lanternLight.position.set(lanternPos.x, lanternPos.y + 0.12, lanternPos.z + 0.32);
    group.add(lanternLight);
  }

  deerMaster.parent && deerMaster.parent.remove(deerMaster);
  let deerMeshRef = null;
  deerMaster.traverse((o) => {
    if (o.isMesh && !deerMeshRef) deerMeshRef = o;
  });
  let hasLegWeights = false;
  if (deerMeshRef) {
    const geo = deerMeshRef.geometry;
    if (geo && geo.attributes && geo.attributes.color) {
      geo.setAttribute('aLegW', geo.attributes.color);
      geo.deleteAttribute('color');
      hasLegWeights = true;
    } else if (geo && geo.attributes && geo.attributes.aLegW) {
      hasLegWeights = true;
    }
    tuneMaterial(deerMeshRef.material, 'deer');
    deerMeshRef.material.vertexColors = false;
  }

  const deerEntries = [];
  let rudolphNose = null;
  let rudolphGlow = null;
  const rudolphMat = physical({
    color: 0xb81c24,
    roughness: 0.20,
    metalness: 0.10,
    clearcoat: 0.9,
    emissive: 0xff2c22,
    emissiveIntensity: 1.35,
  });

  for (const slot of DEER_SLOTS) {
    const holder = new THREE.Group();
    holder.name = 'deer-' + slot.name;
    const clone = deerMaster.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.setScalar(1);
    let gallopUniform = null;
    if (hasLegWeights && deerMeshRef) {
      const gm = createDeerGallopMaterial(deerMeshRef.material, slot.phase);
      gallopUniform = gm.phaseUniform;
      clone.traverse((o) => {
        if (o.isMesh) {
          o.material = gm.mat;
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
    } else {
      clone.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
    }
    holder.add(clone);
    const basePos = new THREE.Vector3(...slot.pos);
    holder.position.copy(basePos);
    holder.scale.setScalar(slot.scale);
    holder.rotation.y = slot.rotY || 0;
    group.add(holder);

    if (slot.isRudolph) {
      rudolphNose = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), rudolphMat);
      rudolphNose.name = 'rudolph-nose';
      group.add(rudolphNose);
      rudolphGlow = glowSprite(0xff3e30, 0.44, 0.68);
      group.add(rudolphGlow);
    }

    deerEntries.push({ holder, basePos, slot, gallopUniform });
  }

  const reins = buildReins(sleighRoot.position, reinsL, reinsR, deerEntries);
  group.add(reins.group);

  const mixers = [];
  if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
    const clip = gltf.animations.find((a) => /gallop|run/i.test(a.name)) || gltf.animations[0];
    for (const d of deerEntries) {
      const m = new THREE.AnimationMixer(d.holder);
      const act = m.clipAction(clip);
      act.time = (d.slot.phase / (Math.PI * 2)) * clip.duration;
      act.play();
      mixers.push(m);
    }
  }

  return {
    group,
    sleighRoot,
    deerEntries,
    mixers,
    lanternLight,
    rudolphNose,
    rudolphGlow,
    sprites: [
      { sprite: lanternSprite, baseOp: 0.78, baseScale: 1.15, pulse: 5.0 },
      ...(rudolphGlow ? [{ sprite: rudolphGlow, baseOp: 0.68, baseScale: 0.44, pulse: 3.8 }] : []),
    ],
  };
}

// ---------- Public API ----------
export function createSantaRig(ctx) {
  if (ctx.santaRig) return ctx.santaRig;

  const group = new THREE.Group();
  group.name = 'santa-sleigh';
  group.visible = false;
  group.rotation.order = 'YZX';

  // Roomy invisible hitbox covering the full ~6.5m formation for easy tapping
  const hit = new THREE.Mesh(
    new THREE.BoxGeometry(8.6, 3.6, 2.8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.name = 'santa-hit';
  hit.position.set(0.0, 0.14, 0.0);
  group.add(hit);

  const fallback = buildFallbackGroup();
  group.add(fallback.group);

  const trail = createStardustTrail(ctx);
  const herald = createHeraldStar(ctx);
  ctx.scene.add(group);

  ctx.santa = group;
  ctx.santaHit = hit;

  const rig = {
    group,
    hit,
    trail,
    herald,
    active: fallback,
    loadedRig: null,
    loading: false,
    loaded: false,
    lastPos: new THREE.Vector3(),
    hasPrevPos: false,
  };
  ctx.santaRig = rig;

  rig.loading = true;
  (async () => {
    try {
      const gltf = await loadGLB(ASSET_URLS.sleigh, { cache: false });
      if (!gltf || !gltf.scene) return;
      if (ctx.disposed) {
        disposeObjectResources(gltf.scene);
        return;
      }
      const loadedRig = buildLoadedRig(ctx, gltf);
      if (!loadedRig) {
        disposeObjectResources(gltf.scene);
        return;
      }
      group.remove(fallback.group);
      disposeObjectGeometries(fallback.group);
      fallback.materials.forEach((m) => m.dispose && m.dispose());
      fallback.sprites.forEach((sp) => sp.sprite.material && sp.sprite.material.dispose && sp.sprite.material.dispose());
      group.add(loadedRig.group);
      rig.loadedRig = loadedRig;
      rig.active = loadedRig;
      rig.loaded = true;
      animateRigPose(rig, ctx.elapsed || 0, 0, 1.0);
    } catch (err) {
      console.warn('[sleigh] GLB lazy load failed, using fallback:', err && err.message);
    } finally {
      rig.loading = false;
    }
  })();

  return rig;
}

function animateRigPose(rig, t, dt, fade) {
  const lr = rig.loadedRig;
  const active = rig.active;
  if (!active) return;

  if (active.sprites) {
    for (const sp of active.sprites) {
      const pulse = sp.pulse ? (0.9 + Math.sin(t * sp.pulse) * 0.1) : 1.0;
      sp.sprite.material.opacity = sp.baseOp * fade * pulse;
      if (sp.baseScale) sp.sprite.scale.setScalar(sp.baseScale * (0.96 + 0.07 * pulse));
    }
  }
  if (!lr) return;

  if (lr.lanternLight) {
    lr.lanternLight.intensity = (3.2 + Math.sin(t * 6.2) * 0.4) * fade;
  }

  for (const m of lr.mixers) m.update(dt);

  for (const d of lr.deerEntries) {
    const p = t * 6.4 + d.slot.phase;
    if (d.gallopUniform) d.gallopUniform.value = p;
    const bob = Math.sin(p) * 0.075;
    const pitch = Math.cos(p) * 0.082;
    const roll = Math.sin(p * 0.5) * 0.025;
    d.holder.position.set(d.basePos.x, d.basePos.y + bob, d.basePos.z);
    d.holder.rotation.set(roll, d.slot.rotY || 0, pitch);

    if (d.slot.isRudolph && lr.rudolphNose) {
      d.holder.updateMatrix();
      _tmpV.copy(DEER_NOSE_LOCAL).applyMatrix4(d.holder.matrix);
      lr.rudolphNose.position.copy(_tmpV);
      lr.rudolphGlow.position.copy(_tmpV);
    }
  }
}

function hideRig(rig) {
  if (!rig) return;
  rig.group.visible = false;
  if (rig.trail) rig.trail.points.visible = false;
  if (rig.herald) rig.herald.group.visible = false;
  rig.hasPrevPos = false;
}

export function updateSantaRig(ctx, t, dt, stateDt = dt) {
  if (!ctx.santaMachine) return;

  const step = stepSantaState(ctx.santaMachine, stateDt, {
    active: !ctx.entryMode,
    paused: Boolean(ctx.santaPaused),
    isHolidayWindow: Boolean(ctx.santaHolidayWindow),
    random: Math.random,
  });
  ctx.santaMachine = step.state;
  const st = step.state;
  const ev = step.events;

  // Dispatch phase transition events (preload on herald, sleigh bells, holiday treetop pulse)
  if (ev.enteredHerald) {
    createSantaRig(ctx);
    if (typeof ctx.onSantaEvent === 'function') {
      ctx.onSantaEvent({ type: 'herald', mode: st.mode });
    }
  }
  if (ev.enteredInteractive && typeof ctx.onSantaEvent === 'function') {
    ctx.onSantaEvent({ type: 'pass', mode: st.mode });
  }
  if (ev.enteredDepart && typeof ctx.onSantaEvent === 'function') {
    ctx.onSantaEvent({ type: 'depart', mode: st.mode });
  }
  if (ev.treetopPulse) {
    ctx.pulseLights();
    const count = ctx.quality === 'saver' ? 42 : 84;
    if (typeof ctx.burst === 'function') {
      ctx.burst(
        new THREE.Vector3(0, TREE.topY + 0.55, 0),
        [0xffdfa0, 0xfff2cc, 0xe8ba62],
        count,
        1.35,
        2.6,
        0.068,
        -0.82,
      );
    }
    if (typeof ctx.onSantaEvent === 'function') {
      ctx.onSantaEvent({ type: 'treetop-pulse', mode: st.mode });
    }
  }

  // Idle / cooldown: keep completely hidden and NEVER construct or fetch sleigh.glb in idle!
  if (st.phase === 'idle' || st.phase === 'cooldown') {
    hideRig(ctx.santaRig);
    return;
  }

  const rig = ctx.santaRig || createSantaRig(ctx);

  // Herald: sleigh stays hidden while sleigh.glb preloads; warm-gold starlight breathes near moon.
  if (st.phase === 'herald') {
    rig.group.visible = false;
    if (rig.trail) rig.trail.points.visible = false;
    rig.hasPrevPos = false;
    updateHeraldStar(ctx, rig.herald, t, getSantaPhaseProgress(st), st.mode);
    return;
  }

  if (rig.herald) rig.herald.group.visible = false;
  if (!isSantaVisiblePhase(st.phase)) {
    hideRig(rig);
    return;
  }

  // Visible flight phases: approach -> cruise -> interactive -> depart along smooth 3D spline
  const cfg = getSantaModeConfig(st.mode);
  const curve = FLIGHT_CURVES[st.mode] || FLIGHT_CURVES.regular;
  const rawU = getSantaFlightProgress(st);
  const s = easeFlightU(rawU);

  curve.getPointAt(s, _curvePos);
  curve.getTangentAt(s, _curveTan);

  const yaw = Math.atan2(-_curveTan.z, _curveTan.x);
  const horizLen = Math.hypot(_curveTan.x, _curveTan.z);
  const pitch = Math.atan2(_curveTan.y, Math.max(1e-4, horizLen)) * 0.85;

  // Natural gentle banking into spline turns
  const s0 = Math.max(0, s - 0.018);
  const s1 = Math.min(1, s + 0.018);
  curve.getTangentAt(s0, _tanPrev);
  curve.getTangentAt(s1, _tanNext);
  const y0 = Math.atan2(-_tanPrev.z, _tanPrev.x);
  const y1 = Math.atan2(-_tanNext.z, _tanNext.x);
  let dYaw = y1 - y0;
  if (dYaw > Math.PI) dYaw -= Math.PI * 2;
  if (dYaw < -Math.PI) dYaw += Math.PI * 2;
  const bankRoll = THREE.MathUtils.clamp(dYaw * 0.85, -0.22, 0.22) + Math.sin(t * 0.9) * 0.022;

  // Smooth fade & perspective scale during approach and depart
  const phaseP = getSantaPhaseProgress(st);
  let fade = 1.0;
  let distScale = 1.0;
  if (st.phase === 'approach') {
    const sm = phaseP * phaseP * (3 - 2 * phaseP);
    fade = sm;
    distScale = 0.22 + 0.78 * sm;
  } else if (st.phase === 'depart') {
    const sm = 1 - phaseP * phaseP * (3 - 2 * phaseP);
    fade = sm;
    distScale = 0.20 + 0.80 * sm;
  }

  rig.group.visible = true;
  rig.group.position.copy(_curvePos);
  rig.group.rotation.set(bankRoll, yaw, pitch, 'YZX');
  rig.group.scale.setScalar(distScale * cfg.scale);
  rig.group.updateMatrixWorld(true);

  animateRigPose(rig, t, dt, fade);

  if (!rig.hasPrevPos || _prevPos.copy(rig.lastPos).distanceTo(rig.group.position) > 4.0) {
    rig.trail.clear();
    rig.trail.preseed(rig.group);
    rig.hasPrevPos = true;
  }
  rig.lastPos.copy(rig.group.position);

  rig.trail.update(
    rig.group,
    t,
    dt,
    fade,
    ctx.pxPerUnit || 1200,
    st.mode === 'holiday' ? 1.25 : 1.0,
  );
}
