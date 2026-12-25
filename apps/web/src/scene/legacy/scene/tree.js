// Hero fir assembly conductor:
//   fir.js        dark inner cone + 23 whorls of fine needle sprays
//   treeTrim.js   76 glass baubles + 19 gold bead garlands + 13 satin bows
//   treeLights.js 1,146 warm light points (286 large + 860 small) shader
//   this file     topper star, pick surface, gift boxes and per-frame motion
import * as THREE from 'three';
import { TREE, TREE_H, surfacePoint, foliageRadius, boughRadius, radiusAt } from './treeShape.js';
import { buildFir } from './fir.js';
import { buildTreeTrim } from './treeTrim.js';
import { createTreeLights } from './treeLights.js';
import { physical } from './pbr.js';
import { glowSprite } from './textures.js';
import { loadGLB, disposeObjectGeometries } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';
import { registerEnvMaterial } from './pbr.js';

export { TREE, surfacePoint, foliageRadius, boughRadius };

// --------------------------------------------------------------- topper star
// True double-sided 3D faceted 8-point star used as an immediate fallback
// before apps/web/public/assets/t7-sculpted.glb finishes loading.
function makeFallbackStarGeometry() {
  const pos = [];
  const N = 8;
  const outer = [];
  for (let i = 0; i < N * 2; i++) {
    const isRay = i % 2 === 0;
    const ray = i >> 1;
    let r;
    if (isRay) r = ray === 4 ? 0.43 : ray === 0 ? 0.39 : (ray % 2 === 0 ? 0.34 : 0.25);
    else r = 0.095;
    const a = Math.PI / 2 - (i / (N * 2)) * Math.PI * 2;
    outer.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }
  const pushTri = (a, b, c) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const cf = [0, 0, 0.105], cb = [0, 0, -0.105];
  for (let i = 0; i < outer.length; i++) {
    const p0 = outer[i], p1 = outer[(i + 1) % outer.length];
    pushTri(cf, p1, p0);
    pushTri(cb, p0, p1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

let _flareTex = null;
export function clearStarTexture() {
  if (_flareTex) {
    _flareTex.dispose();
    _flareTex = null;
  }
}
function starFlareTexture() {
  if (_flareTex) return _flareTex;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  const halo = g.createRadialGradient(0, 0, 0, 0, 0, S * 0.48);
  halo.addColorStop(0, 'rgba(255,244,208,0.95)');
  halo.addColorStop(0.22, 'rgba(255,220,150,0.38)');
  halo.addColorStop(0.6, 'rgba(255,190,100,0.08)');
  halo.addColorStop(1, 'rgba(255,180,80,0)');
  g.fillStyle = halo;
  g.beginPath(); g.arc(0, 0, S * 0.48, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const len = i % 2 === 0 ? S * 0.47 : S * 0.30;
    const grad = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    grad.addColorStop(0, 'rgba(255,246,214,0.74)');
    grad.addColorStop(0.35, 'rgba(255,220,150,0.25)');
    grad.addColorStop(1, 'rgba(255,200,110,0)');
    g.strokeStyle = grad;
    g.lineWidth = i % 2 === 0 ? 3.2 : 2.2;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len, Math.sin(a) * len); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _flareTex = tex;
  return tex;
}

function buildStar(ctx, group) {
  const starGroup = new THREE.Group();
  starGroup.position.y = TREE.topY + 0.30;
  starGroup.name = 'star-group';

  const visual = new THREE.Group();
  // Satin-luminous warm gold so 360-degree facets stay evenly glowing without
  // dark shadowed patches or harsh white blowout.
  const STAR_BASE = {
    body: { emissive: 0.68, env: 1.0 },
    filigree: { emissive: 0.56, env: 1.15 },
    crystal: { emissive: 0.42, env: 1.35 },
    coil: { emissive: 0.28, env: 1.25 },
  };
  const starMat = physical({
    color: 0xffe4a6, metalness: 0.42, roughness: 0.38,
    clearcoat: 0.22, clearcoatRoughness: 0.26, envMapIntensity: STAR_BASE.body.env,
    emissive: 0xffc45a, emissiveIntensity: STAR_BASE.body.emissive, flatShading: true,
  });
  starMat.name = 'TopperGold';
  const sculptedStarMat = starMat.clone();
  sculptedStarMat.vertexColors = true;
  sculptedStarMat.name = 'TopperGoldSculpted';

  const filigreeMat = physical({
    color: 0xffe2a2, metalness: 0.48, roughness: 0.32,
    clearcoat: 0.28, clearcoatRoughness: 0.20, envMapIntensity: STAR_BASE.filigree.env,
    emissive: 0xf0ae48, emissiveIntensity: STAR_BASE.filigree.emissive,
  });
  filigreeMat.name = 'TopperFiligree';

  const crystalMat = physical({
    color: 0xffd78c, metalness: 0.28, roughness: 0.14,
    clearcoat: 0.85, clearcoatRoughness: 0.08, envMapIntensity: STAR_BASE.crystal.env,
    emissive: 0xf2a944, emissiveIntensity: STAR_BASE.crystal.emissive, flatShading: true,
  });
  crystalMat.name = 'TopperCrystal';
  const sculptedCrystalMat = crystalMat.clone();
  sculptedCrystalMat.vertexColors = true;
  sculptedCrystalMat.name = 'TopperCrystalSculpted';

  const coilMat = physical({
    color: 0xdfb76c, metalness: 0.62, roughness: 0.30,
    clearcoat: 0.30, clearcoatRoughness: 0.18, envMapIntensity: STAR_BASE.coil.env,
    emissive: 0x7a4c14, emissiveIntensity: STAR_BASE.coil.emissive,
  });
  coilMat.name = 'TopperCoil';

  // Immediate procedural 3D fallback while the Blender bundle streams in.
  const fallbackVisual = new THREE.Group();
  const star = new THREE.Mesh(makeFallbackStarGeometry(), starMat);
  star.name = 'star';
  fallbackVisual.add(star);

  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), crystalMat);
  gem.scale.set(1.0, 1.08, 1.25);
  gem.name = 'star-gem';
  fallbackVisual.add(gem);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.0085, 7, 28), filigreeMat);
  fallbackVisual.add(ring);
  visual.add(fallbackVisual);

  const socket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.082, 0.19, 10),
    coilMat,
  );
  socket.position.y = -0.31;
  starGroup.add(socket);

  // Strictly centered at (0, 0, 0) so rays and halos never drift off-center
  // under oblique side/rear viewing angles.
  const flareMat = new THREE.SpriteMaterial({
    map: starFlareTexture(), color: 0xffe4ae, transparent: true, opacity: 0.16,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, toneMapped: false,
  });
  const rays = new THREE.Sprite(flareMat);
  rays.scale.setScalar(1.42);
  rays.position.set(0, 0, 0);
  rays.renderOrder = 2;
  starGroup.add(rays);

  const halo = glowSprite(0xffd786, 1.05, 0.16);
  halo.position.set(0, 0, 0);
  halo.material.depthTest = true;
  halo.renderOrder = 1;
  starGroup.add(halo);
  const haloOuter = glowSprite(0xffeec8, 2.15, 0.05);
  haloOuter.position.set(0, 0, 0);
  haloOuter.material.depthTest = true;
  haloOuter.renderOrder = 0;
  starGroup.add(haloOuter);

  const pick = new THREE.Mesh(
    new THREE.SphereGeometry(0.44, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  pick.name = 'star-pick';
  starGroup.add(pick);

  starGroup.add(visual);
  group.add(starGroup);
  ctx.starGroup = starGroup;
  ctx.starVisual = visual;
  ctx.starMesh = star;
  ctx.starMat = starMat;
  ctx.starFiligreeMat = filigreeMat;
  ctx.starCrystalMat = crystalMat;
  ctx.starCoilMat = coilMat;
  ctx.starBase = STAR_BASE;
  ctx.starPick = pick;
  ctx.starRays = rays;
  ctx.starGlow = halo;
  ctx.starGlowOuter = haloOuter;
  ctx.starLight = null;
  ctx.starAssetLoaded = false;

  // Asynchronously upgrade to the Blender-sculpted 3D Bethlehem topper.
  loadGLB(ASSET_URLS.t7Sculpted).then((gltf) => {
    if (!gltf || !gltf.scene || ctx.disposed || !ctx.starVisual) return;

    const starParts = [
      { name: 'star-body', material: 'gold' },
      { name: 'star-filigree', material: 'filigree' },
      { name: 'star-crystal', material: 'crystal' },
      { name: 'star-coil', material: 'coil' },
    ];
    const partMats = {
      gold: starMat,
      filigree: filigreeMat,
      crystal: crystalMat,
      coil: coilMat,
    };
    const nextVisual = new THREE.Group();
    let nextBody = null;
    let nextCrystal = null;
    let nextCoil = null;

    for (const part of starParts) {
      const src = gltf.scene.getObjectByName(part.name);
      if (!src || !src.isMesh || !src.geometry) continue;
      // Clone geometry so scene.dispose() never mutates the shared _glbCache scene.
      const geo = src.geometry.clone();
      const hasCol = !!geo.getAttribute('color');
      let mat = partMats[part.material] || starMat;
      if (part.material === 'gold' && hasCol) mat = sculptedStarMat;
      else if (part.material === 'crystal' && hasCol) mat = sculptedCrystalMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = part.name === 'star-body' ? 'star' : part.name;
      if (part.name === 'star-coil') {
        nextCoil = mesh;
      } else {
        nextVisual.add(mesh);
        if (part.name === 'star-body') nextBody = mesh;
        else if (part.material === 'crystal' && !nextCrystal) nextCrystal = mesh;
      }
    }
    if (!nextBody) {
      disposeObjectGeometries(nextVisual);
      if (nextCoil) disposeObjectGeometries(nextCoil);
      return;
    }

    visual.remove(fallbackVisual);
    disposeObjectGeometries(fallbackVisual);
    visual.add(nextVisual);
    ctx.starMesh = nextBody;
    ctx.starMat = nextBody.material;
    if (nextCrystal) ctx.starCrystalMat = nextCrystal.material;

    if (nextCoil) {
      starGroup.remove(socket);
      disposeObjectGeometries(socket);
      starGroup.add(nextCoil);
      ctx.starCoilMat = nextCoil.material;
    }
    ctx.starAssetLoaded = true;
  });
}

// ------------------------------------------------------------- pick surface
function buildPickProxy() {
  const HN = 34, TN = 40;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= HN; i++) {
    const h = i / HN;
    const y = TREE.baseY + h * TREE_H;
    for (let j = 0; j <= TN; j++) {
      const th = (j % TN) / TN * Math.PI * 2;
      const r = radiusAt(h, th) * 1.005;
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
    }
  }
  for (let i = 0; i < HN; i++) {
    for (let j = 0; j < TN; j++) {
      const a = i * (TN + 1) + j;
      const b = a + 1;
      const c = a + (TN + 1);
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const proxy = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
  );
  proxy.name = 'tree-proxy';
  return proxy;
}

// --------------------------------------------------------------------- gifts
function roundedBoxGeometry(w, h, d, r) {
  const rad = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const x = w / 2, y = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + rad, -y);
  s.lineTo(x - rad, -y);
  s.quadraticCurveTo(x, -y, x, -y + rad);
  s.lineTo(x, y - rad);
  s.quadraticCurveTo(x, y, x - rad, y);
  s.lineTo(-x + rad, y);
  s.quadraticCurveTo(-x, y, -x, y - rad);
  s.lineTo(-x, -y + rad);
  s.quadraticCurveTo(-x, -y, -x + rad, -y);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.01, d - 2 * rad), bevelEnabled: true,
    bevelThickness: rad, bevelSize: rad * 0.7, bevelSegments: 2, curveSegments: 3,
  });
  geo.translate(0, 0, -(d - 2 * rad) / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildGifts(ctx, group) {
  const giftsGroup = new THREE.Group();
  giftsGroup.name = 'gifts';
  const gifts = [];
  const matCache = new Map();
  const boxMat = (hex) => {
    if (!matCache.has('b' + hex)) {
      matCache.set('b' + hex, physical({
        color: hex, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.7,
        sheen: 0.25, sheenRoughness: 0.6,
      }));
    }
    return matCache.get('b' + hex);
  };
  const ribMat = (hex) => {
    if (!matCache.has('r' + hex)) {
      matCache.set('r' + hex, physical({
        color: hex, roughness: 0.38, metalness: 0.3, envMapIntensity: 1.05,
        sheen: 0.5, sheenRoughness: 0.4,
      }));
    }
    return matCache.get('r' + hex);
  };

  // three small boxes only; muted seasonal palette, placed around the front arc
  const specs = [
    { theta: 0.32, rad: 1.78, w: 0.34, h: 0.27, d: 0.33, box: 0x7e1f26, rib: 0xc9a45a },
    { theta: 1.03, rad: 2.02, w: 0.26, h: 0.23, d: 0.26, box: 0xd6c6a5, rib: 0x8a2430 },
    { theta: 1.80, rad: 1.72, w: 0.30, h: 0.25, d: 0.29, box: 0x31513c, rib: 0xc9a45a },
  ];

  let idx = 0;
  const fallbackVisuals = [];
  for (const spec of specs) {
    const { w, h, d } = spec;
    const g = new THREE.Group();
    const visual = new THREE.Group();
    g.add(visual);
    const bm = boxMat(spec.box), rm = ribMat(spec.rib);
    const body = new THREE.Mesh(roundedBoxGeometry(w, h, d, 0.045), bm);
    visual.add(body);
    const lid = new THREE.Mesh(roundedBoxGeometry(w * 1.07, h * 0.27, d * 1.07, 0.035), bm);
    lid.position.y = h * 0.5 + h * 0.08;
    visual.add(lid);
    // crossing ribbons
    const rb1 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.15, h * 1.02, d * 1.035), rm);
    visual.add(rb1);
    const rb2 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.035, h * 1.02, d * 0.15), rm);
    visual.add(rb2);
    const rl1 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.15, h * 0.29, d * 1.10), rm);
    rl1.position.y = h * 0.5 + h * 0.08;
    visual.add(rl1);
    const rl2 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.10, h * 0.29, d * 0.15), rm);
    rl2.position.y = h * 0.5 + h * 0.08;
    visual.add(rl2);
    // simple bow on the lid
    const bowY = h * 0.5 + h * 0.23;
    const loopR = Math.min(w, d) * 0.15;
    for (const s of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(loopR, loopR * 0.34, 6, 14), rm);
      loop.position.set(s * loopR * 1.05, bowY + loopR * 0.35, 0);
      loop.rotation.set(0.45, s * 0.55, s * 0.65);
      loop.scale.set(1, 0.72, 1);
      visual.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(loopR * 0.55, 10, 8), rm);
    knot.position.y = bowY + loopR * 0.22;
    visual.add(knot);
    fallbackVisuals.push({ parent: g, visual, h });

    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.18, h * 1.38, d * 1.18),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.y = h * 0.14;
    hit.name = 'gift-hit';
    hit.userData.giftIndex = idx;
    g.add(hit);

    const baseY = 0.045 + h * 0.5;
    g.position.set(Math.cos(spec.theta) * spec.rad, baseY, Math.sin(spec.theta) * spec.rad);
    g.rotation.y = -spec.theta + Math.PI / 2 + (idx - 1) * 0.25;
    g.scale.setScalar(0.01);
    giftsGroup.add(g);
    gifts.push({
      group: g, baseY, targetScale: 0.96 + idx * 0.05,
      hopT: -1, spinT: -1, baseRotY: g.rotation.y, spent: false,
    });
    idx++;
  }
  group.add(giftsGroup);
  ctx.giftGroup = giftsGroup;
  ctx.gifts = gifts;

  // Asynchronously upgrade gifts from the shared clearing-props GLB bundle.
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.giftGroup) return;
    const names = ['GiftStack', 'GiftBoxCream', 'GiftBoxGreen'];
    const scales = [0.92, 1.0, 1.0];
    let swapped = 0;
    for (let i = 0; i < names.length; i++) {
      const src = gltf.scene.getObjectByName(names[i]);
      if (!src) continue;
      const clone = src.clone(true);
      clone.position.set(0, -fallbackVisuals[i].h * 0.5, 0);
      clone.rotation.set(0, 0, 0);
      clone.scale.setScalar(scales[i]);
      clone.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = false;
        const m = o.material;
        if (m) {
          m.envMapIntensity = m.metalness > 0.2 ? 0.9 : 0.35;
          if (m.map && i === 0) {
            m.map.colorSpace = THREE.SRGBColorSpace;
            m.emissiveMap = m.map;
            m.emissive = new THREE.Color(0xffffff);
            m.emissiveIntensity = 0.06;
          }
          m.needsUpdate = true;
          registerEnvMaterial(m);
        }
      });
      const slot = fallbackVisuals[i];
      slot.parent.remove(slot.visual);
      disposeObjectGeometries(slot.visual);
      slot.parent.add(clone);
      swapped++;
    }
    if (swapped) ctx.giftsAssetLoaded = true;
  });
  return giftsGroup;
}

// ------------------------------------------------------------------- build
export function buildTree(ctx) {
  const group = new THREE.Group();
  group.name = 'tree';
  ctx.treeGroup = group;
  ctx.scene.add(group);

  group.add(buildFir(ctx));
  group.add(buildTreeTrim(ctx));
  group.add(createTreeLights(ctx));
  buildStar(ctx, group);
  buildGifts(ctx, group);

  const proxy = buildPickProxy();
  group.add(proxy);
  ctx.proxy = proxy;

  ctx.lightWaveStart = -10;
  ctx.treeLightMode = 0;
  ctx._lightPulse = 0;
  ctx.starReady = true;
  ctx.treeStats = {
    cards: ctx.needleStats.cards,
    layers: ctx.needleStats.layers,
    branches: ctx.needleStats.branches,
    lights: ctx.lightStats,
    ornaments: ctx.trimStats.ornaments,
    garlands: ctx.trimStats.garlands,
    beads: ctx.trimStats.beads,
    bows: ctx.trimStats.bows,
    gifts: ctx.gifts.length,
  };
  return group;
}

// Per-frame tree animation: topper breathing + flare rotation, gift pop-in /
// hop / twirl. Called from the scene render loop.
export function animateTree(ctx, t, dt) {
  const gate = THREE.MathUtils.clamp(ctx.entryStar == null ? 1 : ctx.entryStar, 0, 1);
  const lit = gate * gate * (3 - 2 * gate);
  const haloLit = Math.pow(lit, 1.5);
  const igniteFlare = 0.14 * Math.sin(lit * Math.PI);
  const base = ctx.starBase || {
    body: { emissive: 0.68, env: 1.0 },
    filigree: { emissive: 0.56, env: 1.15 },
    crystal: { emissive: 0.42, env: 1.35 },
    coil: { emissive: 0.28, env: 1.25 },
  };
  const unlitEnv = 0.42;

  // Star always sits at full sculpted scale atop the fir (no pop-in or balloon zoom).
  if (ctx.starGroup) {
    ctx.starGroup.visible = true;
    ctx.starGroup.scale.setScalar(1 + Math.sin(t * 1.75) * 0.032 * lit);
  }
  if (ctx.starVisual) {
    ctx.starVisual.rotation.y = Math.sin(t * 0.62) * 0.34;
  }
  if (ctx.starRays) {
    ctx.starRays.material.rotation = t * 0.08;
    ctx.starRays.material.opacity = (0.16 + Math.sin(t * 1.6) * 0.025) * haloLit;
  }
  if (ctx.starGlow) ctx.starGlow.material.opacity = (0.16 + Math.sin(t * 2.1) * 0.025) * haloLit;
  if (ctx.starGlowOuter) ctx.starGlowOuter.material.opacity = (0.05 + Math.sin(t * 1.3 + 0.6) * 0.012) * haloLit;
  if (ctx.starLight) ctx.starLight.intensity = (7.5 + Math.sin(t * 2.5) * 1.2) * lit;

  if (ctx.starMat) {
    ctx.starMat.emissiveIntensity = (base.body.emissive + Math.sin(t * 2.5) * 0.05) * lit + igniteFlare;
    ctx.starMat.envMapIntensity = THREE.MathUtils.lerp(unlitEnv, base.body.env, lit);
  }
  if (ctx.starFiligreeMat) {
    ctx.starFiligreeMat.emissiveIntensity = base.filigree.emissive * lit + igniteFlare * 0.85;
    ctx.starFiligreeMat.envMapIntensity = THREE.MathUtils.lerp(unlitEnv, base.filigree.env, lit);
  }
  if (ctx.starCrystalMat) {
    ctx.starCrystalMat.emissiveIntensity = base.crystal.emissive * lit + igniteFlare * 0.7;
    ctx.starCrystalMat.envMapIntensity = THREE.MathUtils.lerp(unlitEnv, base.crystal.env, lit);
  }
  if (ctx.starCoilMat) {
    ctx.starCoilMat.emissiveIntensity = base.coil.emissive * lit + igniteFlare * 0.35;
    ctx.starCoilMat.envMapIntensity = THREE.MathUtils.lerp(unlitEnv, base.coil.env, lit);
  }

  if (ctx.gifts) {
    for (const g of ctx.gifts) {
      // pop-in spring when the scene boots
      if (g.group.scale.x < g.targetScale) {
        const cur = Math.min(g.targetScale, g.group.scale.x + (g.targetScale - g.group.scale.x) * Math.min(1, dt * 5.5) + dt * 0.15);
        g.group.scale.setScalar(cur);
      }
      let yOff = 0, sq = 1, rotExtra = 0;
      if (g.hopT >= 0) {
        const age = (t - g.hopT) / 0.72;
        if (age >= 1) { g.hopT = -1; if (!g.spent) { g.spent = true; } }
        else {
          const a = Math.max(0, age);
          yOff = Math.sin(a * Math.PI) * 0.34 + Math.sin(a * Math.PI * 2) * 0.04;
          sq = 1 + Math.sin(a * Math.PI) * 0.10;
          rotExtra = Math.sin(a * Math.PI) * 0.5;
        }
      }
      if (g.spinT >= 0) {
        const age = (t - g.spinT) / 1.05;
        if (age >= 1) { g.spinT = -1; }
        else {
          const a = Math.max(0, age);
          const ease = 1 - Math.pow(1 - a, 3);
          rotExtra += ease * Math.PI * 2;
          yOff += Math.sin(a * Math.PI) * 0.18;
        }
      }
      g.group.position.y = g.baseY + yOff;
      g.group.rotation.y = g.baseRotY + rotExtra;
      g.group.scale.set(g.targetScale / Math.sqrt(sq), g.targetScale * sq, g.targetScale / Math.sqrt(sq));
    }
  }
}
