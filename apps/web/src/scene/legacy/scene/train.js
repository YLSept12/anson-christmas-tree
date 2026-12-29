// Miniature vintage narrow-gauge toy steam train circling the hero fir.
// Features a collision-free closed spline track (2 draw calls total), 3 articulated
// cars with 2-axle rail tracking and rolling wheelsets, unified wind-field chimney
// steam, soft shader headlamp cone (no dynamic lights, disabled on saver), gentle
// low-ornament breeze sway, anti-spam whistle & car-bump interactions, and a
// pre-wired CaboosePassengerAnchor for future T11 gingerbread riders.
import {
  TRAIN_BASE_LAP_SECONDS,
  TRAIN_TRACK_WAYPOINTS,
  createTrainCooldownState,
  getTrainSpeedFactor,
  tryConsumeTrainCarBump,
  tryConsumeTrainWhistle,
  wrapTrackProgress,
} from '@anson-tree/shared';
import * as THREE from 'three';
import { ASSET_URLS } from '../../assets.js';
import { disposeObjectGeometries, loadGLB } from './meshLoader.js';
import { physical, registerEnvMaterial, standard } from './pbr.js';
import { glowSprite, glowTexture, poolTexture } from './textures.js';

const GAUGE_HALF = 0.12;
const WHEEL_R = 0.068;
const RAIL_TOP_OFFSET = 0.048;

// Exact terrain height function shared with ground.js & groundExtras.js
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

// Build both narrow-gauge steel rails as a single closed merged BufferGeometry (1 draw call).
function buildMergedRailsGeometry(curve, segments = 144) {
  const pos = [];
  const idx = [];
  const halfW = 0.009;
  const railH = 0.022;
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();

  for (const offset of [-GAUGE_HALF, GAUGE_HALF]) {
    const baseVert = pos.length / 3;
    for (let i = 0; i < segments; i++) {
      const u = i / segments;
      const p = curve.getPointAt(u);
      const tan = curve.getTangentAt(u);
      side.crossVectors(up, tan);
      side.y = 0;
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      else side.normalize();

      const cx = p.x + side.x * offset;
      const cz = p.z + side.z * offset;
      const topY = groundYAt(cx, cz) + RAIL_TOP_OFFSET;
      const botY = topY - railH;
      const sx = side.x * halfW;
      const sz = side.z * halfW;

      // 4 cross-section vertices: inner-bot, outer-bot, outer-top, inner-top
      pos.push(
        cx - sx, botY, cz - sz,
        cx + sx, botY, cz + sz,
        cx + sx, topY, cz + sz,
        cx - sx, topY, cz - sz,
      );
    }
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      const a = baseVert + i * 4;
      const b = baseVert + next * 4;
      // top face (3->2)
      idx.push(a + 3, a + 2, b + 2, a + 3, b + 2, b + 3);
      // outer face (2->1)
      idx.push(a + 2, a + 1, b + 1, a + 2, b + 1, b + 2);
      // inner face (0->3)
      idx.push(a + 0, a + 3, b + 3, a + 0, b + 3, b + 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Soft additive volumetric headlamp beam shader (no dynamic PointLight/SpotLight).
function createHeadlampConeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 0.24 },
      uColor: { value: new THREE.Color(0xffd286) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // Cone UV: vUv.y = 1 at apex (lamp lens), 0 at far open mouth
        float axial = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.35);
        float alpha = axial * edge * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

function buildFallbackCar(kind, mats) {
  const g = new THREE.Group();
  g.name = `train-fallback-${kind}`;
  if (kind === 'loco') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.68), mats.iron);
    base.position.set(0, 0.1, 0);
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.42, 10), mats.green);
    boiler.rotation.x = Math.PI * 0.5;
    boiler.position.set(0, 0.23, 0.1);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.028, 0.16, 8), mats.iron);
    stack.position.set(0, 0.4, 0.25);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.28, 0.24), mats.burgundy);
    cab.position.set(0, 0.27, -0.18);
    g.add(base, boiler, stack, cab);
  } else if (kind === 'tender') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.18, 0.46), mats.wood);
    box.position.set(0, 0.18, 0);
    const gift = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.14), mats.burgundy);
    gift.position.set(0, 0.28, 0.04);
    g.add(box, gift);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.25, 0.4), mats.burgundy);
    body.position.set(0, 0.24, 0.04);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.04, 0.56), mats.wood);
    deck.position.set(0, 0.11, 0);
    g.add(body, deck);
  }
  return g;
}

export function buildTrain(ctx) {
  const root = new THREE.Group();
  root.name = 'steam-train-system';
  ctx.scene.add(root);

  // 1. Closed CatmullRom narrow-gauge track around the hero fir
  const controlPts = TRAIN_TRACK_WAYPOINTS.map(
    (w) => new THREE.Vector3(w.x, groundYAt(w.x, w.z) + RAIL_TOP_OFFSET, w.z),
  );
  const curve = new THREE.CatmullRomCurve3(controlPts, true, 'centripetal', 0.5);
  const trackLength = curve.getLength();

  // Wooden sleepers (1 InstancedMesh)
  const SLEEPER_COUNT = 84;
  const sleeperGeo = new THREE.BoxGeometry(0.38, 0.024, 0.062);
  const sleeperMat = standard({ color: 0x473222, roughness: 0.9, envMapIntensity: 0.18 });
  const sleepers = new THREE.InstancedMesh(sleeperGeo, sleeperMat, SLEEPER_COUNT);
  sleepers.name = 'train-sleepers';
  sleepers.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < SLEEPER_COUNT; i++) {
    const u = i / SLEEPER_COUNT;
    const p = curve.getPointAt(u);
    const tan = curve.getTangentAt(u);
    dummy.position.set(p.x, groundYAt(p.x, p.z) + 0.02, p.z);
    dummy.rotation.set(0, Math.atan2(tan.x, tan.z), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    sleepers.setMatrixAt(i, dummy.matrix);
  }
  sleepers.instanceMatrix.needsUpdate = true;
  sleepers.frustumCulled = false;
  root.add(sleepers);

  // Dual steel rails merged into 1 single draw call
  const railGeo = buildMergedRailsGeometry(curve, 144);
  const railMat = physical({
    color: 0x4a5260,
    metalness: 0.8,
    roughness: 0.34,
    envMapIntensity: 0.95,
  });
  const rails = new THREE.Mesh(railGeo, railMat);
  rails.name = 'train-rails';
  rails.frustumCulled = false;
  root.add(rails);

  // 2. Three articulated car pivots
  const fbMats = {
    iron: standard({ color: 0x1c1f24, roughness: 0.58, metalness: 0.7 }),
    green: standard({ color: 0x17422a, roughness: 0.4, metalness: 0.14 }),
    burgundy: standard({ color: 0x6f1a20, roughness: 0.4, metalness: 0.12 }),
    wood: standard({ color: 0x54341e, roughness: 0.78 }),
  };

  const makeCarSlot = (kind, arcOffsetMeters, halfWheelbase, hitSize, hitCenter, carIndex) => {
    const group = new THREE.Group();
    group.name = `train-${kind}`;
    const bodyTilt = new THREE.Group();
    bodyTilt.name = `train-${kind}-tilt`;
    group.add(bodyTilt);

    const fallback = buildFallbackCar(kind, fbMats);
    bodyTilt.add(fallback);

    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(hitSize[0], hitSize[1], hitSize[2]),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.set(hitCenter[0], hitCenter[1], hitCenter[2]);
    hit.name = kind === 'loco' ? 'train-loco-hit' : 'train-car-hit';
    if (carIndex > 0) hit.userData.trainCarIndex = carIndex;
    group.add(hit);

    root.add(group);
    return {
      kind,
      group,
      bodyTilt,
      fallback,
      hit,
      arcOffsetU: arcOffsetMeters / trackLength,
      halfWbU: halfWheelbase / trackLength,
      wheels: [],
      bumpT: -10,
      flashUntil: -10,
    };
  };

  const loco = makeCarSlot('loco', 0, 0.21, [0.56, 0.62, 0.94], [0, 0.28, 0.02], 0);
  const tender = makeCarSlot('tender', 0.7, 0.14, [0.5, 0.5, 0.68], [0, 0.23, 0], 1);
  const caboose = makeCarSlot('caboose', 1.32, 0.16, [0.52, 0.56, 0.74], [0, 0.26, 0], 2);

  // Pre-wired anchor on the rear observation deck for T11 gingerbread rider
  const fallbackAnchor = new THREE.Object3D();
  fallbackAnchor.name = 'CaboosePassengerAnchor';
  fallbackAnchor.position.set(0, 0.125, -0.215);
  caboose.bodyTilt.add(fallbackAnchor);
  ctx.trainCabooseAnchor = fallbackAnchor;

  // 3. Soft headlamp glow sprite + translucent volumetric light cone + snow ground patch
  // (No PointLight/SpotLight! Cone & ground patch stay hidden on 'saver' tier.)
  const lampSprite = glowSprite(0xffd286, 0.42, 0.45);
  lampSprite.position.set(0, 0.336, 0.375);
  lampSprite.renderOrder = 4;
  loco.bodyTilt.add(lampSprite);

  const coneMat = createHeadlampConeMaterial();
  const coneGeo = new THREE.ConeGeometry(0.42, 2.3, 16, 1, true);
  // Orient cone so apex is at (0,0,0) and beam extends forward along +Z
  coneGeo.translate(0, -1.15, 0);
  coneGeo.rotateX(-Math.PI * 0.5);
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.name = 'train-headlamp-cone';
  coneMesh.position.set(0, 0.336, 0.355);
  coneMesh.rotation.x = 0.14;
  coneMesh.renderOrder = 3;
  coneMesh.visible = ctx.quality !== 'saver';
  loco.bodyTilt.add(coneMesh);

  const groundBeamMat = new THREE.MeshBasicMaterial({
    map: poolTexture(),
    color: 0xffc66e,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });
  const groundBeam = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 2.15), groundBeamMat);
  groundBeam.name = 'train-headlamp-ground';
  groundBeam.rotation.x = -Math.PI * 0.5;
  groundBeam.position.set(0, 0.032, 1.38);
  groundBeam.renderOrder = 2;
  groundBeam.visible = ctx.quality !== 'saver';
  loco.group.add(groundBeam);

  // 4. Pooled chimney steam puffs (zero per-frame allocations)
  const steamCount = ctx.quality === 'high' ? 10 : ctx.quality === 'balanced' ? 7 : 4;
  const steamTex = glowTexture();
  const steamPool = [];
  for (let i = 0; i < steamCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: steamTex,
      color: 0xf4eee6,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    sp.renderOrder = 5;
    root.add(sp);
    steamPool.push({
      sprite: sp,
      active: false,
      age: 0,
      life: 1.8,
      vx: 0,
      vy: 0.55,
      vz: 0,
      baseScale: 0.16,
      maxOpacity: 0.34,
    });
  }

  const state = {
    root,
    curve,
    trackLength,
    cars: [loco, tender, caboose],
    loco,
    tender,
    caboose,
    lampSprite,
    coneMesh,
    coneMat,
    groundBeam,
    groundBeamMat,
    steamPool,
    steamCursor: 0,
    steamCooldown: 0.15,
    progress: 0.885,
    wheelAngle: 0,
    paused: false,
    loaded: false,
    cooldowns: createTrainCooldownState(),
    whistleCount: 0,
    carBumpCount: 0,
    whistleFlashUntil: -10,
    whistleBoostUntil: -10,
    whistlePitchT: -10,
    lampMats: [],
    windowMats: [],
    chimneyLocal: new THREE.Vector3(0, 0.485, 0.262),
    scratch: {
      pFront: new THREE.Vector3(),
      pRear: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      chimneyWorld: new THREE.Vector3(),
      locoWorld: new THREE.Vector3(),
    },
  };

  ctx.train = state;
  ctx.trainRoot = root;
  ctx.trainLocoHit = loco.hit;
  ctx.trainCarHits = [tender.hit, caboose.hit];
  ctx.trainLoaded = false;
  ctx.trainProgress = state.progress;
  ctx.trainWhistleCount = 0;
  ctx.trainCarBumpCount = 0;
  ctx.trainConeVisible = coneMesh.visible;

  // Position train immediately on frame 0 so there is never an origin flash
  positionTrainCars(state, 0, 0);
  spawnSteamPuff(state, false);

  // 5. Async load Blender steam-train.glb and swap out procedural fallbacks cleanly
  loadGLB(ASSET_URLS.steamTrain).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.train) return;
    const gLoco = gltf.scene.getObjectByName('TrainLoco');
    const gTender = gltf.scene.getObjectByName('TrainTender');
    const gCaboose = gltf.scene.getObjectByName('TrainCaboose');
    const gWheel = gltf.scene.getObjectByName('TrainWheelPair');
    if (!gLoco || !gTender || !gCaboose) return;

    const lampMats = [];
    const windowMats = [];
    const prep = (node) => {
      const c = node.clone(true);
      c.position.set(0, 0, 0);
      c.rotation.set(0, 0, 0);
      c.scale.setScalar(1);
      c.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = false;
        if (o.material) {
          o.material = o.material.clone();
          const m = o.material;
          m.envMapIntensity = m.metalness > 0.5 ? 0.92 : 0.3;
          if (m.name === 'Mat_TrainLamp') {
            m.emissive = new THREE.Color(0xffc966);
            m.emissiveIntensity = 2.0;
            lampMats.push(m);
          } else if (m.name === 'Mat_TrainWindow') {
            m.emissive = new THREE.Color(0xffb44c);
            m.emissiveIntensity = 1.5;
            windowMats.push(m);
          }
          m.needsUpdate = true;
          registerEnvMaterial(m);
        }
      });
      return c;
    };

    const mountWheels = (car, zPositions) => {
      if (!gWheel) return;
      for (const wz of zPositions) {
        const wp = prep(gWheel);
        wp.position.set(0, WHEEL_R, wz);
        car.group.add(wp);
        car.wheels.push(wp);
      }
    };

    const mountCar = (car, srcNode, wheelZs) => {
      const mesh = prep(srcNode);
      car.bodyTilt.remove(car.fallback);
      disposeObjectGeometries(car.fallback);
      car.fallback = null;
      car.bodyTilt.add(mesh);
      mountWheels(car, wheelZs);
      return mesh;
    };

    mountCar(loco, gLoco, [0.21, 0.0, -0.21]);
    mountCar(tender, gTender, [0.14, -0.14]);
    const mountedCaboose = mountCar(caboose, gCaboose, [0.16, -0.16]);

    // Preserve exported CaboosePassengerAnchor if present
    const glbAnchor = mountedCaboose.getObjectByName('CaboosePassengerAnchor');
    if (glbAnchor) {
      caboose.bodyTilt.remove(fallbackAnchor);
      ctx.trainCabooseAnchor = glbAnchor;
    }

    state.lampMats = lampMats;
    state.windowMats = windowMats;
    state.loaded = true;
    ctx.trainLoaded = true;
  });
}

function spawnSteamPuff(state, burstMode) {
  const pool = state.steamPool;
  if (!pool.length) return;
  const puff = pool[state.steamCursor % pool.length];
  state.steamCursor = (state.steamCursor + 1) % pool.length;

  const origin = state.scratch.chimneyWorld;
  state.loco.bodyTilt.updateWorldMatrix(true, false);
  origin.copy(state.chimneyLocal);
  state.loco.bodyTilt.localToWorld(origin);

  const jitter = (state.steamCursor % 3 - 1) * 0.025;
  puff.sprite.position.set(origin.x + jitter, origin.y, origin.z - jitter);
  puff.active = true;
  puff.age = 0;
  puff.life = burstMode ? 2.15 : 1.75;
  puff.vx = (Math.sin(state.steamCursor * 2.1) * 0.06);
  puff.vy = burstMode ? 0.86 : 0.52;
  puff.vz = (Math.cos(state.steamCursor * 1.7) * 0.06);
  puff.baseScale = burstMode ? 0.28 : 0.19;
  puff.maxOpacity = burstMode ? 0.62 : 0.36;
  puff.sprite.scale.setScalar(puff.baseScale);
  puff.sprite.material.opacity = 0;
  puff.sprite.visible = true;
}

function positionTrainCars(state, t, dt) {
  const { curve, trackLength, cars, scratch } = state;
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    const uCar = wrapTrackProgress(state.progress - car.arcOffsetU);
    const uFront = wrapTrackProgress(uCar + car.halfWbU);
    const uRear = wrapTrackProgress(uCar - car.halfWbU);

    curve.getPointAt(uFront, scratch.pFront);
    curve.getPointAt(uRear, scratch.pRear);
    scratch.pFront.y = groundYAt(scratch.pFront.x, scratch.pFront.z) + RAIL_TOP_OFFSET;
    scratch.pRear.y = groundYAt(scratch.pRear.x, scratch.pRear.z) + RAIL_TOP_OFFSET;

    car.group.position.set(
      (scratch.pFront.x + scratch.pRear.x) * 0.5,
      (scratch.pFront.y + scratch.pRear.y) * 0.5,
      (scratch.pFront.z + scratch.pRear.z) * 0.5,
    );

    scratch.dir.subVectors(scratch.pFront, scratch.pRear);
    const len = scratch.dir.length();
    if (len > 1e-5) scratch.dir.divideScalar(len);
    const yaw = Math.atan2(scratch.dir.x, scratch.dir.z);
    const pitch = -Math.asin(THREE.MathUtils.clamp(scratch.dir.y, -0.45, 0.45));
    car.group.rotation.set(pitch, yaw, 0, 'YXZ');

    // Subtle mechanical suspension rock + interactive whistle/bump bounce
    const chug = Math.sin(t * 7.2 + i * 1.4) * 0.008;
    let extraPitch = 0;
    let extraRoll = chug;
    let extraY = 0;

    if (car.kind === 'loco') {
      const wAge = t - state.whistlePitchT;
      if (wAge >= 0 && wAge < 0.72) {
        const wu = wAge / 0.72;
        extraPitch = -Math.sin(wu * Math.PI) * 0.095;
        extraY = Math.sin(wu * Math.PI) * 0.024;
      }
    } else {
      const bAge = t - car.bumpT;
      if (bAge >= 0 && bAge < 0.65) {
        const bu = bAge / 0.65;
        extraRoll += Math.sin(bu * Math.PI * 3) * 0.14 * (1 - bu);
        extraY = Math.sin(bu * Math.PI) * 0.032;
      }
    }

    car.bodyTilt.position.y = extraY;
    car.bodyTilt.rotation.set(extraPitch, 0, extraRoll);

    if (dt > 0) {
      for (let w = 0; w < car.wheels.length; w++) {
        car.wheels[w].rotation.x = state.wheelAngle;
      }
    }
  }
  void trackLength;
}

function nowWallSec() {
  return typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000;
}

export function triggerTrainWhistle(ctx, variant = 'near') {
  const state = ctx.train;
  if (!state) return false;
  const now = ctx.elapsed;
  const res = tryConsumeTrainWhistle(state.cooldowns, nowWallSec());
  state.cooldowns = res.state;
  if (!res.allowed) {
    // Inside anti-spam cooldown: tiny gentle headlamp blink only, no sound or particle stacking
    state.whistleFlashUntil = Math.max(state.whistleFlashUntil, now + 0.35);
    return false;
  }

  state.whistleCount += 1;
  ctx.trainWhistleCount = state.whistleCount;
  state.whistleFlashUntil = now + 1.25;
  state.whistleBoostUntil = now + (variant === 'distant' ? 0.9 : 1.35);
  state.whistlePitchT = now;

  // Emit a crisp warm steam puff burst (smaller on saver / distant SSE feedback)
  const burstCount = ctx.quality === 'saver' ? 2 : variant === 'distant' ? 2 : 3;
  for (let i = 0; i < burstCount; i++) {
    spawnSteamPuff(state, true);
  }
  if (variant === 'distant') {
    state.caboose.flashUntil = now + 1.2;
  }
  return true;
}

export function triggerTrainCarBump(ctx, carIndex = 1) {
  const state = ctx.train;
  if (!state) return false;
  const now = ctx.elapsed;
  const res = tryConsumeTrainCarBump(state.cooldowns, nowWallSec());
  state.cooldowns = res.state;
  if (!res.allowed) return false;

  const target = carIndex === 2 ? state.caboose : state.tender;
  target.bumpT = now;
  target.flashUntil = now + 0.9;
  state.carBumpCount += 1;
  ctx.trainCarBumpCount = state.carBumpCount;
  return true;
}

export function setTrainPaused(ctx, paused) {
  if (!ctx.train) return;
  ctx.train.paused = Boolean(paused);
}

export function updateTrain(ctx, t, dt) {
  const state = ctx.train;
  if (!state) return;

  const motionMul = ctx._motionMul == null ? 1 : ctx._motionMul;
  if (!state.paused && dt > 0) {
    const speedFactor = getTrainSpeedFactor(state.progress, motionMul);
    const du = (dt / TRAIN_BASE_LAP_SECONDS) * speedFactor;
    state.progress = wrapTrackProgress(state.progress + du);
    state.wheelAngle += (du * state.trackLength) / WHEEL_R;
    ctx.trainProgress = state.progress;
  }

  positionTrainCars(state, t, dt);

  // Subtle passing breeze sway on low tree ornaments (transient visual offset only!)
  if (!state.paused && ctx.ornaments && ctx.ornaments.size > 0) {
    const locoPos = state.scratch.locoWorld;
    state.loco.group.getWorldPosition(locoPos);
    let locoTheta = Math.atan2(locoPos.z, locoPos.x);
    if (locoTheta < 0) locoTheta += Math.PI * 2;

    ctx.ornaments.forEach((g) => {
      const ud = g.userData;
      if (!ud) return;
      if (ud.trainSway == null) ud.trainSway = 0;
      const ornH = ud.ornamentHeight == null ? 1 : ud.ornamentHeight;
      if (ornH <= 0.34) {
        const ornTh = ud.ornamentTheta == null ? 0 : ud.ornamentTheta;
        let dTh = Math.abs(((ornTh - locoTheta + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (dTh < 0.38) {
          const proximity = 1 - dTh / 0.38;
          ud.trainSway = Math.min(0.065, ud.trainSway + proximity * dt * 0.24);
        }
      }
      if (ud.trainSway > 0.0005) {
        ud.trainSway *= Math.pow(0.18, dt);
      } else {
        ud.trainSway = 0;
      }
    });
  }

  // Headlamp cone & warm caboose window lighting (orthogonal to day/night & quality)
  const dl = ctx._daylight || 0;
  const nightAmt = Math.max(0, 1 - dl * 0.96);
  const whistleBoost = t < state.whistleFlashUntil ? 0.65 : 0;
  const carFlash =
    t < state.caboose.flashUntil || t < state.tender.flashUntil ? 0.55 : 0;

  const allowCone = ctx.quality !== 'saver';
  const coneOpacity = allowCone ? (0.24 + whistleBoost * 0.14) * nightAmt : 0;
  const coneVisible = allowCone && coneOpacity > 0.03;
  state.coneMesh.visible = coneVisible;
  state.groundBeam.visible = coneVisible;
  ctx.trainConeVisible = coneVisible;
  if (coneVisible) {
    state.coneMat.uniforms.uOpacity.value = coneOpacity;
    state.groundBeamMat.opacity = (0.2 + whistleBoost * 0.14) * nightAmt;
  }

  state.lampSprite.material.opacity = (0.16 + 0.42 * nightAmt) + whistleBoost * 0.28;
  state.lampSprite.scale.setScalar(0.4 + whistleBoost * 0.18);

  const lampIntensity = (0.65 + 1.45 * nightAmt) + whistleBoost * 1.1;
  for (let i = 0; i < state.lampMats.length; i++) {
    state.lampMats[i].emissiveIntensity = lampIntensity;
  }
  const winIntensity = (0.35 + 1.2 * nightAmt) + carFlash * 0.85;
  for (let i = 0; i < state.windowMats.length; i++) {
    state.windowMats[i].emissiveIntensity = winIntensity;
  }

  // Chimney steam emission + unified shared wind field advection (ctx.wind)
  const wind = ctx.wind || { x: 0.2, z: -0.07, strength: 0.22 };
  if (!state.paused) {
    const interval =
      t < state.whistleBoostUntil
        ? 0.24
        : ctx.quality === 'saver'
          ? 0.68
          : 0.44;
    state.steamCooldown -= dt;
    if (state.steamCooldown <= 0) {
      spawnSteamPuff(state, false);
      state.steamCooldown = interval;
    }
  }

  for (let i = 0; i < state.steamPool.length; i++) {
    const p = state.steamPool[i];
    if (!p.active) continue;
    p.age += dt;
    if (p.age >= p.life) {
      p.active = false;
      p.sprite.visible = false;
      continue;
    }
    const u = p.age / p.life;
    const sp = p.sprite;
    sp.position.x += (p.vx + wind.x * (0.65 + u * 0.85)) * dt;
    sp.position.y += p.vy * (1 - u * 0.45) * dt;
    sp.position.z += (p.vz + wind.z * (0.65 + u * 0.85)) * dt;
    const sc = p.baseScale + u * 0.34;
    sp.scale.set(sc, sc * 0.9, 1);
    sp.material.opacity = Math.sin(Math.min(1, u * 1.15) * Math.PI) * p.maxOpacity;
  }
}
