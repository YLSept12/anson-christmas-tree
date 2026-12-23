// A small plush bear in a knit cap, sitting by the left edge of the clearing.
// Rounded matte materials match the cabin/mailbox/snowman set; tapping him
// (or the DOM mascot) makes him wave. Keeps the animation pivots the render
// loop expects: charInner / charHead / charHat / charEyes / charArmL / charArmR.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { standard, physical, registerEnvMaterial } from './pbr.js';
import { loadGLB, disposeObjectGeometries } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';

export function buildCharacter(ctx) {
  const g = new THREE.Group();
  g.name = 'mascot';
  const inner = new THREE.Group();
  g.add(inner);

  const fur = standard({ color: 0x76543a, roughness: 0.92, metalness: 0, envMapIntensity: 0.2 });
  const furLight = standard({ color: 0xc7a079, roughness: 0.92, metalness: 0, envMapIntensity: 0.2 });
  const cream = standard({ color: 0xe4d6bf, roughness: 0.9, metalness: 0, envMapIntensity: 0.2 });
  const knit = physical({
    color: 0x8c2a30, roughness: 0.84, metalness: 0, sheen: 0.75, sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xd98274), envMapIntensity: 0.35,
  });
  const dark = standard({ color: 0x211815, roughness: 0.36, metalness: 0.1, envMapIntensity: 0.6 });
  const brass = physical({ color: 0xc6a05c, metalness: 0.88, roughness: 0.3, envMapIntensity: 1.3 });

  // body + belly patch
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 14), fur);
  torso.scale.set(1.0, 1.1, 0.9);
  torso.position.y = 0.5;
  inner.add(torso);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), furLight);
  belly.scale.set(0.9, 1.05, 0.42);
  belly.position.set(0, 0.47, 0.21);
  inner.add(belly);

  // feet
  for (const s of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), fur);
    foot.scale.set(1.0, 0.72, 1.35);
    foot.position.set(s * 0.16, 0.12, 0.05);
    inner.add(foot);
  }

  // arms: pivots at the shoulders; left arm waves
  const makeArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.30, 0.73, 0.02);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.23, 5, 10), fur);
    arm.position.y = -0.16;
    pivot.add(arm);
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10), furLight);
    paw.position.y = -0.33;
    pivot.add(paw);
    inner.add(pivot);
    return pivot;
  };
  ctx.charArmL = makeArm(-1);
  ctx.charArmR = makeArm(1);
  ctx.charArmL.rotation.z = -0.22;
  ctx.charArmR.rotation.z = 0.25;

  // head
  const head = new THREE.Group();
  head.position.y = 1.0;
  inner.add(head);
  ctx.charHead = head;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.29, 20, 16), fur);
  skull.scale.set(1.04, 0.95, 0.96);
  head.add(skull);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), fur);
    ear.position.set(s * 0.21, 0.22, 0.0);
    ear.scale.set(1, 1, 0.65);
    head.add(ear);
    const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), furLight);
    innerEar.position.set(s * 0.22, 0.22, 0.055);
    innerEar.scale.set(1, 1, 0.5);
    head.add(innerEar);
  }
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12), cream);
  muzzle.scale.set(1.08, 0.8, 0.72);
  muzzle.position.set(0, -0.075, 0.235);
  head.add(muzzle);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), dark);
  nose.scale.set(1.15, 0.85, 0.8);
  nose.position.set(0, -0.035, 0.335);
  head.add(nose);
  ctx.charEyes = [];
  for (const x of [-0.105, 0.105]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), dark);
    eye.scale.set(0.95, 1.1, 0.7);
    eye.position.set(x, 0.055, 0.255);
    head.add(eye);
    ctx.charEyes.push(eye);
  }
  // knit cap with a soft cream brim + pompom
  const hat = new THREE.Group();
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.265, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), knit);
  cap.scale.set(1.02, 0.95, 1.0);
  cap.position.y = 0.10;
  hat.add(cap);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.052, 8, 22), cream);
  brim.rotation.x = Math.PI / 2;
  brim.position.y = 0.16;
  hat.add(brim);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), cream);
  pom.position.set(0.05, 0.42, 0.02);
  hat.add(pom);
  hat.position.set(0, 0.10, 0);
  hat.rotation.z = 0.08;
  head.add(hat);
  ctx.charHat = hat;

  // knit scarf + little brass bell
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.065, 8, 22), knit);
  scarf.rotation.x = Math.PI / 2 - 0.1;
  scarf.position.set(0, 0.76, 0.015);
  inner.add(scarf);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.055), knit);
  tail.position.set(0.16, 0.58, 0.19);
  tail.rotation.z = 0.16;
  tail.rotation.x = -0.14;
  inner.add(tail);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), brass);
  bell.position.set(0.06, 0.67, 0.275);
  inner.add(bell);

  // generous invisible tap target (scaled with the group)
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, 0.62, 0.04);
  hit.name = 'mascot-hit';
  g.add(hit);
  ctx.mascotHit = hit;

  ctx.character = g;
  ctx.charInner = inner;
  ctx.charWaveUntil = 0;
  ctx.charWave = { rest: -0.22, up: -2.25 };
  ctx.charRestArm = { angle: 0.25, sway: 0.06 };
  ctx.charEyeOpenScale = 1;
  ctx.charMist = null;
  ctx.gingerbread = null;
  ctx.gbArmR = null;

  g.position.set(LAYOUT.character[0], 0, LAYOUT.character[1]);
  g.rotation.y = Math.atan2(Math.sin(0.5) * 13 - LAYOUT.character[0], Math.cos(0.5) * 13 - LAYOUT.character[1]);
  g.scale.setScalar(0.62);
  ctx.scene.add(g);

  // Asynchronously upgrade to the Blender-sculpted articulated vintage plush bear.
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.character) return;
    const bBody = gltf.scene.getObjectByName('BearBody');
    const bHead = gltf.scene.getObjectByName('BearHead');
    const bHat = gltf.scene.getObjectByName('BearHat');
    const bArmL = gltf.scene.getObjectByName('BearArmL');
    const bArmR = gltf.scene.getObjectByName('BearArmR');
    if (!bBody || !bHead || !bHat || !bArmL || !bArmR) return;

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
          o.material.envMapIntensity = o.material.metalness > 0.5 ? 1.15 : 0.24;
          o.material.needsUpdate = true;
          registerEnvMaterial(o.material);
        }
      });
      return c;
    };

    // Dispose procedural fallback body parts cleanly (keep animation pivots)
    const oldInner = [torso, belly];
    inner.children.forEach((ch) => {
      if (ch !== head && ch !== ctx.charArmL && ch !== ctx.charArmR) oldInner.push(ch);
    });
    const uniqueOld = [...new Set(oldInner)];
    uniqueOld.forEach((ch) => {
      inner.remove(ch);
      disposeObjectGeometries(ch);
    });

    const nextBody = prep(bBody);
    inner.add(nextBody);

    // Replace head mesh while preserving blinking glossy button eyes
    const oldHeadParts = head.children.filter((ch) => ch !== hat && !ctx.charEyes.includes(ch));
    oldHeadParts.forEach((ch) => {
      head.remove(ch);
      disposeObjectGeometries(ch);
    });
    head.position.y = 0.90;
    const nextHead = prep(bHead);
    head.add(nextHead);
    ctx.charEyes[0].position.set(-0.098, 0.145, 0.248);
    ctx.charEyes[1].position.set(0.098, 0.145, 0.248);

    // Replace hat mesh inside ctx.charHat pivot
    hat.children.slice().forEach((ch) => {
      hat.remove(ch);
      disposeObjectGeometries(ch);
    });
    hat.position.set(0, 0.08, 0);
    hat.rotation.z = 0.06;
    hat.add(prep(bHat));

    // Replace arm meshes inside shoulder pivots so waving animation stays natural
    const swapArm = (pivot, src, xPos) => {
      pivot.children.slice().forEach((ch) => {
        pivot.remove(ch);
        disposeObjectGeometries(ch);
      });
      pivot.position.set(xPos, 0.72, 0.02);
      pivot.add(prep(src));
    };
    swapArm(ctx.charArmL, bArmL, -0.28);
    swapArm(ctx.charArmR, bArmR, 0.28);
    ctx.bearAssetLoaded = true;
  });
}

export function characterWave(ctx) { ctx.charWaveUntil = ctx.elapsed + 1.8; }
