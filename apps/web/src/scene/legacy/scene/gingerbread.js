// Miniature gingerbread bakery & cozy cookie residents at the foot of the tree.
// Features:
//  - Procedural fallback + async Meshopt GLB swap (gingerbread.glb, zero blob: URLs)
//  - Warm caramel bakery beside the cabin yard with night-modulated amber sugar windows
//    (zero PointLights) and subtle wind-advected sweet chimney smoke (disabled on saver)
//  - 2 permanent residents:
//      * ginger-0 (pine scarf): strolls near bakery & boards T7 train caboose for a lap
//      * ginger-1 (gold scarf): strolls near bakery, walks outer clearing path to T8
//        campfire safe warming spot, and glances up at T6 signpost owl
//  - Optional Annual Gingerbread Resident (12/24–25 when enabled by owner):
//      * custom scarf color + golden CrownStar, delivered via T7 train caboose (ginger-0
//        politely yields seat), settling at the bakery welcome spot with blessing popup.
import { GINGERBREAD_SCARF_META } from '@anson-tree/shared';
import * as THREE from 'three';
import { ASSET_URLS } from '../../assets.js';
import { burst } from './effects.js';
import { LAYOUT } from './layout.js';
import { disposeObjectGeometries, loadGLB } from './meshLoader.js';
import { triggerOwlResidentGlance } from './owl.js';
import { registerEnvMaterial, standard } from './pbr.js';
import { glowTexture } from './textures.js';

const BAKERY_ROT_Y = 1.12;
const TAP_COOLDOWN_S = 0.55;
const ANNUAL_MAX_RIDE_S = 6.0;
const ANNUAL_MIN_RIDE_S = 1.8;

// Outer clearing walk waypoints for ginger-1 between bakery & campfire warming spot.
// Every segment stays well outside the narrow-gauge train loop, cabin, owl & bench.
const GINGER1_PATH = [
  [-4.96, -0.72],
  [-4.32, -1.96],
  [-2.95, -3.65],
  [0.25, -4.18],
  [2.75, -3.72],
  [3.48, -3.16],
];

const GINGER0_HOME = [-4.14, -1.24];
const GINGER0_BOARD = [-3.92, -0.82];
const ANNUAL_WELCOME = [-4.42, -0.74];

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

function scarfHexFor(colorKey) {
  const found = GINGERBREAD_SCARF_META.find((m) => m.key === colorKey);
  return found ? found.hexNum : 0x8e242c;
}

function angleLerp(cur, target, alpha) {
  const diff = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
  return cur + diff * alpha;
}

function buildFallbackBakery(mats) {
  const g = new THREE.Group();
  g.name = 'gingerbread-bakery-fallback';
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.032, 0.52), mats.icing);
  base.position.set(0, 0.016, 0.01);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.34, 0.40), mats.cookie);
  body.position.set(0, 0.195, 0);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.28, 4), mats.icing);
  roof.rotation.y = Math.PI * 0.25;
  roof.position.set(0, 0.495, 0);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.20, 0.02), mats.dark);
  door.position.set(0, 0.125, 0.205);
  const winL = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.088, 0.02), mats.window);
  winL.position.set(-0.16, 0.22, 0.205);
  const winR = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.088, 0.02), mats.window);
  winR.position.set(0.16, 0.22, 0.205);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.18, 0.09), mats.cookie);
  chimney.position.set(0.15, 0.56, -0.05);
  g.add(base, body, roof, door, winL, winR, chimney);
  return g;
}

function buildFallbackResident(mats, scarfMat, showCrown) {
  const root = new THREE.Group();
  root.name = 'gingerbread-resident-fallback';

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 7), mats.cookie);
  body.position.set(0, 0.14, 0);
  body.scale.set(1.0, 1.15, 0.62);
  root.add(body);

  for (const sx of [-0.036, 0.036]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.08, 7), mats.cookie);
    leg.position.set(sx, 0.04, 0);
    root.add(leg);
  }

  const head = new THREE.Group();
  head.name = 'GingerHead';
  head.position.set(0, 0.225, 0);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.066, 10, 7), mats.cookie);
  headMesh.position.set(0, 0.055, 0);
  headMesh.scale.set(1.05, 0.96, 0.68);
  head.add(headMesh);
  const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), mats.brass);
  crown.name = 'CrownStar';
  crown.position.set(0, 0.135, 0);
  crown.visible = showCrown;
  head.add(crown);
  root.add(head);

  const armL = new THREE.Group();
  armL.name = 'GingerArmL';
  armL.position.set(-0.072, 0.195, 0);
  const armLM = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.022, 0.072, 6), mats.cookie);
  armLM.position.set(-0.022, -0.026, 0);
  armLM.rotation.z = -0.62;
  armL.add(armLM);
  root.add(armL);

  const armR = new THREE.Group();
  armR.name = 'GingerArmR';
  armR.position.set(0.072, 0.195, 0);
  const armRM = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.022, 0.072, 6), mats.cookie);
  armRM.position.set(0.022, -0.026, 0);
  armRM.rotation.z = 0.62;
  armR.add(armRM);
  root.add(armR);

  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.015, 5, 10), scarfMat);
  scarf.name = 'GingerScarf';
  scarf.rotation.x = Math.PI * 0.5;
  scarf.position.set(0, 0.214, 0);
  root.add(scarf);

  return { root, head, armL, armR, crown, scarfMat };
}

function cloneGlbResident(template, scarfHex, showCrown) {
  const cloned = template.clone(true);
  cloned.position.set(0, 0, 0);
  cloned.rotation.set(0, 0, 0);
  cloned.scale.setScalar(1);

  let scarfMat = null;
  cloned.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    if (o.material) {
      o.material = o.material.clone();
      o.material.envMapIntensity = o.material.metalness > 0.5 ? 0.85 : 0.28;
      if (o.material.name === 'Mat_GingerScarf') {
        o.material.color.setHex(scarfHex);
        scarfMat = o.material;
      }
      o.material.needsUpdate = true;
      registerEnvMaterial(o.material);
    }
  });

  const head = cloned.getObjectByName('GingerHead') || null;
  const armL = cloned.getObjectByName('GingerArmL') || null;
  const armR = cloned.getObjectByName('GingerArmR') || null;
  const crown = cloned.getObjectByName('CrownStar') || null;
  if (crown) crown.visible = showCrown;

  return { root: cloned, head, armL, armR, crown, scarfMat };
}

function samplePolyline(pts, u) {
  const clamped = THREE.MathUtils.clamp(u, 0, 1);
  const segCount = pts.length - 1;
  if (segCount <= 0) return { x: pts[0][0], z: pts[0][1], yaw: 0 };
  const scaled = clamped * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const a = pts[idx];
  const b = pts[idx + 1];
  const x = a[0] + (b[0] - a[0]) * localT;
  const z = a[1] + (b[1] - a[1]) * localT;
  const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return { x, z, yaw };
}

export function buildGingerbread(ctx) {
  const root = new THREE.Group();
  root.name = 'gingerbread-system';
  ctx.scene.add(root);

  const [bx, bz] = LAYOUT.gingerbreadBakery || [-4.75, -1.35];
  const by = groundYAt(bx, bz);

  const fbMats = {
    cookie: standard({ color: 0x98613b, roughness: 0.84, envMapIntensity: 0.24 }),
    dark: standard({ color: 0x6b3f22, roughness: 0.86, envMapIntensity: 0.2 }),
    icing: standard({ color: 0xf0ebe0, roughness: 0.68, envMapIntensity: 0.28 }),
    window: standard({
      color: 0xffc86e,
      emissive: 0xffb44c,
      emissiveIntensity: 1.45,
      roughness: 0.24,
      envMapIntensity: 0.35,
    }),
    brass: standard({ color: 0xd9b15e, roughness: 0.3, metalness: 0.85, envMapIntensity: 0.9 }),
  };

  // 1. Gingerbread Bakery
  const bakeryPivot = new THREE.Group();
  bakeryPivot.name = 'gingerbread-bakery';
  bakeryPivot.position.set(bx, by, bz);
  bakeryPivot.rotation.y = BAKERY_ROT_Y;
  root.add(bakeryPivot);

  const bakeryModelSlot = new THREE.Group();
  bakeryModelSlot.name = 'gingerbread-bakery-model';
  bakeryPivot.add(bakeryModelSlot);

  const bakeryFallback = buildFallbackBakery(fbMats);
  bakeryModelSlot.add(bakeryFallback);

  const bakeryHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.84, 0.78),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  bakeryHit.position.set(0, 0.38, 0.04);
  bakeryHit.name = 'gingerbread-bakery-hit';
  bakeryPivot.add(bakeryHit);

  // Subtle sweet chimney smoke pool (strictly disabled on saver tier)
  const smokeCount = ctx.quality === 'saver' ? 0 : ctx.quality === 'high' ? 4 : 3;
  const smokeTex = smokeCount > 0 ? glowTexture() : null;
  const smokePool = [];
  for (let i = 0; i < smokeCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex,
      color: 0xf3ede4,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 4;
    root.add(sp);
    smokePool.push({ sprite: sp, phase: i / smokeCount });
  }

  // 2. Helper to create a resident slot (permanent or annual)
  const makeResidentSlot = (id, scarfColor, showCrown, hitName, residentIndex) => {
    const holder = new THREE.Group();
    holder.name = `gingerbread-${id}`;
    const bodyTilt = new THREE.Group();
    bodyTilt.name = `gingerbread-${id}-tilt`;
    holder.add(bodyTilt);

    const scarfMat = standard({
      color: scarfHexFor(scarfColor),
      roughness: 0.82,
      envMapIntensity: 0.24,
    });
    const rig = buildFallbackResident(fbMats, scarfMat, showCrown);
    bodyTilt.add(rig.root);

    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(id === 'annual' ? 0.28 : 0.24, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.set(0, 0.19, 0);
    hit.name = hitName;
    if (residentIndex !== null) hit.userData.residentIndex = residentIndex;
    holder.add(hit);

    root.add(holder);
    return {
      id,
      holder,
      bodyTilt,
      rig,
      fallbackRoot: rig.root,
      hit,
      scarfColor,
      showCrown,
      tapT: -10,
      lastTapAt: -10,
      state: 'home',
      stateElapsed: 0,
      walkProgress: 0,
      mountedOnTrain: false,
      rideElapsed: 0,
      owlGlanceTriggered: false,
    };
  };

  const r0 = makeResidentSlot('resident-0', 'pine', false, 'gingerbread-resident-hit', 0);
  r0.holder.position.set(GINGER0_HOME[0], groundYAt(GINGER0_HOME[0], GINGER0_HOME[1]), GINGER0_HOME[1]);
  r0.holder.rotation.y = 0.82;

  const r1 = makeResidentSlot('resident-1', 'gold', false, 'gingerbread-resident-hit', 1);
  r1.holder.position.set(GINGER1_PATH[0][0], groundYAt(GINGER1_PATH[0][0], GINGER1_PATH[0][1]), GINGER1_PATH[0][1]);
  r1.holder.rotation.y = 1.25;

  const annual = makeResidentSlot('annual', 'crimson', true, 'gingerbread-annual-hit', null);
  annual.state = 'hidden';
  annual.holder.visible = false;
  annual.holder.position.set(
    ANNUAL_WELCOME[0],
    groundYAt(ANNUAL_WELCOME[0], ANNUAL_WELCOME[1]),
    ANNUAL_WELCOME[1],
  );
  annual.holder.rotation.y = 1.05;

  const state = {
    root,
    bakeryPivot,
    bakeryModelSlot,
    bakeryFallback,
    bakeryTapT: -10,
    bakeryLastTapAt: -10,
    bakeryWindowMats: [fbMats.window],
    bakeryChimneyLocal: new THREE.Vector3(0.155, 0.68, -0.055),
    smokePool,
    residents: [r0, r1],
    annual,
    annualYear: null,
    annualData: null,
    loaded: false,
    glbResidentTemplate: null,
    scratch: {
      chimneyWorld: new THREE.Vector3(),
      cabooseWorld: new THREE.Vector3(),
      residentWorld: new THREE.Vector3(),
    },
  };

  ctx.gingerbreadSystem = state;
  ctx.gingerbreadBakeryHit = bakeryHit;
  ctx.gingerbreadResidentHits = [r0.hit, r1.hit];
  ctx.gingerbreadAnnualHit = annual.hit;
  ctx.gingerbreadBuilt = true;
  ctx.gingerbreadAssetLoaded = false;
  ctx.gingerbreadResidentCount = 2;
  ctx.gingerbreadRidingTrain = false;
  ctx.gingerbreadAnnualState = 'hidden';
  ctx.gingerbreadAnnualYear = null;

  // 3. Async load Blender gingerbread.glb and swap out fallbacks cleanly
  loadGLB(ASSET_URLS.gingerbread).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.gingerbreadSystem) return;
    const gBakery = gltf.scene.getObjectByName('GingerbreadBakery');
    const gResident = gltf.scene.getObjectByName('GingerbreadResident');
    if (!gBakery || !gResident) return;

    // Swap bakery model
    const bClone = gBakery.clone(true);
    bClone.position.set(0, 0, 0);
    bClone.rotation.set(0, 0, 0);
    bClone.scale.setScalar(1);
    const winMats = [];
    bClone.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = false;
      if (o.material) {
        o.material = o.material.clone();
        o.material.envMapIntensity = o.material.metalness > 0.5 ? 0.85 : 0.28;
        if (o.material.name === 'Mat_BakeryWindow') {
          o.material.emissive = new THREE.Color(0xffb44c);
          o.material.emissiveIntensity = 1.45;
          winMats.push(o.material);
        }
        o.material.needsUpdate = true;
        registerEnvMaterial(o.material);
      }
    });

    state.bakeryModelSlot.remove(state.bakeryFallback);
    disposeObjectGeometries(state.bakeryFallback);
    state.bakeryFallback = null;
    state.bakeryModelSlot.add(bClone);
    if (winMats.length > 0) state.bakeryWindowMats = winMats;

    // Swap both permanent residents + annual resident
    state.glbResidentTemplate = gResident;
    for (const slot of [r0, r1, annual]) {
      const nextRig = cloneGlbResident(gResident, scarfHexFor(slot.scarfColor), slot.showCrown);
      slot.bodyTilt.remove(slot.fallbackRoot);
      disposeObjectGeometries(slot.fallbackRoot);
      slot.fallbackRoot = null;
      slot.rig = nextRig;
      slot.bodyTilt.add(nextRig.root);
    }

    state.loaded = true;
    ctx.gingerbreadAssetLoaded = true;
  });
}

function mountOnCaboose(ctx, slot) {
  const anchor = ctx.trainCabooseAnchor;
  if (!anchor) return false;
  if (slot.holder.parent !== anchor) {
    anchor.add(slot.holder);
  }
  slot.holder.position.set(0, 0, 0);
  slot.holder.rotation.set(0, Math.PI, 0);
  slot.mountedOnTrain = true;
  slot.rideElapsed = 0;
  return true;
}

function detachToGround(ctx, state, slot, targetX, targetZ) {
  if (slot.holder.parent !== state.root) {
    state.root.add(slot.holder);
  }
  slot.holder.position.set(targetX, groundYAt(targetX, targetZ), targetZ);
  slot.mountedOnTrain = false;
  void ctx;
}

export function setAnnualGingerbread(ctx, data) {
  const state = ctx.gingerbreadSystem;
  if (!state) return;
  const annual = state.annual;

  if (!data) {
    if (annual.mountedOnTrain) {
      detachToGround(ctx, state, annual, ANNUAL_WELCOME[0], ANNUAL_WELCOME[1]);
    }
    annual.holder.visible = false;
    annual.state = 'hidden';
    state.annualYear = null;
    state.annualData = null;
    ctx.gingerbreadAnnualState = 'hidden';
    ctx.gingerbreadAnnualYear = null;
    ctx.gingerbreadRidingTrain = Boolean(state.residents[0].mountedOnTrain);
    return;
  }

  const prevYear = state.annualYear;
  const wasHidden = annual.state === 'hidden';
  annual.scarfColor = data.scarfColor || 'crimson';
  if (annual.rig && annual.rig.scarfMat) {
    annual.rig.scarfMat.color.setHex(scarfHexFor(annual.scarfColor));
  }
  if (annual.rig && annual.rig.crown) {
    annual.rig.crown.visible = true;
  }
  state.annualYear = data.year;
  state.annualData = data;
  ctx.gingerbreadAnnualYear = data.year;
  annual.holder.visible = true;

  if (wasHidden || prevYear !== data.year) {
    // Politely yield train caboose seat if ginger-0 is currently riding
    const r0 = state.residents[0];
    if (r0.mountedOnTrain) {
      const w = state.scratch.cabooseWorld;
      r0.holder.getWorldPosition(w);
      detachToGround(ctx, state, r0, GINGER0_HOME[0], GINGER0_HOME[1]);
      r0.state = 'home';
      r0.stateElapsed = 0;
    }

    if (mountOnCaboose(ctx, annual)) {
      annual.state = 'riding';
      ctx.gingerbreadAnnualState = 'riding';
      ctx.gingerbreadRidingTrain = true;
    } else {
      detachToGround(ctx, state, annual, ANNUAL_WELCOME[0], ANNUAL_WELCOME[1]);
      annual.holder.rotation.y = 1.05;
      annual.state = 'arrived';
      ctx.gingerbreadAnnualState = 'arrived';
      ctx.gingerbreadRidingTrain = Boolean(r0.mountedOnTrain);
    }
  }
}

export function triggerGingerbreadBakeryTap(ctx) {
  const state = ctx.gingerbreadSystem;
  if (!state) return false;
  const now = ctx.elapsed;
  if (now - state.bakeryLastTapAt < TAP_COOLDOWN_S) return false;
  state.bakeryLastTapAt = now;
  state.bakeryTapT = now;

  const origin = state.scratch.chimneyWorld;
  state.bakeryPivot.getWorldPosition(origin);
  origin.y += 0.45;
  const n = ctx.quality === 'saver' ? 8 : 16;
  burst(ctx, origin, [0xffe7b8, 0xf2cfa0, 0xfff8e6], n, 0.72, 1.05, 0.045, -1.1);
  return true;
}

export function triggerGingerbreadResidentTap(ctx, index = 0) {
  const state = ctx.gingerbreadSystem;
  if (!state) return false;
  const slot = state.residents[index] || state.residents[0];
  if (!slot) return false;
  const now = ctx.elapsed;
  if (now - slot.lastTapAt < TAP_COOLDOWN_S) return false;
  slot.lastTapAt = now;
  slot.tapT = now;

  const origin = state.scratch.residentWorld;
  slot.holder.getWorldPosition(origin);
  origin.y += 0.28;
  const n = ctx.quality === 'saver' ? 6 : 12;
  burst(ctx, origin, [0xffe6b2, 0xfff5dc, 0xdba968], n, 0.58, 0.9, 0.038, -1.0);
  return true;
}

export function triggerAnnualGingerbreadTap(ctx) {
  const state = ctx.gingerbreadSystem;
  if (!state || state.annual.state === 'hidden') return false;
  const slot = state.annual;
  const now = ctx.elapsed;
  slot.lastTapAt = now;
  slot.tapT = now;

  const origin = state.scratch.residentWorld;
  slot.holder.getWorldPosition(origin);
  origin.y += 0.34;
  const n = ctx.quality === 'saver' ? 10 : 20;
  burst(ctx, origin, [0xffe9a6, 0xffc65c, 0xfff8e6], n, 0.85, 1.15, 0.048, -1.15);
  return true;
}

function animateCookieRig(slot, t, mode, dt) {
  const rig = slot.rig;
  if (!rig) return;

  const tapAge = t - slot.tapT;
  const tapped = tapAge >= 0 && tapAge < 0.85;
  let hopY = 0;
  let tiltZ = 0;
  let spinY = 0;
  let armLZ = 0;
  let armRZ = 0;
  let armLX = 0;
  let armRX = 0;
  let headX = 0;
  let headZ = 0;

  if (tapped) {
    const u = tapAge / 0.85;
    hopY = Math.sin(u * Math.PI) * 0.095;
    spinY = Math.sin(u * Math.PI) * 0.42;
    armLZ = -1.65 - Math.sin(u * Math.PI * 5) * 0.35;
    armRZ = 1.65 + Math.sin(u * Math.PI * 5) * 0.35;
    headZ = Math.sin(u * Math.PI * 3) * 0.14;
  } else if (mode === 'walk') {
    hopY = Math.abs(Math.sin(t * 7.4)) * 0.022;
    tiltZ = Math.sin(t * 7.4) * 0.075;
    armLX = Math.sin(t * 7.4) * 0.38;
    armRX = -Math.sin(t * 7.4) * 0.38;
    headZ = -tiltZ * 0.5;
  } else if (mode === 'riding') {
    hopY = Math.abs(Math.sin(t * 5.2)) * 0.012;
    tiltZ = Math.sin(t * 2.8) * 0.05;
    armRZ = 1.45 + Math.sin(t * 7.8) * 0.36;
    armLZ = -0.25 + Math.sin(t * 3.1) * 0.12;
    headZ = Math.sin(t * 2.2) * 0.08;
  } else if (mode === 'warming') {
    // Cozy rubbing hands toward the campfire
    hopY = Math.sin(t * 2.4) * 0.006;
    armLX = -0.82 + Math.sin(t * 6.8) * 0.12;
    armRX = -0.82 - Math.sin(t * 6.8) * 0.12;
    armLZ = 0.28 + Math.sin(t * 6.8) * 0.08;
    armRZ = -0.28 - Math.sin(t * 6.8) * 0.08;
    headX = 0.06 + Math.sin(t * 1.9) * 0.04;
  } else if (mode === 'owl_gaze') {
    // Looking gently up toward the signpost owl and waving
    headX = -0.26 + Math.sin(t * 2.0) * 0.04;
    headZ = Math.sin(t * 1.7) * 0.07;
    armRZ = 1.38 + Math.sin(t * 6.5) * 0.3;
    armLZ = -0.12;
  } else {
    // Gentle cozy idle / occasional wave by bakery
    hopY = Math.abs(Math.sin(t * 2.1 + (slot.id.length % 3))) * 0.008;
    tiltZ = Math.sin(t * 1.5 + slot.id.length) * 0.032;
    const waveWindow = (t + slot.id.length * 1.7) % 7.5;
    if (waveWindow < 1.9) {
      armRZ = 1.32 + Math.sin(t * 8.0) * 0.32;
    } else {
      armRZ = Math.sin(t * 1.8) * 0.08;
    }
    armLZ = -Math.sin(t * 1.8) * 0.08;
    headZ = -tiltZ * 0.5;
  }

  const damp = Math.min(1, dt * 10);
  slot.bodyTilt.position.y += (hopY - slot.bodyTilt.position.y) * damp;
  slot.bodyTilt.rotation.z += (tiltZ - slot.bodyTilt.rotation.z) * damp;
  slot.bodyTilt.rotation.y += (spinY - slot.bodyTilt.rotation.y) * damp;
  if (rig.armL) {
    rig.armL.rotation.z += (armLZ - rig.armL.rotation.z) * damp;
    rig.armL.rotation.x += (armLX - rig.armL.rotation.x) * damp;
  }
  if (rig.armR) {
    rig.armR.rotation.z += (armRZ - rig.armR.rotation.z) * damp;
    rig.armR.rotation.x += (armRX - rig.armR.rotation.x) * damp;
  }
  if (rig.head) {
    rig.head.rotation.x += (headX - rig.head.rotation.x) * damp;
    rig.head.rotation.z += (headZ - rig.head.rotation.z) * damp;
  }
}

export function updateGingerbread(ctx, t, dt, fadeDt = dt) {
  const state = ctx.gingerbreadSystem;
  if (!state) return;

  const motionMul = ctx._motionMul == null ? 1 : ctx._motionMul;
  const safeDt = Math.max(0, Math.min(dt, 0.12));
  const rideDt = Math.max(0, Math.min(fadeDt || dt, 0.5));

  // 1. Bakery window night glow + tap bounce + gentle chimney sweet smoke
  const dl = ctx._daylight || 0;
  const nightAmt = Math.max(0, 1 - dl * 0.92);
  const bAge = t - state.bakeryTapT;
  const bPulse = bAge >= 0 && bAge < 0.72 ? Math.sin((bAge / 0.72) * Math.PI) : 0;

  if (bPulse > 0) {
    const sy = 1 + bPulse * 0.065;
    const sxz = 1 / Math.sqrt(sy);
    state.bakeryModelSlot.scale.set(sxz, sy, sxz);
  } else if (state.bakeryModelSlot.scale.y !== 1) {
    state.bakeryModelSlot.scale.set(1, 1, 1);
  }

  const winIntensity = (0.28 + 1.25 * nightAmt) + bPulse * 0.95;
  for (let i = 0; i < state.bakeryWindowMats.length; i++) {
    state.bakeryWindowMats[i].emissiveIntensity = winIntensity;
  }

  if (state.smokePool.length > 0) {
    const wind = ctx.wind || { x: 0.2, z: -0.07, strength: 0.2 };
    const origin = state.scratch.chimneyWorld;
    origin.copy(state.bakeryChimneyLocal);
    state.bakeryPivot.localToWorld(origin);
    for (let i = 0; i < state.smokePool.length; i++) {
      const p = state.smokePool[i];
      const life = (t * 0.22 * motionMul + p.phase) % 1;
      const drift = life * life * 0.85;
      p.sprite.position.set(
        origin.x + Math.sin(life * 5.0 + p.phase * 7.0) * 0.04 * life + wind.x * drift,
        origin.y + life * 0.78,
        origin.z + Math.cos(life * 4.2 + p.phase * 6.0) * 0.04 * life + wind.z * drift,
      );
      const sc = 0.09 + life * 0.22;
      p.sprite.scale.set(sc, sc * 0.92, 1);
      p.sprite.material.opacity = Math.sin(Math.min(1, life * 1.15) * Math.PI) * 0.16;
    }
  }

  // Locate train caboose world position once per frame for boarding / arrival checks
  let hasCaboose = false;
  if (ctx.trainCabooseAnchor) {
    ctx.trainCabooseAnchor.getWorldPosition(state.scratch.cabooseWorld);
    hasCaboose = true;
  }
  const cabPos = state.scratch.cabooseWorld;

  // 2. Annual Gingerbread delivery & arrival state machine
  const annual = state.annual;
  if (annual.state === 'riding') {
    annual.rideElapsed += rideDt;
    const distToDrop = hasCaboose
      ? Math.hypot(cabPos.x - GINGER0_BOARD[0], cabPos.z - GINGER0_BOARD[1])
      : 0;
    const shouldArrive =
      !hasCaboose ||
      annual.rideElapsed >= ANNUAL_MAX_RIDE_S ||
      (annual.rideElapsed >= ANNUAL_MIN_RIDE_S && distToDrop < 1.38);

    if (shouldArrive) {
      detachToGround(ctx, state, annual, ANNUAL_WELCOME[0], ANNUAL_WELCOME[1]);
      annual.holder.rotation.y = 1.05;
      annual.state = 'arrived';
      ctx.gingerbreadAnnualState = 'arrived';
      const pop = state.scratch.residentWorld;
      annual.holder.getWorldPosition(pop);
      pop.y += 0.3;
      const n = ctx.quality === 'saver' ? 8 : 16;
      burst(ctx, pop, [0xffe7a8, 0xffc65c, 0xfff8e2], n, 0.7, 1.0, 0.045, -1.0);
    }
    animateCookieRig(annual, t, annual.state === 'riding' ? 'riding' : 'idle', safeDt);
  } else if (annual.state === 'arrived') {
    annual.holder.rotation.y = angleLerp(annual.holder.rotation.y, 1.05, Math.min(1, safeDt * 4));
    animateCookieRig(annual, t, 'idle', safeDt);
  }

  // 3. Permanent resident ginger-0 (bakery stroll <-> T7 train caboose ride)
  const r0 = state.residents[0];
  r0.stateElapsed += safeDt * motionMul;
  let r0Mode = 'idle';
  if (r0.state === 'home') {
    r0.holder.rotation.y = angleLerp(r0.holder.rotation.y, 0.82, Math.min(1, safeDt * 4));
    if (r0.stateElapsed >= 7.5 && annual.state !== 'riding') {
      r0.state = 'walk_to_board';
      r0.stateElapsed = 0;
      r0.walkProgress = 0;
    }
  } else if (r0.state === 'walk_to_board') {
    r0Mode = 'walk';
    r0.walkProgress = Math.min(1, r0.walkProgress + safeDt * 0.55 * motionMul);
    const x = THREE.MathUtils.lerp(GINGER0_HOME[0], GINGER0_BOARD[0], r0.walkProgress);
    const z = THREE.MathUtils.lerp(GINGER0_HOME[1], GINGER0_BOARD[1], r0.walkProgress);
    r0.holder.position.set(x, groundYAt(x, z), z);
    r0.holder.rotation.y = angleLerp(
      r0.holder.rotation.y,
      Math.atan2(GINGER0_BOARD[0] - GINGER0_HOME[0], GINGER0_BOARD[1] - GINGER0_HOME[1]),
      Math.min(1, safeDt * 8),
    );
    if (r0.walkProgress >= 1) {
      r0.state = 'wait_train';
      r0.stateElapsed = 0;
    }
  } else if (r0.state === 'wait_train') {
    if (annual.state === 'riding') {
      r0.state = 'walk_home';
      r0.walkProgress = 0;
      r0.stateElapsed = 0;
    } else if (hasCaboose) {
      const dist = Math.hypot(cabPos.x - GINGER0_BOARD[0], cabPos.z - GINGER0_BOARD[1]);
      r0.holder.rotation.y = angleLerp(
        r0.holder.rotation.y,
        Math.atan2(cabPos.x - GINGER0_BOARD[0], cabPos.z - GINGER0_BOARD[1]),
        Math.min(1, safeDt * 6),
      );
      if (dist < 1.15 && mountOnCaboose(ctx, r0)) {
        r0.state = 'riding';
        r0.stateElapsed = 0;
      }
    }
  } else if (r0.state === 'riding') {
    r0Mode = 'riding';
    r0.rideElapsed += safeDt;
    const dist = hasCaboose
      ? Math.hypot(cabPos.x - GINGER0_BOARD[0], cabPos.z - GINGER0_BOARD[1])
      : 0;
    if (annual.state === 'riding' || (r0.rideElapsed >= 14.0 && dist < 1.25)) {
      detachToGround(ctx, state, r0, GINGER0_BOARD[0], GINGER0_BOARD[1]);
      r0.state = 'walk_home';
      r0.walkProgress = 0;
      r0.stateElapsed = 0;
    }
  } else if (r0.state === 'walk_home') {
    r0Mode = 'walk';
    r0.walkProgress = Math.min(1, r0.walkProgress + safeDt * 0.55 * motionMul);
    const x = THREE.MathUtils.lerp(GINGER0_BOARD[0], GINGER0_HOME[0], r0.walkProgress);
    const z = THREE.MathUtils.lerp(GINGER0_BOARD[1], GINGER0_HOME[1], r0.walkProgress);
    r0.holder.position.set(x, groundYAt(x, z), z);
    r0.holder.rotation.y = angleLerp(
      r0.holder.rotation.y,
      Math.atan2(GINGER0_HOME[0] - GINGER0_BOARD[0], GINGER0_HOME[1] - GINGER0_BOARD[1]),
      Math.min(1, safeDt * 8),
    );
    if (r0.walkProgress >= 1) {
      r0.state = 'home';
      r0.stateElapsed = 0;
    }
  }
  animateCookieRig(r0, t, r0Mode, safeDt);

  // 4. Permanent resident ginger-1 (bakery stroll <-> campfire warming <-> signpost owl gaze)
  const r1 = state.residents[1];
  r1.stateElapsed += safeDt * motionMul;
  let r1Mode = 'idle';
  if (r1.state === 'home') {
    r1.holder.rotation.y = angleLerp(r1.holder.rotation.y, 1.25, Math.min(1, safeDt * 4));
    if (r1.stateElapsed >= 9.5) {
      r1.state = 'walk_to_fire';
      r1.walkProgress = 0;
      r1.stateElapsed = 0;
    }
  } else if (r1.state === 'walk_to_fire') {
    r1Mode = 'walk';
    r1.walkProgress = Math.min(1, r1.walkProgress + safeDt * 0.095 * motionMul);
    const pt = samplePolyline(GINGER1_PATH, r1.walkProgress);
    r1.holder.position.set(pt.x, groundYAt(pt.x, pt.z), pt.z);
    r1.holder.rotation.y = angleLerp(r1.holder.rotation.y, pt.yaw, Math.min(1, safeDt * 7));
    if (r1.walkProgress >= 1) {
      r1.state = 'warming';
      r1.stateElapsed = 0;
      r1.owlGlanceTriggered = false;
    }
  } else if (r1.state === 'warming') {
    const fire = LAYOUT.campfire || [4.05, -2.55];
    const sign = LAYOUT.sign || [2.2, -1.4];
    const isOwlGaze = r1.stateElapsed >= 5.0 && r1.stateElapsed <= 8.6;
    if (isOwlGaze) {
      r1Mode = 'owl_gaze';
      const targetYaw = Math.atan2(
        sign[0] - r1.holder.position.x,
        sign[1] - r1.holder.position.z,
      );
      r1.holder.rotation.y = angleLerp(r1.holder.rotation.y, targetYaw, Math.min(1, safeDt * 5));
      if (!r1.owlGlanceTriggered) {
        r1.owlGlanceTriggered = true;
        r1.holder.getWorldPosition(state.scratch.residentWorld);
        triggerOwlResidentGlance(ctx, state.scratch.residentWorld, 3.6);
      }
    } else {
      r1Mode = 'warming';
      const targetYaw = Math.atan2(
        fire[0] - r1.holder.position.x,
        fire[1] - r1.holder.position.z,
      );
      r1.holder.rotation.y = angleLerp(r1.holder.rotation.y, targetYaw, Math.min(1, safeDt * 5));
    }
    if (r1.stateElapsed >= 13.5) {
      r1.state = 'walk_home';
      r1.walkProgress = 1;
      r1.stateElapsed = 0;
    }
  } else if (r1.state === 'walk_home') {
    r1Mode = 'walk';
    r1.walkProgress = Math.max(0, r1.walkProgress - safeDt * 0.095 * motionMul);
    const pt = samplePolyline(GINGER1_PATH, r1.walkProgress);
    r1.holder.position.set(pt.x, groundYAt(pt.x, pt.z), pt.z);
    r1.holder.rotation.y = angleLerp(r1.holder.rotation.y, pt.yaw + Math.PI, Math.min(1, safeDt * 7));
    if (r1.walkProgress <= 0) {
      r1.state = 'home';
      r1.stateElapsed = 0;
    }
  }
  animateCookieRig(r1, t, r1Mode, safeDt);

  ctx.gingerbreadRidingTrain = Boolean(r0.mountedOnTrain || annual.mountedOnTrain);
}
