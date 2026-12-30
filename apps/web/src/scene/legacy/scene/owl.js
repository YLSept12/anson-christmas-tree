// Little winter owl perched on the upper-right snow edge of the carved signpost.
// Features gentle clamped gaze tracking (±48° yaw, ±18° pitch), day-night routine
// (dozing in late_night, livelier at dawn/dusk), unified wind sway, anti-spam hoot
// cooldown, and startled robin linkage on tap.
import * as THREE from 'three';
import { ASSET_URLS } from '../../assets.js';
import { burst } from './effects.js';
import { startleRobin } from './groundExtras.js';
import { LAYOUT } from './layout.js';
import { disposeObjectGeometries, loadGLB } from './meshLoader.js';
import { registerEnvMaterial, standard } from './pbr.js';

const OWL_PERCH_X = 0.46;
const OWL_PERCH_Y = 1.402;
const OWL_PERCH_Z = 0.085;
const OWL_BASE_ROT_Y = -0.22;
const OWL_BASE_SCALE = 1.16;
const OWL_COOLDOWN_S = 1.4;
const OWL_HOOT_DUR_S = 1.35;
const MAX_YAW = THREE.MathUtils.degToRad(48);
const MAX_PITCH = THREE.MathUtils.degToRad(18);

function createEyelids(parent, featherMat) {
  const geo = new THREE.SphereGeometry(0.0235, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const lids = [];
  for (const sx of [-0.038, 0.038]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 0.065, 0.082);
    const cap = new THREE.Mesh(geo, featherMat);
    cap.scale.set(1.04, 1.04, 0.84);
    pivot.add(cap);
    pivot.rotation.x = -1.12;
    pivot.visible = false;
    parent.add(pivot);
    lids.push(pivot);
  }
  return lids;
}

export function buildOwl(ctx) {
  if (!ctx.signpost) return;

  const owlGroup = new THREE.Group();
  owlGroup.name = 'owl';
  owlGroup.position.set(OWL_PERCH_X, OWL_PERCH_Y, OWL_PERCH_Z);
  owlGroup.rotation.y = OWL_BASE_ROT_Y;
  owlGroup.scale.setScalar(OWL_BASE_SCALE);

  const featherMat = standard({ color: 0x615247, roughness: 0.9, envMapIntensity: 0.22 });
  const darkMat = standard({ color: 0x3b312a, roughness: 0.88, envMapIntensity: 0.2 });
  const frostMat = standard({ color: 0xd0c9bf, roughness: 0.92, envMapIntensity: 0.24 });
  const amberMat = standard({
    color: 0xea982e,
    roughness: 0.24,
    emissive: 0xf59e2e,
    emissiveIntensity: 0.35,
    envMapIntensity: 0.65,
  });
  const pupilMat = standard({ color: 0x111012, roughness: 0.18, envMapIntensity: 0.8 });
  const beakMat = standard({ color: 0x775a31, roughness: 0.45, envMapIntensity: 0.35 });

  // Lightweight procedural fallback until clearing-props.glb mounts
  const fallback = new THREE.Group();
  fallback.name = 'owl-fallback';
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), featherMat);
  body.position.set(0, 0.155, 0);
  body.scale.set(1.04, 1.24, 0.96);
  fallback.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.088, 9, 6), frostMat);
  belly.position.set(0, 0.15, 0.06);
  belly.scale.set(0.92, 1.1, 0.6);
  fallback.add(belly);

  const fbHeadPivot = new THREE.Group();
  fbHeadPivot.position.set(0, 0.278, 0.012);
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), featherMat);
  headMesh.position.set(0, 0.062, 0);
  headMesh.scale.set(1.12, 0.94, 0.98);
  fbHeadPivot.add(headMesh);
  for (const s of [-1, 1]) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.065, 5), darkMat);
    tuft.position.set(s * 0.074, 0.14, 0);
    tuft.rotation.z = -s * 0.42;
    fbHeadPivot.add(tuft);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 6), amberMat);
    iris.position.set(s * 0.038, 0.065, 0.082);
    iris.scale.set(1, 1, 0.72);
    fbHeadPivot.add(iris);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 5), pupilMat);
    pupil.position.set(s * 0.038, 0.065, 0.095);
    pupil.scale.set(1, 1, 0.55);
    fbHeadPivot.add(pupil);
  }
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.036, 5), beakMat);
  beak.position.set(0, 0.044, 0.098);
  beak.rotation.x = Math.PI * 0.5 + 0.38;
  fbHeadPivot.add(beak);
  const fbLids = createEyelids(fbHeadPivot, featherMat);
  fallback.add(fbHeadPivot);

  const fbWingL = new THREE.Group();
  fbWingL.position.set(-0.106, 0.222, 0.002);
  const wlMesh = new THREE.Mesh(new THREE.SphereGeometry(0.062, 7, 5), darkMat);
  wlMesh.position.set(-0.012, -0.056, -0.016);
  wlMesh.scale.set(0.4, 1.44, 1.14);
  fbWingL.add(wlMesh);
  fallback.add(fbWingL);

  const fbWingR = new THREE.Group();
  fbWingR.position.set(0.106, 0.222, 0.002);
  const wrMesh = new THREE.Mesh(new THREE.SphereGeometry(0.062, 7, 5), darkMat);
  wrMesh.position.set(0.012, -0.056, -0.016);
  wrMesh.scale.set(0.4, 1.44, 1.14);
  fbWingR.add(wrMesh);
  fallback.add(fbWingR);

  owlGroup.add(fallback);

  // Isolated invisible tap sphere centered on the owl torso strictly above sign-hit
  const owlHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  owlHit.position.set(0, 0.23, 0.01);
  owlHit.name = 'owl-hit';
  owlGroup.add(owlHit);

  ctx.signpost.add(owlGroup);
  ctx.owlGroup = owlGroup;
  ctx.owlHit = owlHit;
  ctx.owlBaseY = OWL_PERCH_Y;
  ctx.owlBaseRotY = OWL_BASE_ROT_Y;
  ctx.owlHead = fbHeadPivot;
  ctx.owlWingL = fbWingL;
  ctx.owlWingR = fbWingR;
  ctx.owlEyelids = fbLids;
  ctx.owlLoaded = false;
  ctx.owlState = 'idle';
  ctx.owlLastHootAt = -10;
  ctx.owlHootUntil = -10;
  ctx.owlNodUntil = -10;
  ctx.owlCampfireLookUntil = -10;
  ctx.owlResidentLookUntil = -10;
  ctx.owlResidentLookPos = new THREE.Vector3();
  ctx.owlScratch = {
    targetWorld: new THREE.Vector3(),
    targetLocal: new THREE.Vector3(),
    rayDir: new THREE.Vector3(),
    owlWorld: new THREE.Vector3(),
    invMat: new THREE.Matrix4(),
  };

  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.owlGroup) return;
    const gBody = gltf.scene.getObjectByName('OwlBody');
    const gHead = gltf.scene.getObjectByName('OwlHead');
    const gWL = gltf.scene.getObjectByName('OwlWingL');
    const gWR = gltf.scene.getObjectByName('OwlWingR');
    if (!gBody || !gHead || !gWL || !gWR) return;

    const prep = (node) => {
      const c = node.clone(true);
      c.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = false;
        if (o.material) {
          o.material.envMapIntensity = o.material.metalness > 0.3 ? 0.5 : 0.24;
          if (o.material.name === 'Mat_OwlAmber') {
            o.material.emissive = new THREE.Color(0xf7a434);
            o.material.emissiveIntensity = 0.58;
          } else if (o.material.name === 'Mat_OwlFrost') {
            o.material.envMapIntensity = 0.34;
          }
          o.material.needsUpdate = true;
          registerEnvMaterial(o.material);
        }
      });
      return c;
    };

    owlGroup.remove(fallback);
    disposeObjectGeometries(fallback);

    const rBody = prep(gBody);
    rBody.position.set(0, 0, 0);
    owlGroup.add(rBody);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.278, 0.012);
    const rHead = prep(gHead);
    rHead.position.set(0, 0, 0);
    headPivot.add(rHead);
    const lids = createEyelids(headPivot, featherMat);
    owlGroup.add(headPivot);
    ctx.owlHead = headPivot;
    ctx.owlEyelids = lids;

    const wLPivot = new THREE.Group();
    wLPivot.position.set(-0.106, 0.222, 0.002);
    const rWL = prep(gWL);
    rWL.position.set(0, 0, 0);
    wLPivot.add(rWL);
    owlGroup.add(wLPivot);
    ctx.owlWingL = wLPivot;

    const wRPivot = new THREE.Group();
    wRPivot.position.set(0.106, 0.222, 0.002);
    const rWR = prep(gWR);
    rWR.position.set(0, 0, 0);
    wRPivot.add(rWR);
    owlGroup.add(wRPivot);
    ctx.owlWingR = wRPivot;

    ctx.owlLoaded = true;
  });
}

export function triggerOwlCampfireGlance(ctx, durationSec = 4.2) {
  if (!ctx.owlGroup) return;
  const dur = Math.max(0.8, Number.isFinite(durationSec) ? durationSec : 4.2);
  ctx.owlCampfireLookUntil = Math.max(ctx.owlCampfireLookUntil || -10, ctx.elapsed + dur);
}

export function triggerOwlResidentGlance(ctx, worldPos, durationSec = 3.2) {
  if (!ctx.owlGroup || !worldPos || !ctx.owlResidentLookPos) return;
  const dur = Math.max(0.8, Number.isFinite(durationSec) ? durationSec : 3.2);
  ctx.owlResidentLookPos.set(worldPos.x, worldPos.y + 0.22, worldPos.z);
  ctx.owlResidentLookUntil = Math.max(ctx.owlResidentLookUntil || -10, ctx.elapsed + dur);
}

export function triggerOwlTap(ctx) {
  if (!ctx.owlGroup) return false;
  const now = ctx.elapsed;
  if (now - (ctx.owlLastHootAt == null ? -10 : ctx.owlLastHootAt) < OWL_COOLDOWN_S) {
    // Anti-spam cooldown: brief friendly nod/blink without stacking hoot sound or long flap
    ctx.owlNodUntil = now + 0.38;
    return false;
  }

  ctx.owlLastHootAt = now;
  ctx.owlHootUntil = now + OWL_HOOT_DUR_S;
  ctx.owlState = 'hoot';
  triggerOwlCampfireGlance(ctx, 4.0);

  // Soft winter frost-gold dust around the signpost perch
  const origin = ctx.owlScratch ? ctx.owlScratch.owlWorld : new THREE.Vector3();
  ctx.owlGroup.getWorldPosition(origin);
  origin.y += 0.22;
  const count = ctx.quality === 'saver' ? 10 : 20;
  burst(ctx, origin, [0xffe7b8, 0xdbe8f8, 0xf2cfa0], count, 0.78, 1.15, 0.045, -1.25);

  // Startle the nearby bench robin into flying to its alternate perch
  startleRobin(ctx);
  return true;
}

export function updateOwl(ctx, t, dt) {
  const owlGroup = ctx.owlGroup;
  if (!owlGroup) return;

  const period = (ctx._dayNightState && ctx._dayNightState.period) || 'night';
  const hootAge = t - (ctx.owlLastHootAt == null ? -10 : ctx.owlLastHootAt);
  const hootActive = t < (ctx.owlHootUntil || -10) && hootAge >= 0;
  const nodActive = t < (ctx.owlNodUntil || -10);

  if (hootActive) {
    ctx.owlState = 'hoot';
  } else if (period === 'late_night') {
    ctx.owlState = 'dozing';
  } else if (period === 'dawn' || period === 'dusk') {
    ctx.owlState = 'active';
  } else {
    ctx.owlState = 'idle';
  }

  // Gentle unified wind response (lean + soft feather rustle)
  const wind = ctx.wind || { x: 0, z: 0, strength: 0.2 };
  const signRotY = ctx.signpost ? ctx.signpost.rotation.y : 0;
  const localWindX = wind.x * Math.cos(signRotY) - wind.z * Math.sin(signRotY);
  const windTilt = THREE.MathUtils.clamp(-localWindX * 0.042, -0.055, 0.055);
  const windFlutter = Math.sin(t * (2.6 + wind.strength * 2.2) + 0.9) * (0.006 + wind.strength * 0.022);

  if (hootActive) {
    const u = Math.min(1, hootAge / OWL_HOOT_DUR_S);
    const hop = Math.sin(Math.min(1, u * 1.45) * Math.PI) * 0.055 * (1 - u * 0.35);
    owlGroup.position.y = ctx.owlBaseY + hop;
    const stretch = 1 + Math.sin(u * Math.PI * 2) * 0.055 * (1 - u * 0.3);
    const inv = OWL_BASE_SCALE / Math.sqrt(stretch);
    owlGroup.scale.set(inv, OWL_BASE_SCALE * stretch, inv);
    owlGroup.rotation.z = windTilt + Math.sin(u * Math.PI * 3) * 0.045;
    const flap = Math.max(0, Math.sin(u * Math.PI * 5) * 0.48 + 0.34) * (1 - u * 0.25);
    if (ctx.owlWingL) ctx.owlWingL.rotation.z = -flap;
    if (ctx.owlWingR) ctx.owlWingR.rotation.z = flap;
  } else {
    const breath = Math.sin(t * (ctx.owlState === 'dozing' ? 1.05 : 1.75)) * 0.012;
    owlGroup.position.y = ctx.owlBaseY;
    owlGroup.scale.set(
      OWL_BASE_SCALE * (1 - breath * 0.35),
      OWL_BASE_SCALE * (1 + breath),
      OWL_BASE_SCALE * (1 - breath * 0.35),
    );
    owlGroup.rotation.z = windTilt + windFlutter * 0.4;
    const wingRest = Math.abs(windFlutter) * 0.8;
    if (ctx.owlWingL) ctx.owlWingL.rotation.z = -wingRest;
    if (ctx.owlWingR) ctx.owlWingR.rotation.z = wingRest;
  }

  // Smooth clamped gaze tracking toward active pointer or camera (±48° yaw, ±18° pitch)
  if (ctx.owlHead && ctx.owlScratch && ctx.camera) {
    const sc = ctx.owlScratch;
    owlGroup.updateWorldMatrix(true, false);
    owlGroup.getWorldPosition(sc.owlWorld);
    sc.owlWorld.y += 0.28;

    const ptr = ctx.pointerNdc;
    const glanceFire =
      LAYOUT.campfire &&
      t < (ctx.owlCampfireLookUntil || -10) &&
      ctx.owlState !== 'dozing';
    const glanceResident =
      !glanceFire &&
      t < (ctx.owlResidentLookUntil || -10) &&
      ctx.owlResidentLookPos &&
      ctx.owlState !== 'dozing';
    if (glanceFire) {
      sc.targetWorld.set(LAYOUT.campfire[0], 0.55, LAYOUT.campfire[1]);
    } else if (glanceResident) {
      sc.targetWorld.copy(ctx.owlResidentLookPos);
    } else if (ptr && ptr.active && t - ptr.lastAt < 4.5 && ctx.owlState !== 'dozing') {
      sc.rayDir.set(ptr.x, ptr.y, 0.5).unproject(ctx.camera).sub(ctx.camera.position).normalize();
      const dist = ctx.camera.position.distanceTo(sc.owlWorld);
      sc.targetWorld.copy(ctx.camera.position).addScaledVector(sc.rayDir, Math.max(1.5, dist * 0.72));
    } else {
      sc.targetWorld.copy(ctx.camera.position);
    }

    sc.invMat.copy(owlGroup.matrixWorld).invert();
    sc.targetLocal.copy(sc.targetWorld).applyMatrix4(sc.invMat);

    let desiredYaw = 0;
    let desiredPitch = 0;
    if (sc.targetLocal.z > 0.05) {
      const horiz = Math.hypot(sc.targetLocal.x, sc.targetLocal.z);
      desiredYaw = THREE.MathUtils.clamp(Math.atan2(sc.targetLocal.x, sc.targetLocal.z), -MAX_YAW, MAX_YAW);
      desiredPitch = THREE.MathUtils.clamp(
        -Math.atan2(sc.targetLocal.y - 0.34, Math.max(0.05, horiz)),
        -MAX_PITCH,
        MAX_PITCH,
      );
    }

    // Subtle routine flavor (active dawn/dusk glances, occasional preen, late_night droop)
    let desiredRoll = windFlutter * 0.65;
    if (hootActive) {
      const u = Math.min(1, hootAge / OWL_HOOT_DUR_S);
      desiredPitch = THREE.MathUtils.clamp(desiredPitch - Math.sin(u * Math.PI * 2) * 0.16, -MAX_PITCH, MAX_PITCH);
      desiredRoll += Math.sin(u * Math.PI * 3) * 0.1;
    } else if (nodActive) {
      desiredPitch = THREE.MathUtils.clamp(desiredPitch + 0.18, -MAX_PITCH, MAX_PITCH);
    } else if (ctx.owlState === 'dozing') {
      desiredYaw *= 0.25;
      desiredPitch = THREE.MathUtils.clamp(0.16 + Math.sin(t * 0.6) * 0.04, -MAX_PITCH, MAX_PITCH);
      desiredRoll += Math.sin(t * 0.45) * 0.04;
    } else {
      const glanceAmp = ctx.owlState === 'active' ? 0.22 : 0.11;
      const glanceSpeed = ctx.owlState === 'active' ? 0.85 : 0.48;
      desiredYaw = THREE.MathUtils.clamp(
        desiredYaw + Math.sin(t * glanceSpeed) * glanceAmp,
        -MAX_YAW,
        MAX_YAW,
      );
      // Periodic gentle feather-preen head dip (~every 12.5s)
      const preenWin = t % 12.5;
      if (preenWin > 11.2) {
        const pu = Math.sin(((preenWin - 11.2) / 1.3) * Math.PI);
        desiredPitch = THREE.MathUtils.clamp(desiredPitch + pu * 0.22, -MAX_PITCH, MAX_PITCH);
        desiredRoll += pu * 0.16;
      }
    }

    const rate = ctx.owlState === 'dozing' ? 1.5 : ctx.owlState === 'active' ? 4.4 : 3.0;
    const damp = Math.min(1, dt * rate);
    ctx.owlHead.rotation.y += (desiredYaw - ctx.owlHead.rotation.y) * damp;
    ctx.owlHead.rotation.x += (desiredPitch - ctx.owlHead.rotation.x) * damp;
    ctx.owlHead.rotation.z += (desiredRoll - ctx.owlHead.rotation.z) * damp;
  }

  // Eyelids: natural periodic blinks + sleepy half-closed eyelids during late_night
  if (ctx.owlEyelids && ctx.owlEyelids.length) {
    let closeAmt = 0;
    if (hootActive) {
      closeAmt = 0;
    } else if (nodActive) {
      closeAmt = 0.92;
    } else if (ctx.owlState === 'dozing') {
      closeAmt = 0.72 + Math.sin(t * 0.8) * 0.12;
    } else {
      const blinkCycle = ctx.owlState === 'active' ? 3.3 : 4.5;
      const rem = t % blinkCycle;
      if (rem > blinkCycle - 0.18) {
        closeAmt = Math.sin(((rem - (blinkCycle - 0.18)) / 0.18) * Math.PI);
      }
    }
    const show = closeAmt > 0.04;
    const lidRot = -1.12 + closeAmt * 1.18;
    for (const lid of ctx.owlEyelids) {
      lid.visible = show;
      lid.rotation.x = lidRot;
    }
  }
}
