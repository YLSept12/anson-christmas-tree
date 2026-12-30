// Compact vintage portable cassette recorder nestled on a snow-dusted wooden
// crate beside the mailbox. Strictly procedural (zero external GLB, zero extra
// PointLight) and hidden by default when no voice capsule is enabled.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { physical, standard } from './pbr.js';
import { glowSprite, glowTexture } from './textures.js';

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

function buildTapeReel(brassMat, darkMat) {
  const reel = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 14), darkMat);
  hub.rotation.x = Math.PI / 2;
  reel.add(hub);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0038, 6, 14), brassMat);
  ring.position.z = 0.006;
  reel.add(ring);

  const spokeGeo = new THREE.BoxGeometry(0.036, 0.005, 0.005);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, brassMat);
    spoke.rotation.z = (i * Math.PI) / 3;
    spoke.position.z = 0.007;
    reel.add(spoke);
  }
  return reel;
}

export function buildVoiceCapsule(ctx) {
  const root = new THREE.Group();
  root.name = 'voice-capsule';
  root.visible = false;

  const walnut = standard({ color: 0x4e321f, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.3 });
  const walnutDark = standard({ color: 0x352013, roughness: 0.84, envMapIntensity: 0.22 });
  const charcoal = physical({
    color: 0x262b35,
    roughness: 0.56,
    metalness: 0.18,
    clearcoat: 0.14,
    envMapIntensity: 0.6,
  });
  const faceplateDark = standard({ color: 0x181c23, roughness: 0.7, metalness: 0.12 });
  const brass = physical({
    color: 0xc9a35c,
    roughness: 0.32,
    metalness: 0.88,
    envMapIntensity: 1.25,
  });
  const tapeShell = standard({ color: 0xdcc8a2, roughness: 0.76, envMapIntensity: 0.25 });
  const snowMat = standard({ color: 0xd8e2ee, roughness: 0.9, envMapIntensity: 0.24 });
  const glassMat = physical({
    color: 0x232d3d,
    roughness: 0.18,
    metalness: 0.08,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x4a2f16,
    emissive: 0xffb354,
    emissiveIntensity: 0.15,
    roughness: 0.32,
    metalness: 0.1,
  });

  // 1. Small weathered wooden crate base nestled in the snow
  const crate = new THREE.Group();
  const crateCore = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.26), walnutDark);
  crateCore.position.y = 0.16;
  crate.add(crateCore);

  const slatGeo = new THREE.BoxGeometry(0.38, 0.072, 0.278);
  for (const sy of [0.055, 0.16, 0.265]) {
    const slat = new THREE.Mesh(slatGeo, walnut);
    slat.position.y = sy;
    crate.add(slat);
  }
  const postGeo = new THREE.BoxGeometry(0.036, 0.34, 0.036);
  for (const px of [-0.175, 0.175]) {
    for (const pz of [-0.125, 0.125]) {
      const post = new THREE.Mesh(postGeo, walnutDark);
      post.position.set(px, 0.17, pz);
      crate.add(post);
    }
  }
  const topPlank = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.026, 0.295), walnut);
  topPlank.position.y = 0.335;
  crate.add(topPlank);

  // Soft snow collar around crate foot + subtle snow drift on one corner
  const baseSnow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  baseSnow.scale.set(0.28, 0.055, 0.23);
  baseSnow.position.set(0, 0.022, 0);
  crate.add(baseSnow);

  const cornerSnow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  cornerSnow.scale.set(0.085, 0.022, 0.065);
  cornerSnow.position.set(-0.12, 0.352, -0.07);
  crate.add(cornerSnow);

  root.add(crate);

  // 2. Retro portable cassette tape deck resting atop the crate
  const deck = new THREE.Group();
  deck.position.set(0, 0.348, 0.008);
  deck.rotation.x = -0.1;

  // Main charcoal chassis + walnut side cheeks
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.305, 0.19, 0.145), charcoal);
  body.position.y = 0.095;
  deck.add(body);

  const cheekGeo = new THREE.BoxGeometry(0.022, 0.196, 0.154);
  for (const cx of [-0.156, 0.156]) {
    const cheek = new THREE.Mesh(cheekGeo, walnut);
    cheek.position.set(cx, 0.096, 0);
    deck.add(cheek);
  }

  // Brushed brass top fascia trim
  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(0.312, 0.016, 0.15), brass);
  topTrim.position.y = 0.194;
  deck.add(topTrim);

  // Tactile top transport keys (play/stop/rew/ff)
  const keyGeo = new THREE.BoxGeometry(0.024, 0.018, 0.028);
  for (let i = 0; i < 4; i++) {
    const key = new THREE.Mesh(keyGeo, i === 1 ? brass : charcoal);
    key.position.set(-0.085 + i * 0.032, 0.208, -0.015);
    deck.add(key);
  }

  // Brushed brass carry handle folded slightly back
  const handle = new THREE.Group();
  handle.position.set(0, 0.2, -0.022);
  handle.rotation.x = -0.26;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.27, 10), brass);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 0.068;
  handle.add(bar);
  const armGeo = new THREE.BoxGeometry(0.012, 0.072, 0.014);
  for (const hx of [-0.132, 0.132]) {
    const arm = new THREE.Mesh(armGeo, brass);
    arm.position.set(hx, 0.034, 0);
    handle.add(arm);
  }
  const handleSnow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  handleSnow.scale.set(0.095, 0.014, 0.018);
  handleSnow.position.set(-0.02, 0.078, 0);
  handle.add(handleSnow);
  deck.add(handle);

  // Left speaker grille
  const grilleBack = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.125, 0.008), faceplateDark);
  grilleBack.position.set(-0.092, 0.095, 0.073);
  deck.add(grilleBack);
  const ribGeo = new THREE.BoxGeometry(0.082, 0.0045, 0.006);
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(ribGeo, brass);
    rib.position.set(-0.092, 0.048 + i * 0.0185, 0.076);
    deck.add(rib);
  }

  // Cassette bay frame + cassette label + dual rotating reels + glass cover
  const bayFrame = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.104, 0.014), brass);
  bayFrame.position.set(0.048, 0.102, 0.072);
  deck.add(bayFrame);

  const bayRecess = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.092, 0.012), faceplateDark);
  bayRecess.position.set(0.048, 0.102, 0.075);
  deck.add(bayRecess);

  const cassetteLabel = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.068, 0.004), tapeShell);
  cassetteLabel.position.set(0.048, 0.102, 0.08);
  deck.add(cassetteLabel);

  const tapeWindowInner = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.036, 0.004), faceplateDark);
  tapeWindowInner.position.set(0.048, 0.104, 0.0825);
  deck.add(tapeWindowInner);

  const reelLeft = buildTapeReel(brass, charcoal);
  reelLeft.position.set(0.022, 0.104, 0.083);
  deck.add(reelLeft);

  const reelRight = buildTapeReel(brass, charcoal);
  reelRight.position.set(0.074, 0.104, 0.083);
  deck.add(reelRight);

  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(0.128, 0.09), glassMat);
  glassPane.position.set(0.048, 0.102, 0.093);
  deck.add(glassPane);

  // Two small brass knobs beneath the cassette deck
  const knobGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.016, 12);
  knobGeo.rotateX(Math.PI / 2);
  for (const kx of [0.018, 0.068]) {
    const knob = new THREE.Mesh(knobGeo, brass);
    knob.position.set(kx, 0.028, 0.078);
    deck.add(knob);
  }

  // Warm amber status LED + soft additive halo sprite (zero PointLight)
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), ledMat);
  led.position.set(0.11, 0.028, 0.078);
  deck.add(led);

  const ledHalo = glowSprite(0xffbe68, 0.24, 0.04);
  ledHalo.position.set(0.11, 0.028, 0.095);
  deck.add(ledHalo);

  // Subtle top snow dusting on the recorder
  const topSnow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  topSnow.scale.set(0.075, 0.014, 0.045);
  topSnow.position.set(0.085, 0.205, -0.02);
  deck.add(topSnow);

  root.add(deck);

  // 3. Pooled subtle warm-gold dust motes while playing (disabled on saver)
  let motes = null;
  if (ctx.quality !== 'saver') {
    const count = 8;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phases[i] = i / count;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const moteMat = new THREE.PointsMaterial({
      map: glowTexture(),
      color: 0xffd78a,
      size: 0.075,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(moteGeo, moteMat);
    points.visible = false;
    points.position.set(0.03, 0.52, 0.05);
    root.add(points);
    motes = { points, geo: moteGeo, mat: moteMat, positions, phases, count };
  }

  // 4. Dedicated compact pick hitbox separated from mailbox-hit
  const hit = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.68, 0.42),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.position.set(0, 0.34, 0);
  hit.name = 'voice-capsule-hit';
  root.add(hit);

  const [vx, vz] = LAYOUT.voiceCapsule;
  const vy = groundYAt(vx, vz);
  root.position.set(vx, vy, vz);
  // Face softly toward the default front hero view
  root.rotation.y = Math.atan2(Math.sin(0.5) * 13 - vx, Math.cos(0.5) * 13 - vz) - 0.14;

  ctx.scene.add(root);
  ctx.voiceCapsuleGroup = root;
  ctx.voiceCapsuleHit = hit;
  ctx.voiceCapsuleState = {
    visible: false,
    unlocked: false,
    playing: false,
  };
  ctx.voiceCapsuleRig = {
    root,
    deck,
    reelLeft,
    reelRight,
    ledMat,
    ledHalo,
    motes,
    moteFade: 0,
  };
}

export function setVoiceCapsuleState(ctx, next) {
  const prev = ctx.voiceCapsuleState || { visible: false, unlocked: false, playing: false };
  const visible = next.visible !== undefined ? Boolean(next.visible) : prev.visible;
  const unlocked = next.unlocked !== undefined ? Boolean(next.unlocked) : prev.unlocked;
  const playing =
    visible && unlocked
      ? next.playing !== undefined
        ? Boolean(next.playing)
        : prev.playing
      : false;

  ctx.voiceCapsuleState = { visible, unlocked, playing };
  if (ctx.voiceCapsuleGroup) {
    ctx.voiceCapsuleGroup.visible = visible;
  }
  if (!visible && ctx.voiceCapsuleRig?.motes) {
    ctx.voiceCapsuleRig.motes.points.visible = false;
    ctx.voiceCapsuleRig.moteFade = 0;
  }
}

export function updateVoiceCapsule(ctx, t, dt) {
  const rig = ctx.voiceCapsuleRig;
  const st = ctx.voiceCapsuleState;
  if (!rig || !st || !st.visible) return;

  const lampMul = ctx._lampGlowMul == null ? 1 : ctx._lampGlowMul;

  if (!st.unlocked) {
    // Dormant locked state: faint warm pilot light, motionless reels
    rig.ledMat.emissiveIntensity = 0.16 * (0.45 + 0.55 * lampMul);
    rig.ledHalo.material.opacity = 0.04 * lampMul;
    rig.ledHalo.scale.setScalar(0.18);
  } else if (st.playing) {
    // Active playing state: steady glowing amber LED + smooth reel spin
    const pulse = 1.35 + Math.sin(t * 7.4) * 0.14 + Math.sin(t * 13.1) * 0.06;
    rig.ledMat.emissiveIntensity = pulse;
    rig.ledHalo.material.opacity = (0.34 + Math.sin(t * 6.0) * 0.06) * (0.55 + 0.45 * lampMul);
    rig.ledHalo.scale.setScalar(0.28 + Math.sin(t * 5.2) * 0.025);
    const spin = dt * 2.55;
    rig.reelLeft.rotation.z -= spin;
    rig.reelRight.rotation.z -= spin;
  } else {
    // Unlocked idle state: gentle warm breathing amber indicator
    const breath = 0.5 + 0.5 * Math.sin(t * 2.3);
    rig.ledMat.emissiveIntensity = 0.65 + breath * 0.65;
    rig.ledHalo.material.opacity = (0.18 + breath * 0.16) * (0.5 + 0.5 * lampMul);
    rig.ledHalo.scale.setScalar(0.22 + breath * 0.04);
  }

  if (rig.motes) {
    const targetFade = st.playing ? 1 : 0;
    rig.moteFade += (targetFade - rig.moteFade) * Math.min(1, dt * 4.2);
    if (rig.moteFade > 0.01) {
      rig.motes.points.visible = true;
      rig.motes.mat.opacity = rig.moteFade * 0.48;
      const pos = rig.motes.positions;
      const wx = (ctx.wind?.x ?? 0) * 0.18;
      const wz = (ctx.wind?.z ?? 0) * 0.18;
      for (let i = 0; i < rig.motes.count; i++) {
        const life = (t * 0.38 + rig.motes.phases[i]) % 1;
        const angle = rig.motes.phases[i] * Math.PI * 2 + life * 2.4;
        const spread = 0.06 + life * 0.14;
        pos[i * 3] = Math.cos(angle) * spread + wx * life;
        pos[i * 3 + 1] = life * 0.42;
        pos[i * 3 + 2] = Math.sin(angle) * spread * 0.7 + wz * life;
      }
      rig.motes.geo.attributes.position.needsUpdate = true;
    } else {
      rig.motes.points.visible = false;
    }
  }
}
