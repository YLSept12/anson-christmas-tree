// Small lacquered-red mailbox beside the tree: letters to the owner go in
// here. Kept compact and low-contrast so it reads as a quiet keepsake prop.
import * as THREE from 'three';
import { glowSprite } from './textures.js';
import { LAYOUT } from './layout.js';
import { physical, standard, registerEnvMaterial } from './pbr.js';
import { loadGLB, disposeObjectGeometries } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';

export function buildMailbox(ctx) {
  const mb = new THREE.Group();
  mb.name = 'mailbox';
  const red = physical({
    color: 0x8f2530, roughness: 0.48, metalness: 0.12,
    clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.95,
  });
  const redDark = standard({ color: 0x5e1821, roughness: 0.56, envMapIntensity: 0.45 });
  const brass = physical({ color: 0xc6a05c, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.3 });
  const snowMat = standard({ color: 0xd8e2ee, roughness: 0.9, envMapIntensity: 0.25 });
  const wood = standard({ color: 0x4b3423, roughness: 0.86, envMapIntensity: 0.22 });

  const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.02, 0.12), wood);
  post.position.y = 0.5;
  mb.add(post);
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.28), wood);
  brace.position.y = 0.98;
  mb.add(brace);
  const snowMound = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  snowMound.scale.set(0.5, 0.13, 0.46);
  snowMound.position.y = 0.02;
  mb.add(snowMound);

  const body = new THREE.Group();
  body.position.y = 1.03;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 0.82), red);
  box.position.y = 0.18;
  body.add(box);
  const roof = new THREE.Mesh(
    new THREE.CylinderGeometry(0.27, 0.27, 0.82, 20, 1, false, 0, Math.PI), red);
  roof.rotation.z = Math.PI / 2;
  roof.rotation.y = Math.PI / 2;
  roof.position.y = 0.36;
  body.add(roof);
  // snow cap hugging the roof
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.285, 0.285, 0.64, 16, 1, false, 0, Math.PI * 0.66), snowMat);
  cap.rotation.z = Math.PI / 2;
  cap.rotation.y = Math.PI / 2;
  cap.rotation.x = -0.12;
  cap.position.set(0, 0.39, 0.0);
  body.add(cap);
  const capBlob = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  capBlob.scale.set(0.18, 0.055, 0.25);
  capBlob.position.y = 0.62;
  body.add(capBlob);

  // front panel: recessed door face, mail slot, envelope + small brass latch
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.29, 0.025), redDark);
  door.position.set(0, 0.315, 0.418);
  body.add(door);
  const trimTop = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.018, 0.03), brass);
  trimTop.position.set(0, 0.47, 0.425);
  body.add(trimTop);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.045, 0.03), standard({ color: 0x1c100b, roughness: 0.75 }));
  slot.position.set(0, 0.385, 0.438);
  body.add(slot);
  const env = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.13),
    standard({ color: 0xdccdb2, roughness: 0.86, side: THREE.DoubleSide, envMapIntensity: 0.2 }));
  env.position.set(0.015, 0.31, 0.445);
  env.rotation.set(0.55, 0, 0.08);
  body.add(env);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), brass);
  knob.position.set(0.165, 0.245, 0.445);
  body.add(knob);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.84), brass);
  band.position.y = 0.05;
  body.add(band);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.015, 0.84), redDark);
  stripe.position.y = 0.13;
  body.add(stripe);

  // signal flag on the side
  const flagPivot = new THREE.Group();
  flagPivot.position.set(0.28, 0.28, 0.25);
  const flagArm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.03), brass);
  flagArm.position.y = 0.16;
  flagPivot.add(flagArm);
  const flagCloth = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.21),
    physical({ color: 0xc9a05a, roughness: 0.5, metalness: 0.25, envMapIntensity: 0.9 }));
  flagCloth.position.set(0, 0.30, -0.1);
  flagPivot.add(flagCloth);
  flagPivot.rotation.x = -0.12;
  body.add(flagPivot);
  ctx.mailboxFlag = flagPivot;
  ctx.mailboxFlagUntil = 0;

  const glow = glowSprite(0xffbf78, 0.9, 0.14);
  glow.position.set(0, 0.42, 0.46);
  body.add(glow);
  ctx.mailboxGlow = glow;

  mb.add(body);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.65, 1.1),
    new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.95;
  hit.name = 'mailbox-hit';
  mb.add(hit);
  ctx.mailboxHit = hit;

  mb.position.set(LAYOUT.mailbox[0], 0, LAYOUT.mailbox[1]);
  mb.rotation.y = Math.atan2(Math.sin(0.5) * 13 - LAYOUT.mailbox[0], Math.cos(0.5) * 13 - LAYOUT.mailbox[1]);
  mb.scale.setScalar(0.92);
  ctx.mailbox = mb;
  ctx.scene.add(mb);

  // Asynchronously upgrade to the sculpted cast-iron pedestal mailbox.
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.mailbox) return;
    const mbBody = gltf.scene.getObjectByName('MailboxBody');
    const mbFlag = gltf.scene.getObjectByName('MailboxFlag');
    if (!mbBody || !mbFlag) return;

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
          o.material.envMapIntensity = o.material.metalness > 0.4 ? 0.85 : 0.25;
          o.material.needsUpdate = true;
          registerEnvMaterial(o.material);
        }
      });
      return c;
    };

    const nextBody = prep(mbBody);
    const nextFlagPivot = new THREE.Group();
    nextFlagPivot.position.set(0.275, 1.30, 0.22);
    nextFlagPivot.rotation.x = -0.12;
    nextFlagPivot.add(prep(mbFlag));

    // Remove & dispose fallback geometry while keeping glow sprite & mailbox-hit
    body.remove(glow);
    [post, brace, snowMound, body].forEach((ch) => {
      mb.remove(ch);
      disposeObjectGeometries(ch);
    });
    mb.add(nextBody);
    mb.add(nextFlagPivot);
    glow.position.set(0, 1.40, 0.48);
    mb.add(glow);
    ctx.mailboxFlag = nextFlagPivot;
    ctx.mailboxAssetLoaded = true;
  });
}

export function mailboxCelebrate(ctx) {
  ctx.mailboxFlagUntil = ctx.elapsed + 2.6;
  if (ctx.mailbox) {
    const p = ctx.mailbox.position.clone();
    p.y = 1.6;
    ctx.burst(p, [0xffd98a, 0xffb08a, 0xffffff], 48, 1.3, 1.5, 0.065, -1.1);
  }
}
