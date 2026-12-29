// Ornament factory — PBR physical materials (glazed glass, polished metal,
// frosted crystal, velvet, satin, striped candy) lit by the scene's procedural
// environment. Each ornament merges its parts per material so a full tree of
// 25 ornaments costs only 2–3 draw calls each instead of a dozen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowSprite } from './scene/textures.js';
import { physical, registerEnvMaterial } from './scene/pbr.js';

export const ORNAMENT_TYPES = [
  { key: 'ball', label: '彩球' },
  { key: 'star', label: '星星' },
  { key: 'bell', label: '铃铛' },
  { key: 'snowflake', label: '雪花' },
  { key: 'gift', label: '礼物盒' },
  { key: 'candy', label: '拐杖糖' },
];

export const ORNAMENT_COLORS = [
  { key: 'red', label: '圣诞红', hex: 0xb3282f, css: '#b3282f' },
  { key: 'gold', label: '香槟金', hex: 0xd2a659, css: '#d2a659' },
  { key: 'silver', label: '银白', hex: 0xd4d9df, css: '#d4d9df' },
  { key: 'blue', label: '冰蓝', hex: 0x4a6f9e, css: '#4a6f9e' },
  { key: 'pink', label: '樱粉', hex: 0xd596a4, css: '#d596a4' },
  { key: 'green', label: '松绿', hex: 0x356b4f, css: '#356b4f' },
  { key: 'purple', label: '紫晶', hex: 0x6f5b96, css: '#6f5b96' },
  { key: 'white', label: '珍珠白', hex: 0xe9e2d2, css: '#e9e2d2' },
];

export function colorHex(key) {
  const c = ORNAMENT_COLORS.find((x) => x.key === key);
  return c ? c.hex : 0xb3282f;
}

// ------------------------------------------------------------------ materials
const matCache = new Map();
function cached(key, make) {
  if (!matCache.has(key)) {
    const m = make();
    if (key !== 'glint') registerEnvMaterial(m);
    matCache.set(key, m);
  }
  return matCache.get(key);
}
const hexToColor = (hex) => new THREE.Color(hex);
const mixHex = (hex, target, t) => new THREE.Color(hex).lerp(new THREE.Color(target), t).getHex();

function glassMat(hex) {
  return cached('glass' + hex, () => physical({
    color: hex, roughness: 0.055, metalness: 0.08,
    clearcoat: 1.0, clearcoatRoughness: 0.03, ior: 1.5,
    specularIntensity: 1.0, envMapIntensity: 1.65,
    emissive: hex, emissiveIntensity: 0.11,
  }));
}
function metalMat(hex) {
  return cached('metal' + hex, () => new THREE.MeshStandardMaterial({
    color: hex, metalness: 1.0, roughness: 0.21, envMapIntensity: 1.55,
    emissive: hex, emissiveIntensity: 0.04,
  }));
}
function velvetMat(hex) {
  return cached('velvet' + hex, () => physical({
    color: hex, roughness: 0.82, metalness: 0.0,
    sheen: 1.0, sheenRoughness: 0.55, sheenColor: new THREE.Color(mixHex(hex, 0xffffff, 0.55)),
    envMapIntensity: 0.45, emissive: hex, emissiveIntensity: 0.05,
  }));
}
function satinMat(hex) {
  return cached('satin' + hex, () => physical({
    color: hex, roughness: 0.30, metalness: 0.18,
    sheen: 0.7, sheenRoughness: 0.35, sheenColor: new THREE.Color(mixHex(hex, 0xffffff, 0.6)),
    clearcoat: 0.14, clearcoatRoughness: 0.25, envMapIntensity: 1.05,
  }));
}
const goldMat = () => metalMat(0xeab64e);
function flakeMat(hex) {
  const base = mixHex(hex, 0xffffff, 0.30);
  return cached('flake' + hex, () => physical({
    color: base, roughness: 0.28, metalness: 0.25,
    clearcoat: 0.6, clearcoatRoughness: 0.1, envMapIntensity: 1.45,
    emissive: hex, emissiveIntensity: 0.42,
  }));
}
function candyMat() {
  return cached('candy', () => physical({
    map: candyTexture(), color: 0xffffff, roughness: 0.14, metalness: 0.0,
    clearcoat: 0.9, clearcoatRoughness: 0.05, envMapIntensity: 1.35,
    emissive: 0xffffff, emissiveIntensity: 0.05,
  }));
}
function glintMat() {
  return cached('glint', () => new THREE.MeshBasicMaterial({ color: 0xfff6e4, toneMapped: false }));
}

function lacquerMat(hex) {
  return cached('lacquer' + hex, () => physical({
    color: hex, roughness: 0.22, metalness: 0.16,
    clearcoat: 0.85, clearcoatRoughness: 0.12, ior: 1.5,
    envMapIntensity: 1.3, emissive: hex, emissiveIntensity: 0.04,
  }));
}
function matboardMat() {
  return cached('matboard', () => new THREE.MeshStandardMaterial({
    color: 0xf4ead6, roughness: 0.88, metalness: 0.0,
    envMapIntensity: 0.35, emissive: 0xffe8c2, emissiveIntensity: 0.06,
  }));
}
function walnutMat() {
  return cached('walnut', () => new THREE.MeshStandardMaterial({
    color: 0x3b271a, roughness: 0.72, metalness: 0.04,
    envMapIntensity: 0.4,
  }));
}
function frameGlassMat() {
  return cached('frameGlass', () => physical({
    color: 0xf4f8ff, transparent: true, opacity: 0.035,
    roughness: 0.05, metalness: 0.06,
    clearcoat: 1.0, clearcoatRoughness: 0.03,
    envMapIntensity: 1.1, depthWrite: false,
  }));
}

let _photoPlaceholderTex = null;
function photoPlaceholderTexture() {
  if (_photoPlaceholderTex) return _photoPlaceholderTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 112, 18, 128, 128, 180);
  grad.addColorStop(0, '#fbf3e2');
  grad.addColorStop(1, '#e6d6b4');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  // delicate gold corner ticks + centered snowflake emblem
  g.strokeStyle = 'rgba(184, 134, 47, 0.42)';
  g.lineWidth = 3;
  g.strokeRect(18, 18, 220, 220);
  g.save();
  g.translate(128, 128);
  g.strokeStyle = 'rgba(184, 134, 47, 0.62)';
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.beginPath(); g.moveTo(0, -54); g.lineTo(0, 54); g.stroke();
    g.beginPath(); g.moveTo(-14, -36); g.lineTo(0, -24); g.lineTo(14, -36); g.stroke();
    g.beginPath(); g.moveTo(-10, -48); g.lineTo(0, -40); g.lineTo(10, -48); g.stroke();
    g.restore();
  }
  g.fillStyle = 'rgba(210, 166, 89, 0.75)';
  g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.fill();
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _photoPlaceholderTex = tex;
  return tex;
}

function frameRingGeometry(outerHalf, innerHalf, depth, bevel = 0.004) {
  const s = new THREE.Shape();
  s.moveTo(-outerHalf, -outerHalf);
  s.lineTo(outerHalf, -outerHalf);
  s.lineTo(outerHalf, outerHalf);
  s.lineTo(-outerHalf, outerHalf);
  s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-innerHalf, -innerHalf);
  hole.lineTo(-innerHalf, innerHalf);
  hole.lineTo(innerHalf, innerHalf);
  hole.lineTo(innerHalf, -innerHalf);
  hole.closePath();
  s.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: bevel > 0 ? 2 : 0,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

function isSafePhotoUrl(url) {
  return typeof url === 'string' && (/^\/api\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(url) || url.startsWith('data:image/'));
}

export function disposeOrnament(group) {
  if (!group) return;
  group.userData = group.userData || {};
  group.userData.disposed = true;
  if (Array.isArray(group.userData.ownedTextures)) {
    for (const tex of group.userData.ownedTextures) {
      if (tex && typeof tex.dispose === 'function') tex.dispose();
    }
    group.userData.ownedTextures.length = 0;
  }
  const ownedMats = Array.isArray(group.userData.ownedMaterials)
    ? new Set(group.userData.ownedMaterials) : new Set();
  group.traverse((obj) => {
    if (obj.isMesh && obj.geometry && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose();
    }
    if (obj.name === 'ornament-hit' && obj.material && typeof obj.material.dispose === 'function') {
      obj.material.dispose();
    } else if (obj.isSprite && obj.material && typeof obj.material.dispose === 'function') {
      obj.material.dispose();
    } else if (obj.isMesh && obj.material && ownedMats.has(obj.material) && typeof obj.material.dispose === 'function') {
      obj.material.dispose();
    }
  });
  if (Array.isArray(group.userData.ownedMaterials)) {
    group.userData.ownedMaterials.length = 0;
  }
}

export function clearOrnamentCache() {
  for (const mat of matCache.values()) {
    if (mat && typeof mat.dispose === 'function') mat.dispose();
  }
  matCache.clear();
  if (_photoPlaceholderTex) {
    _photoPlaceholderTex.dispose();
    _photoPlaceholderTex = null;
  }
  if (_candyTex) {
    _candyTex.dispose();
    _candyTex = null;
  }
}

let _candyTex = null;
function candyTexture() {
  if (_candyTex) return _candyTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fbf7ee'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#b3282f';
  for (let i = -2; i < 7; i++) {
    g.save(); g.translate(i * 34, 0); g.rotate(0.62);
    g.fillRect(0, -50, 16, 240); g.restore();
  }
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 2;
  for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(i * 22, 0); g.lineTo(i * 22, 128); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  _candyTex = tex;
  return tex;
}

// ------------------------------------------------------------------ geometry
export function starGeometry(outer = 0.13, inner = 0.055, depth = 0.045) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3,
  });
  geo.center();
  return geo;
}

// Bucket helper: collects transformed, non-indexed geometries per material.
class GeoBucket {
  constructor() { this.map = new Map(); }
  add(mat, geo, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      s,
    );
    g.applyMatrix4(m);
    // keep only the attributes every primitive shares (position, normal, uv)
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  build(group) {
    for (const [mat, list] of this.map) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = true;
      group.add(mesh);
    }
    this.map.clear();
  }
}

// ------------------------------------------------------------------ factory
/**
 * Create an ornament group. Origin = hang point; the body hangs below it so
 * the parent can sway the whole group like a pendulum.
 */
export function createOrnament(type, colorKey, opts = {}) {
  const hex = colorHex(colorKey);
  const group = new THREE.Group();
  group.userData = { ownedTextures: [], ownedMaterials: [], disposed: false };
  const body = new THREE.Group();
  body.position.y = -0.17;
  group.add(body);
  const b = new GeoBucket();
  const gold = goldMat();
  const antiqueGold = metalMat(0xdcb05c);
  const starMetal = metalMat(mixHex(hex, 0xffe4a0, 0.20));
  const bellMetal = metalMat(hex);
  const flake = flakeMat(hex);
  const giftRibbon = satinMat(0xe8b654);
  const hw = type === 'ball' ? gold
    : type === 'star' ? starMetal
      : type === 'bell' ? bellMetal
        : type === 'snowflake' ? flake
          : type === 'photo' ? antiqueGold
            : giftRibbon;
  if (type === 'photo') {
    // Push slightly outward and give a subtle resting pitch so the lower edge
    // clears outward-sloping fir boughs while the photo faces radially outward.
    body.position.set(0, -0.185, 0.085);
    body.rotation.x = -0.13;
    const frameOuter = 0.140; // 0.28m wide vintage frame
    const frameInner = 0.112;
    const frameCenterY = -0.020;

    // Hanging hardware: ring at hang point, slender cord, brass bail clasp
    b.add(antiqueGold, new THREE.TorusGeometry(0.016, 0.0045, 8, 16), { pos: [0, 0.168, -0.085] });
    b.add(antiqueGold, new THREE.CylinderGeometry(0.0036, 0.0036, 0.070, 6), { pos: [0, 0.132, -0.042], rot: [0.95, 0, 0] });
    b.add(antiqueGold, new THREE.BoxGeometry(0.040, 0.018, 0.020), { pos: [0, frameCenterY + frameOuter + 0.006, 0.0] });
    // Delicate champagne-gold satin ribbon bow at the top center
    for (const s of [-1, 1]) {
      b.add(giftRibbon, new THREE.TorusGeometry(0.028, 0.0085, 8, 18), {
        pos: [s * 0.029, frameCenterY + frameOuter + 0.018, 0.015],
        rot: [0.35, s * 0.55, s * 0.48], scale: [1.05, 0.72, 1],
      });
      b.add(giftRibbon, new THREE.ConeGeometry(0.014, 0.052, 6), {
        pos: [s * 0.022, frameCenterY + frameOuter - 0.008, 0.018],
        rot: [0.1, 0, s * 0.34],
      });
    }
    b.add(giftRibbon, new THREE.SphereGeometry(0.013, 10, 8), { pos: [0, frameCenterY + frameOuter + 0.015, 0.019] });
    if (typeof opts.holidayYear === 'number') {
      b.add(glintMat(), new THREE.OctahedronGeometry(0.016, 0), {
        pos: [0, frameCenterY + frameOuter + 0.026, 0.028],
        scale: [1, 1, 0.65],
      });
    }

    // Beveled vintage outer moulding in the user's chosen finish
    b.add(lacquerMat(hex), frameRingGeometry(frameOuter, frameInner, 0.022, 0.005), { pos: [0, frameCenterY, 0] });
    // Subtle outer antique-gold trim line for crisp winter-night definition
    b.add(antiqueGold, frameRingGeometry(frameOuter + 0.003, frameOuter - 0.004, 0.006, 0.0015), { pos: [0, frameCenterY, 0.010] });
    // Inner antique-gold fillet liner
    b.add(antiqueGold, frameRingGeometry(frameInner + 0.002, 0.104, 0.012, 0.0022), { pos: [0, frameCenterY, 0.006] });
    // Warm cream recessed matboard (passpartout)
    b.add(matboardMat(), frameRingGeometry(0.105, 0.088, 0.006, 0.001), { pos: [0, frameCenterY, 0.000] });
    // Deep walnut backplate + brass easel tab so the back side never looks hollow
    b.add(walnutMat(), new THREE.BoxGeometry(0.266, 0.266, 0.012), { pos: [0, frameCenterY, -0.016] });
    b.add(antiqueGold, new THREE.BoxGeometry(0.044, 0.072, 0.005), { pos: [0, frameCenterY + 0.025, -0.024] });

    // Photo art plane (unique material per instance so textures dispose cleanly).
    // Keep diffuse reflectance restrained and rely slightly on emissiveMap so
    // strong nearby tree lights don't wash out dark shadows inside the photo.
    const placeholder = photoPlaceholderTexture();
    const photoMat = new THREE.MeshStandardMaterial({
      color: 0xbcb8b0,
      map: placeholder,
      emissive: 0xffe8c2,
      emissiveIntensity: 0.08,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.12,
    });
    group.userData.ownedMaterials.push(photoMat);
    const photoMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.180, 0.180), photoMat);
    photoMesh.position.set(0, frameCenterY, -0.0045);
    photoMesh.name = 'photo-surface';
    body.add(photoMesh);

    // Subtle protective glass sheen just in front of the photo opening
    const glassMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.180, 0.180), frameGlassMat());
    glassMesh.position.set(0, frameCenterY, 0.0055);
    body.add(glassMesh);

    if (isSafePhotoUrl(opts.photoUrl)) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (group.userData.disposed) return;
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, Math.max(1, opts.anisotropy || 4));
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        group.userData.ownedTextures.push(tex);
        photoMat.map = tex;
        photoMat.emissive.setHex(0xffffff);
        photoMat.emissiveMap = tex;
        photoMat.emissiveIntensity = 0.42;
        photoMat.needsUpdate = true;
      };
      img.onerror = () => { /* keep warm snowflake placeholder */ };
      img.src = opts.photoUrl;
    }

    b.build(body);
    body.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    return group;
  }

  // hang hardware: ring, thread, cap, cap ring (body-local y = ornament y + 0.17)
  const hy = 0.17;
  b.add(hw, new THREE.TorusGeometry(0.017, 0.0048, 8, 16), { pos: [0, -0.018 + hy, 0] });
  b.add(hw, new THREE.CylinderGeometry(0.0042, 0.0042, 0.085, 6), { pos: [0, -0.06 + hy, 0] });
  b.add(hw, new THREE.CylinderGeometry(0.026, 0.035, 0.038, 14), { pos: [0, -0.1 + hy, 0] });
  b.add(hw, new THREE.TorusGeometry(0.031, 0.0055, 6, 16), { pos: [0, -0.113 + hy, 0], rot: [Math.PI / 2, 0, 0] });
  if (typeof opts.holidayYear === 'number') {
    b.add(glintMat(), new THREE.OctahedronGeometry(0.017, 0), {
      pos: [0, -0.018 + hy, 0.020],
      scale: [1, 1, 0.65],
    });
  }

  if (type === 'ball') {
    b.add(glassMat(hex), new THREE.SphereGeometry(0.108, 22, 16), { pos: [0, -0.025, 0] });
    // raised gold band + shoulder filigree
    b.add(gold, new THREE.TorusGeometry(0.107, 0.0075, 6, 30), { pos: [0, -0.018, 0], rot: [Math.PI / 2.35, 0, 0] });
    b.add(gold, new THREE.TorusGeometry(0.104, 0.0040, 5, 28), { pos: [0, 0.008, 0], rot: [Math.PI / 2.35, 0, 0] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.add(gold, new THREE.SphereGeometry(0.017, 6, 4), {
        pos: [Math.cos(a) * 0.064, 0.075, Math.sin(a) * 0.064],
        scale: [1, 0.5, 1.65], rot: [0.62, -a, 0],
      });
    }
    b.add(gold, new THREE.TorusGeometry(0.034, 0.008, 8, 18), { pos: [0, 0.098, 0], rot: [Math.PI / 2, 0, 0] });
    // glossy painted glint on the upper-left shoulder
    b.add(glintMat(), new THREE.SphereGeometry(0.020, 10, 8), { pos: [-0.046, 0.026, 0.086], scale: [1, 1.55, 0.42] });
  } else if (type === 'star') {
    b.add(starMetal, starGeometry(0.150, 0.064, 0.048), { pos: [0, 0.005, 0] });
    b.add(glintMat(), new THREE.OctahedronGeometry(0.030, 0), { pos: [0, 0.005, 0.042], scale: [1, 1, 0.5] });
    const halo = glowSprite(mixHex(hex, 0xffd98a, 0.5), 0.44, 0.38);
    halo.position.y = -0.02;
    body.add(halo);
  } else if (type === 'bell') {
    const bellMat = bellMetal;
    const pts = [
      new THREE.Vector2(0.001, 0.102), new THREE.Vector2(0.036, 0.096), new THREE.Vector2(0.050, 0.068),
      new THREE.Vector2(0.056, 0.020), new THREE.Vector2(0.066, -0.025), new THREE.Vector2(0.094, -0.068),
      new THREE.Vector2(0.106, -0.090), new THREE.Vector2(0.094, -0.100),
    ];
    b.add(bellMat, new THREE.LatheGeometry(pts, 22), { pos: [0, -0.005, 0] });
    b.add(bellMat, new THREE.TorusGeometry(0.098, 0.0085, 6, 22), { pos: [0, -0.103, 0], rot: [Math.PI / 2, 0, 0] });
    b.add(bellMat, new THREE.SphereGeometry(0.028, 16, 12), { pos: [0, -0.112, 0] });
    // velvet ribbon bow
    const sat = satinMat(0xb3282f);
    for (const s of [-1, 1]) {
      b.add(sat, new THREE.TorusGeometry(0.038, 0.012, 8, 20), { pos: [s * 0.038, 0.090, 0.012], rot: [0.4, s * 0.7, s * 0.5], scale: [1, 0.8, 1] });
      b.add(sat, new THREE.ConeGeometry(0.022, 0.075, 6), { pos: [s * 0.030, 0.040, 0.020], rot: [0.1, 0, s * 0.35] });
    }
    b.add(sat, new THREE.SphereGeometry(0.020, 12, 8), { pos: [0, 0.088, 0.018] });
  } else if (type === 'snowflake') {
    const mat = flake;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // main arm
      b.add(mat, new THREE.CylinderGeometry(0.010, 0.019, 0.225, 5), {
        pos: [ca * 0.112, sa * 0.112, 0], rot: [0, 0, a - Math.PI / 2],
      });
      // side branches
      for (const [y, len] of [[0.078, 0.072], [0.140, 0.058], [0.188, 0.040]]) {
        for (const s of [-1, 1]) {
          const ba = a - Math.PI / 2 + s * 0.95;
          b.add(mat, new THREE.CylinderGeometry(0.0055, 0.010, len, 4), {
            pos: [ca * y + Math.cos(ba) * len * 0.42, sa * y + Math.sin(ba) * len * 0.42, 0],
            rot: [0, 0, ba - Math.PI / 2],
          });
        }
      }
      b.add(mat, new THREE.OctahedronGeometry(0.021, 0), { pos: [ca * 0.238, sa * 0.238, 0], scale: [1, 1, 0.65] });
    }
    b.add(mat, new THREE.OctahedronGeometry(0.040, 0), { scale: [1, 1, 0.55] });
    const halo = glowSprite(mixHex(hex, 0xffffff, 0.4), 0.38, 0.30);
    halo.position.y = -0.02;
    body.add(halo);
  } else if (type === 'gift') {
    const vel = velvetMat(hex);
    b.add(vel, new THREE.BoxGeometry(0.165, 0.145, 0.165), { pos: [0, 0.0, 0] });
    b.add(vel, new THREE.BoxGeometry(0.184, 0.042, 0.184), { pos: [0, 0.084, 0] });
    const rib = giftRibbon;
    b.add(rib, new THREE.BoxGeometry(0.044, 0.200, 0.187), { pos: [0, 0.006, 0] });
    b.add(rib, new THREE.BoxGeometry(0.187, 0.200, 0.044), { pos: [0, 0.006, 0] });
    for (const s of [-1, 1]) {
      b.add(rib, new THREE.TorusGeometry(0.043, 0.013, 8, 18), { pos: [s * 0.040, 0.128, 0], rot: [0.35, s * 0.55, s * 0.75], scale: [1.1, 0.78, 1] });
      b.add(rib, new THREE.ConeGeometry(0.024, 0.085, 5), { pos: [s * 0.036, 0.098, 0.040], rot: [0.45, s * 0.35, 0] });
    }
    b.add(rib, new THREE.SphereGeometry(0.024, 12, 8), { pos: [0, 0.124, 0] });
  } else { // candy cane
    const mat = candyMat();
    const pts = [];
    // straight stem up, then a rounded crook
    for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(0, -0.18 + (i / 6) * 0.24, 0));
    for (let i = 1; i <= 9; i++) {
      const a = Math.PI - (i / 9) * Math.PI;
      pts.push(new THREE.Vector3(0.068 + Math.cos(a) * 0.068, 0.060 + Math.sin(a) * 0.068, 0));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    b.add(mat, new THREE.TubeGeometry(curve, 34, 0.031, 10, false), { pos: [0, -0.012, 0], rot: [0, 0, 0.15] });
    b.add(mat, new THREE.SphereGeometry(0.032, 12, 10), { pos: [-0.054, 0.050, 0] });
    b.add(giftRibbon, new THREE.TorusGeometry(0.036, 0.010, 8, 18), { pos: [0, 0.073, 0], rot: [Math.PI / 2, 0, 0] });
  }

  b.build(body);
  body.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return group;
}
