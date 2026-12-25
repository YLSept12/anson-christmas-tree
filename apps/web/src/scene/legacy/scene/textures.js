// Shared procedural canvas textures + sprite helpers.
// Everything is generated at runtime: no image files, no external requests.
import * as THREE from 'three';

// ---------- tiny helpers ----------
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------- soft radial glow (additive sprites / halos) ----------
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,246,220,0.82)');
  grad.addColorStop(0.45, 'rgba(255,226,170,0.28)');
  grad.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

export function glowSprite(color, size, opacity = 0.85) {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  return s;
}

// ---------- round soft dot (snowflakes, sparkles) ----------
let _dotTex = null;
export function dotTexture() {
  if (_dotTex) return _dotTex;
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.8, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  _dotTex = new THREE.CanvasTexture(c);
  return _dotTex;
}

// ---------- snowflake sprite (6-arm crystal, used by the near snow layer) ----------
let _flakeTex = null;
export function flakeTexture() {
  if (_flakeTex) return _flakeTex;
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  g.translate(64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i / 6) * Math.PI * 2);
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -50); g.stroke();
    g.lineWidth = 4;
    [22, 36].forEach((y, j) => {
      const len = 16 - j * 4;
      g.beginPath();
      g.moveTo(0, -y); g.lineTo(-len, -y - len * 0.8);
      g.moveTo(0, -y); g.lineTo(len, -y - len * 0.8);
      g.stroke();
    });
    g.restore();
  }
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.beginPath(); g.arc(0, 0, 62, 0, Math.PI * 2); g.fill();
  _flakeTex = new THREE.CanvasTexture(c);
  return _flakeTex;
}

// ---------- fir bough texture (needle strokes, wraps around a lathe tier) ----------
// u runs around the tier, v from the tier apex (0) down to the rim (1).
export function boughTexture() {
  const W = 512, H = 256;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const rand = rng(20261225);
  g.fillStyle = '#22482e';
  g.fillRect(0, 0, W, H);
  // long needles fanning downward-outward
  const palette = ['#1b3d27', '#22512f', '#2a6339', '#337746', '#3f8a52', '#4d9c60'];
  for (let i = 0; i < 2600; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const len = 16 + rand() * 34;
    const ang = (rand() - 0.5) * 0.9 + (rand() < 0.5 ? 0.25 : -0.25);
    g.strokeStyle = palette[(rand() * palette.length) | 0];
    g.globalAlpha = 0.55 + rand() * 0.45;
    g.lineWidth = 1.2 + rand() * 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(ang) * len, y + Math.cos(ang) * len);
    g.stroke();
    // wrap horizontally so the texture tiles
    if (x + len > W) {
      g.beginPath();
      g.moveTo(x - W, y);
      g.lineTo(x - W + Math.sin(ang) * len, y + Math.cos(ang) * len);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ---------- painted snow texture: soft speckle so snow is not flat white ----------
let _snowTex = null;
export function snowTexture() {
  if (_snowTex) return _snowTex;
  const S = 256;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const rand = rng(777);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const x = rand() * S, y = rand() * S, r = 2 + rand() * 9;
    const v = 226 + ((rand() * 26) | 0);
    g.fillStyle = `rgba(${v - 8},${v - 2},${Math.min(255, v + 6)},0.28)`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// ---------- soft ground decals (warm light pools / blue contact shadows) ----------
let _poolTex = null, _shadowTex = null;
export function poolTexture() {
  if (_poolTex) return _poolTex;
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.62)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  _poolTex = new THREE.CanvasTexture(c);
  return _poolTex;
}
export function shadowTexture() {
  if (_shadowTex) return _shadowTex;
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.6)');
  grad.addColorStop(0.8, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  _shadowTex = new THREE.CanvasTexture(c);
  return _shadowTex;
}

// ---------- glowing cabin window: warm gradient + faint curtain + plant ----------
export function windowTexture() {
  const W = 128, H = 160, c = canvas(W, H), g = c.getContext('2d');
  const grad = g.createRadialGradient(W / 2, H * 0.58, 6, W / 2, H * 0.5, H * 0.78);
  grad.addColorStop(0, '#fff4d6');
  grad.addColorStop(0.35, '#ffd68a');
  grad.addColorStop(0.72, '#f0a04a');
  grad.addColorStop(1, '#a85a24');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // curtains left / right
  g.fillStyle = 'rgba(120,52,30,0.55)';
  g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(30, H * 0.4, 12, H); g.lineTo(0, H); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(W, 0); g.quadraticCurveTo(W - 30, H * 0.4, W - 12, H); g.lineTo(W, H); g.closePath(); g.fill();
  // a little potted tree silhouette on the sill
  g.fillStyle = 'rgba(92,44,22,0.6)';
  g.beginPath(); g.moveTo(W * 0.62, H); g.lineTo(W * 0.78, H); g.lineTo(W * 0.74, H * 0.82); g.lineTo(W * 0.66, H * 0.82); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(W * 0.7, H * 0.5); g.lineTo(W * 0.82, H * 0.84); g.lineTo(W * 0.58, H * 0.84); g.closePath(); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- high-res snow ground maps (albedo + tangent normal) ----------
let _snowGround = null;
function _tileNoise(gridN, seed) {
  // Returns a function sample(u,v) for a seamless grid of random values.
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const g = new Float32Array(gridN * gridN);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  return (u, v) => {
    const x = ((u % 1) + 1) % 1 * gridN, y = ((v % 1) + 1) % 1 * gridN;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const xa = x0 % gridN, xb = (x0 + 1) % gridN, ya = y0 % gridN, yb = (y0 + 1) % gridN;
    const a = g[ya * gridN + xa], b = g[ya * gridN + xb], c = g[yb * gridN + xa], d = g[yb * gridN + xb];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
}
export function snowGroundTextures() {
  if (_snowGround) return _snowGround;
  const S = 512;
  const n1 = _tileNoise(4, 101), n2 = _tileNoise(9, 202), n3 = _tileNoise(21, 303),
    n4 = _tileNoise(48, 404), n5 = _tileNoise(110, 505);
  const height = new Float32Array(S * S);
  const albedo = canvas(S, S), ag = albedo.getContext('2d');
  const aimg = ag.createImageData(S, S);
  const normal = canvas(S, S), ng = normal.getContext('2d');
  const nimg = ng.createImageData(S, S);
  // gentle wind ripples + soft dunes; deliberately low contrast so lighting does the work
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const dunes = n1(u, v) * 0.42 + n2(u, v) * 0.27 + n3(u, v) * 0.17 + n4(u, v) * 0.09 + n5(u, v) * 0.05;
      const ripple = Math.sin((v * 22 + n1(u, v) * 5 + u * 3) * Math.PI * 2) * 0.035;
      const h = dunes + ripple;
      height[y * S + x] = h;
      // albedo: creamy blue-white snow, slightly deeper in hollows
      const t = Math.min(1, Math.max(0, (h - 0.28) * 1.75));
      const grain = (n5(u * 3.1, v * 3.1) - 0.5) * 0.05;
      const r = 0.80 + 0.16 * t + grain;
      const g2 = 0.85 + 0.13 * t + grain;
      const b = 0.94 + 0.06 * t + grain * 0.6;
      const i = (y * S + x) * 4;
      aimg.data[i] = Math.max(0, Math.min(255, r * 255));
      aimg.data[i + 1] = Math.max(0, Math.min(255, g2 * 255));
      aimg.data[i + 2] = Math.max(0, Math.min(255, b * 255));
      aimg.data[i + 3] = 255;
    }
  }
  // normal from height (central differences with wrap)
  const strength = 3.4;
  for (let y = 0; y < S; y++) {
    const y0 = ((y - 1 + S) % S) * S, y1 = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const x0 = (x - 1 + S) % S, x1 = (x + 1) % S;
      const dx = (height[y * S + x1] - height[y * S + x0]) * strength;
      const dy = (height[y1 + x] - height[y0 + x]) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const i = (y * S + x) * 4;
      nimg.data[i] = (nx * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      nimg.data[i + 3] = 255;
    }
  }
  ag.putImageData(aimg, 0, 0);
  ng.putImageData(nimg, 0, 0);
  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const normalMap = new THREE.CanvasTexture(normal);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;
  _snowGround = { map, normalMap };
  return _snowGround;
}

// ---------- helper: height Float32Array -> tileable tangent-normal CanvasTexture ----------
function _heightToNormalTexture(height, S, strength) {
  const c = canvas(S, S), g = c.getContext('2d');
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    const y0 = ((y - 1 + S) % S) * S, y1 = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const x0 = (x - 1 + S) % S, x1 = (x + 1) % S;
      const dx = (height[y * S + x1] - height[y * S + x0]) * strength;
      const dy = (height[y1 + x] - height[y0 + x]) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      const i = (y * S + x) * 4;
      img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((nz / l) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ---------- weathered timber log bark + grain (cabin walls) ----------
let _cabinLogTex = null;
export function cabinLogTextures() {
  if (_cabinLogTex) return _cabinLogTex;
  const S = 256;
  const n1 = _tileNoise(6, 511), n2 = _tileNoise(16, 613), n3 = _tileNoise(42, 719);
  const height = new Float32Array(S * S);
  const albedo = canvas(S, S), ag = albedo.getContext('2d');
  const aimg = ag.createImageData(S, S);
  const rand = rng(9182);
  // Subtle knot coordinates in UV space
  const knots = Array.from({ length: 5 }, () => ({
    u: rand(), v: rand(), r: 0.03 + rand() * 0.025,
  }));
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      let warp = n1(u, v) * 0.22 + n2(u, v) * 0.1;
      for (const k of knots) {
        let du = Math.abs(u - k.u); if (du > 0.5) du = 1 - du;
        let dv = Math.abs(v - k.v); if (dv > 0.5) dv = 1 - dv;
        const d = Math.hypot(du * 0.75, dv * 1.45);
        if (d < k.r * 3.0) warp += (1 - d / (k.r * 3.0)) * 0.28 * Math.exp(-d * 18);
      }
      // Grain lines flow along U (along log length)
      const grain = 0.5 + 0.5 * Math.sin((v * 18 + warp * 14) * Math.PI * 2);
      const fiber = n3(u * 1.0, v * 5.0);
      const fissure = Math.pow(1 - grain, 2.2) * 0.35;
      const h = (grain * 0.45 + fiber * 0.40 + n2(u * 0.6, v * 2.5) * 0.15) - fissure * 0.5;
      height[y * S + x] = h;
      const shade = 0.64 + h * 0.42 - fissure * 0.35;
      const i = (y * S + x) * 4;
      aimg.data[i] = Math.max(0, Math.min(255, (148 * shade)));
      aimg.data[i + 1] = Math.max(0, Math.min(255, (104 * shade)));
      aimg.data[i + 2] = Math.max(0, Math.min(255, (68 * shade)));
      aimg.data[i + 3] = 255;
    }
  }
  ag.putImageData(aimg, 0, 0);
  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const normalMap = _heightToNormalTexture(height, S, 3.2);
  _cabinLogTex = { map, normalMap };
  return _cabinLogTex;
}

// ---------- log end-grain rings (cabin corner notch caps) ----------
let _logEndTex = null;
export function logEndTexture() {
  if (_logEndTex) return _logEndTex;
  const S = 128;
  const c = canvas(S, S), g = c.getContext('2d');
  const cx = S / 2, cy = S / 2;
  g.fillStyle = '#3b281a';
  g.fillRect(0, 0, S, S);
  const grad = g.createRadialGradient(cx, cy, 4, cx, cy, S * 0.48);
  grad.addColorStop(0, '#785436');
  grad.addColorStop(0.68, '#a07950');
  grad.addColorStop(0.86, '#84603e');
  grad.addColorStop(0.95, '#463020');
  grad.addColorStop(1, '#2b1c12');
  g.fillStyle = grad;
  g.beginPath(); g.arc(cx, cy, S * 0.49, 0, Math.PI * 2); g.fill();
  for (let r = 8; r < S * 0.44; r += 6) {
    g.strokeStyle = r % 12 === 0 ? 'rgba(66,42,24,0.45)' : 'rgba(92,62,38,0.28)';
    g.lineWidth = 1.6;
    g.beginPath();
    for (let a = 0; a <= 48; a++) {
      const th = (a / 48) * Math.PI * 2;
      const rr = r + Math.sin(th * 3 + r * 0.2) * 1.4;
      const px = cx + Math.cos(th) * rr, py = cy + Math.sin(th) * rr;
      if (a === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
  }
  // Tiny radial drying cracks
  g.strokeStyle = 'rgba(28,18,10,0.48)';
  g.lineWidth = 1.4;
  for (const ang of [0.35, 2.5, 4.4]) {
    g.beginPath();
    g.moveTo(cx + Math.cos(ang) * 4, cy + Math.sin(ang) * 4);
    g.lineTo(cx + Math.cos(ang) * (S * 0.36), cy + Math.sin(ang) * (S * 0.36));
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _logEndTex = tex;
  return tex;
}

// ---------- running-bond alpine fieldstone masonry (foundation & chimney) ----------
let _stoneTex = null;
export function stoneMasonryTextures() {
  if (_stoneTex) return _stoneTex;
  const S = 256;
  const n1 = _tileNoise(8, 821), n2 = _tileNoise(24, 929);
  const height = new Float32Array(S * S);
  const albedo = canvas(S, S), ag = albedo.getContext('2d');
  const aimg = ag.createImageData(S, S);
  const rows = 6, cols = 4;
  const rand = rng(4409);
  // Deterministic per-cell stone tint and edge jitter
  const cellTint = new Float32Array(rows * cols);
  const cellCool = new Float32Array(rows * cols);
  for (let i = 0; i < rows * cols; i++) {
    cellTint[i] = 0.72 + rand() * 0.42;
    cellCool[i] = rand() - 0.5;
  }
  for (let y = 0; y < S; y++) {
    const v = y / S;
    const rf = v * rows;
    const ri = Math.floor(rf) % rows;
    const rv = rf - Math.floor(rf);
    const stagger = (ri % 2) * 0.5;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const cf = ((u * cols + stagger) % cols);
      const ci = Math.floor(cf) % cols;
      const cu = cf - Math.floor(cf);
      const jitter = (n1(u, v) - 0.5) * 0.08;
      const dx = Math.min(cu, 1 - cu) + jitter * 0.5;
      const dy = Math.min(rv, 1 - rv) + jitter * 0.7;
      const mortar = Math.min(1, Math.min(dx * 11.5, dy * 8.5));
      const bevel = Math.max(0, Math.min(1, mortar * mortar * (3 - 2 * mortar)));
      const grain = n2(u, v) * 0.3 + n1(u * 2, v * 2) * 0.25;
      const idx = ri * cols + ci;
      const h = bevel * (0.68 + grain * 0.35);
      height[y * S + x] = h;
      const tint = cellTint[idx];
      const cool = cellCool[idx];
      const i = (y * S + x) * 4;
      if (bevel < 0.16) {
        // Cool dark recessed mortar
        const m = 0.42 + grain * 0.16;
        aimg.data[i] = Math.round(78 * m);
        aimg.data[i + 1] = Math.round(84 * m);
        aimg.data[i + 2] = Math.round(98 * m);
      } else {
        const s = tint * (0.72 + grain * 0.36);
        aimg.data[i] = Math.max(0, Math.min(255, (108 + cool * 18) * s));
        aimg.data[i + 1] = Math.max(0, Math.min(255, (112 + cool * 12) * s));
        aimg.data[i + 2] = Math.max(0, Math.min(255, (124 - cool * 10) * s));
      }
      aimg.data[i + 3] = 255;
    }
  }
  ag.putImageData(aimg, 0, 0);
  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const normalMap = _heightToNormalTexture(height, S, 4.4);
  _stoneTex = { map, normalMap };
  return _stoneTex;
}

// ---------- dark timber roof shingles (subtle texture under snow eaves) ----------
let _shingleTex = null;
export function roofShingleTextures() {
  if (_shingleTex) return _shingleTex;
  const S = 256;
  const n1 = _tileNoise(12, 1013);
  const height = new Float32Array(S * S);
  const albedo = canvas(S, S), ag = albedo.getContext('2d');
  const aimg = ag.createImageData(S, S);
  const rows = 8, cols = 6;
  const rand = rng(3311);
  const shades = Array.from({ length: rows * cols }, () => 0.78 + rand() * 0.36);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    const rf = v * rows, ri = Math.floor(rf) % rows, rv = rf - Math.floor(rf);
    const stag = (ri % 2) * 0.5;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const cf = (u * cols + stag) % cols, ci = Math.floor(cf) % cols, cu = cf - Math.floor(cf);
      const gap = Math.min(cu, 1 - cu) < 0.04 ? 0.15 : 1;
      const overlap = 0.25 + rv * 0.75;
      const g = n1(u * 2, v) * 0.22;
      const h = gap * (overlap + g);
      height[y * S + x] = h;
      const s = shades[ri * cols + ci] * (0.65 + h * 0.42);
      const i = (y * S + x) * 4;
      aimg.data[i] = Math.max(0, Math.min(255, 92 * s));
      aimg.data[i + 1] = Math.max(0, Math.min(255, 48 * s));
      aimg.data[i + 2] = Math.max(0, Math.min(255, 44 * s));
      aimg.data[i + 3] = 255;
    }
  }
  ag.putImageData(aimg, 0, 0);
  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const normalMap = _heightToNormalTexture(height, S, 3.0);
  _shingleTex = { map, normalMap };
  return _shingleTex;
}

export function clearSharedTextures() {
  const singles = [_glowTex, _dotTex, _flakeTex, _snowTex, _poolTex, _shadowTex, _logEndTex];
  for (const tex of singles) {
    if (tex && typeof tex.dispose === 'function') tex.dispose();
  }
  _glowTex = null;
  _dotTex = null;
  _flakeTex = null;
  _snowTex = null;
  _poolTex = null;
  _shadowTex = null;
  _logEndTex = null;

  const pairs = [_snowGround, _cabinLogTex, _stoneTex, _shingleTex];
  for (const pair of pairs) {
    if (!pair) continue;
    if (pair.map && typeof pair.map.dispose === 'function') pair.map.dispose();
    if (pair.normalMap && typeof pair.normalMap.dispose === 'function') pair.normalMap.dispose();
  }
  _snowGround = null;
  _cabinLogTex = null;
  _stoneTex = null;
  _shingleTex = null;
}
