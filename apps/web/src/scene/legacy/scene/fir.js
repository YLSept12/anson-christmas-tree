// Procedural "light sculpture" hero fir: 23 whorls of fine needle sprays
// arranged around the shared tree envelope, a dark inner core that gives the
// crown depth, and a simple trunk. Each primary bough pairs curved needle-spray
// blades with four side-branch pairs plus a tip shoot, seeded so every load
// grows the same silhouette.
import * as THREE from 'three';
import { TREE, TREE_H, RADIUS_SCALE, radiusAt } from './treeShape.js';

const TAU = Math.PI * 2;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/** Small deterministic LCG for reproducible branch, trim and light layouts. */
export function seededRandom(seed) {
  let n = seed >>> 0;
  return () => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

// ------------------------------------------------------------------ texture
// One full fir spray on a transparent canvas: a central twig, paired side
// shoots and feathery needle tufts painted procedurally at runtime.
let _sprayTexture = null;
export function clearFirTexture() {
  if (_sprayTexture) {
    _sprayTexture.dispose();
    _sprayTexture = null;
  }
}
export function needleSprayTexture() {
  if (_sprayTexture) return _sprayTexture;
  const W = 512, H = 1024;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const rnd = seededRandom(0x5eed512);

  const dark = ['#122b1d', '#163322', '#1a3a26', '#1f432b', '#244b30'];
  const mid = ['#1e442c', '#245035', '#2a5a3a', '#316640', '#3a7247'];
  const fresh = ['#3f7848', '#4a834d', '#568b51'];
  const twigCol = '#2c2b1b';

  const needle = (x, y, ang, len, wid, color, alpha = 1) => {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const nx = -dy, ny = dx;
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x + nx * wid * 0.5, y + ny * wid * 0.5);
    g.lineTo(x + dx * len, y + dy * len);
    g.lineTo(x - nx * wid * 0.5, y - ny * wid * 0.5);
    g.closePath();
    g.fill();
  };

  const twig = (x0, y0, x1, y1, bend, width, palette, needleLen, density, front) => {
    const midX = (x0 + x1) * 0.5 - (y1 - y0) * bend;
    const midY = (y0 + y1) * 0.5 + (x1 - x0) * bend;
    // curved stem
    g.globalAlpha = 0.92;
    g.strokeStyle = twigCol;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(midX, midY, x1, y1);
    g.stroke();

    const N = density;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.35 + rnd() * 0.3) / N;
      const u = 1 - t;
      const px = u * u * x0 + 2 * u * t * midX + t * t * x1;
      const py = u * u * y0 + 2 * u * t * midY + t * t * y1;
      // tangent of the quadratic
      let tx = 2 * u * (midX - x0) + 2 * t * (x1 - midX);
      let ty = 2 * u * (midY - y0) + 2 * t * (y1 - midY);
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const env = 0.55 + 0.45 * Math.sin(Math.PI * (0.1 + 0.82 * t));
      for (const side of [-1, 1]) {
        if (rnd() < 0.12) continue;
        const spread = (0.62 + rnd() * 0.62) * side;
        const cs = Math.cos(spread), sn = Math.sin(spread);
        const nx = tx * cs - ty * sn;
        const ny = tx * sn + ty * cs;
        const len = needleLen * env * (0.66 + rnd() * 0.55);
        const col = palette[Math.floor(rnd() * palette.length)];
        const alpha = 0.78 + rnd() * 0.22;
        needle(px, py, Math.atan2(ny, nx), len, 2.2 + rnd() * 1.7, col, alpha);
        // occasional shorter inner needle fills the spray
        if (front && rnd() < 0.46) {
          needle(px, py, Math.atan2(ny * 0.75 + 0.18 * side, nx * 0.75), len * 0.58, 1.9 + rnd() * 1.2, col, alpha);
        }
      }
      // tip needles along the shoot
      if (rnd() < 0.4) {
        const col = palette[Math.floor(rnd() * palette.length)];
        needle(px, py, Math.atan2(ty, tx) + (rnd() - 0.5) * 0.5, needleLen * env * 0.72, 2.4, col, 0.92);
      }
    }
  };

  const cx = W / 2;
  // ---- back layer: darker, slightly shorter side shoots ----
  const shoots = [];
  for (let i = 0; i < 22; i++) {
    const t = 0.035 + (i / 22) * 0.93;
    const y0 = H * (1 - t);
    for (const s of [-1, 1]) {
      const env = Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.92)), 0.62);
      const len = W * (0.14 + 0.36 * env) * (0.78 + rnd() * 0.34);
      const rise = len * (0.46 + rnd() * 0.24);
      const x1 = cx + s * len;
      const y1 = y0 - rise;
      shoots.push({ x0: cx, y0, x1, y1, bend: (rnd() - 0.5) * 0.2, t, s, env });
    }
  }
  // rear layer
  for (const sh of shoots) {
    if (rnd() < 0.25) continue;
    twig(sh.x0, sh.y0 + 5, sh.x1 * 0.99 + (cx - sh.x1) * 0.04, sh.y1, sh.bend, 4.2, dark, 28 + sh.env * 16, 11, false);
  }
  // main stem
  g.globalAlpha = 1;
  g.strokeStyle = twigCol;
  for (let i = 0; i < 34; i++) {
    const t0 = i / 34, t1 = (i + 1) / 34;
    g.lineWidth = 7.5 - t0 * 5.2;
    g.beginPath();
    g.moveTo(cx + Math.sin(t0 * 9) * 3.2, H - t0 * (H - 10));
    g.lineTo(cx + Math.sin(t1 * 9) * 3.2, H - t1 * (H - 10));
    g.stroke();
  }
  // central needles fanning off the main twig (fills the middle)
  for (let i = 0; i < 190; i++) {
    const t = 0.02 + rnd() * 0.94;
    const y = H - t * (H - 12);
    const s = rnd() < 0.5 ? -1 : 1;
    const spread = 0.55 + rnd() * 0.8;
    const ang = -Math.PI / 2 + s * spread;
    const len = (30 + rnd() * 44) * (0.7 + 0.4 * Math.sin(Math.PI * t));
    const col = (rnd() < 0.3 ? mid : dark)[Math.floor(rnd() * 5)];
    needle(cx + s * (2 + rnd() * 7), y, ang, len, 2.4 + rnd() * 1.5, col, 0.8 + rnd() * 0.2);
  }
  // front layer: fuller, brighter shoots
  for (const sh of shoots) {
    if (rnd() < 0.12) continue;
    twig(sh.x0, sh.y0, sh.x1, sh.y1, sh.bend, 3.4, mid, 30 + sh.env * 20, 13, true);
    // a couple of yellow-green fresh tips on the outer edge
    if (sh.t > 0.18 && rnd() < 0.75) {
      for (let k = 0; k < 4; k++) {
        const col = fresh[Math.floor(rnd() * fresh.length)];
        needle(sh.x1 - (sh.x1 - cx) * (rnd() * 0.35), sh.y1 + 8 + rnd() * 22,
          Math.atan2(sh.y1 - sh.y0, sh.x1 - sh.x0) + (rnd() - 0.5) * 0.9,
          22 + rnd() * 24, 2.3 + rnd(), col, 0.86);
      }
    }
  }
  // crown tuft at the top
  for (let i = 0; i < 90; i++) {
    const x = cx + (rnd() - 0.5) * W * 0.22;
    const y = 12 + rnd() * 120;
    const ang = -Math.PI / 2 + (rnd() - 0.5) * 1.25;
    const col = (rnd() < 0.45 ? fresh : mid)[Math.floor(rnd() * (rnd() < 0.45 ? fresh.length : mid.length))];
    needle(x, y, ang, 26 + rnd() * 32, 2.3 + rnd() * 1.4, col, 0.9);
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  _sprayTexture = tex;
  return tex;
}

// ----------------------------------------------------------------- geometry
/** Curved, slightly ridged needle-spray blade (unit length along +Z). */
export function branchBladeGeometry() {
  const geo = new THREE.PlaneGeometry(1, 1, 2, 6);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i);
    const v = pos.getY(i) + 0.5; // 0 base -> 1 tip
    const ridge = 1 - 4 * x0 * x0;
    const y = -0.115 * Math.sin(Math.PI * v) + 0.06 * v * v * v +
      ridge * 0.065 * Math.sin(Math.PI * v) - 0.075 * Math.abs(x0) * v;
    pos.setXYZ(i, x0 + 0.045 * v * v, y, v);
  }
  geo.deleteAttribute('normal');
  geo.computeVertexNormals();
  return geo;
}

function innerCore(group) {
  const HN = 26, TN = 30;
  const pos = new Float32Array((HN + 1) * (TN + 1) * 3);
  const col = new Float32Array((HN + 1) * (TN + 1) * 3);
  const idx = [];
  const base = new THREE.Color(0x163220);
  const tmp = new THREE.Color();
  for (let i = 0; i <= HN; i++) {
    const h = i / HN;
    const y = TREE.baseY + h * TREE_H;
    // Widen the dark evergreen interior smoothly in the upper crown (h > 0.5)
    // so bright daylight never peeks through gaps below the topper star.
    const coreRadiusMul = THREE.MathUtils.lerp(0.28, 0.50, THREE.MathUtils.smoothstep(h, 0.45, 0.90));
    for (let j = 0; j <= TN; j++) {
      const th = (j % TN) / TN * TAU;
      const rr = radiusAt(h, th) * (coreRadiusMul + 0.065 * Math.sin(h * 19 + th * 3.1) + 0.03 * Math.sin(th * 7 - h * 11));
      const k = (i * (TN + 1) + j) * 3;
      pos[k] = Math.cos(th) * rr;
      pos[k + 1] = y + 0.02 * Math.sin(th * 5 + h * 17);
      pos[k + 2] = Math.sin(th) * rr;
      const shade = 0.62 + 0.38 * Math.abs(Math.sin(th * 2.7 + h * 13));
      tmp.copy(base).multiplyScalar(shade);
      col[k] = tmp.r; col[k + 1] = tmp.g; col[k + 2] = tmp.b;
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
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide,
    envMapIntensity: 0.12, emissive: 0x06140d, emissiveIntensity: 0.35,
  });
  const core = new THREE.Mesh(geo, mat);
  core.name = 'inner-cone';
  group.add(core);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.17, 1.8, 12),
    new THREE.MeshStandardMaterial({ color: 0x2b2119, roughness: 0.92, metalness: 0, envMapIntensity: 0.2 }),
  );
  trunk.position.y = 0.86;
  trunk.name = 'trunk';
  group.add(trunk);
}

function addInstanced(group, geometry, material, items, name) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  mesh.name = name;
  mesh.frustumCulled = false;
  const tmp = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    mesh.setMatrixAt(i, items[i].matrix);
    tmp.copy(items[i].color);
    mesh.setColorAt(i, tmp);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);
  return mesh;
}

export function buildFir(ctx) {
  const group = new THREE.Group();
  group.name = 'fir-crown';
  innerCore(group);

  const rnd = seededRandom(122519);
  const RS = RADIUS_SCALE;
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const vec = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const makeMatrix = (x, y, z, rx, ry, rz, sx, sy, sz) => {
    euler.set(rx, ry, rz, 'YXZ');
    quat.setFromEuler(euler);
    return new THREE.Matrix4().compose(vec.set(x, y, z), quat, scl.set(sx, sy, sz));
  };

  const items = [];
  const layers = 27;
  let branchCount = 0;

  for (let p = 0; p < layers; p++) {
    const b = p / layers;
    const count = Math.max(10, Math.round(18 - 8 * b));
    const layerAngle = p * 2.39996;
    for (let j = 0; j < count; j++) {
      const theta = layerAngle + TAU * (j + (rnd() - 0.5) * 0.7) / count;
      const h = Math.min(0.985, Math.max(0.01,
        b + (rnd() - 0.5) * 0.048 + 0.017 * Math.sin(theta * 2.4 + p * 0.8)));
      const y0 = TREE.baseY + h * TREE_H;
      const T = radiusAt(h, theta) * (0.84 + 0.24 * rnd());
      const upperBoost = THREE.MathUtils.smoothstep(h, 0.52, 0.92);
      const jitter = 0.19 + 0.46 * rnd() - 0.3 * h;
      const V = 0.12 * T;
      const q = 0.88 * T;
      const M = y0 + T * 0.53 * Math.sin(jitter);
      const dx = Math.cos(theta), dz = Math.sin(theta);
      const g = Math.PI / 2 - theta;
      const tint = new THREE.Color().setHSL(0.235 + rnd() * 0.10, 0.16 + rnd() * 0.18, 0.52 + rnd() * 0.24);

      // primary bough: a curved spray blade leaning down from the trunk
      const primaryW = (0.095 + 0.065 * upperBoost) * RS + (0.42 + 0.12 * upperBoost) * T;
      const primaryLen = Math.max(q / Math.max(0.55, Math.cos(jitter)), (0.18 + 0.12 * upperBoost) * RS);
      items.push({
        matrix: makeMatrix(
          V * dx, M, V * dz,
          jitter, g, (rnd() - 0.5) * 0.78,
          primaryW, Math.max(T, 0.14 * RS * upperBoost), primaryLen,
        ),
        color: tint,
      });
      branchCount++;

      // four pairs of side shoots
      for (let U = 0; U < 4; U++) {
        const G = 0.12 + U * 0.205 + (rnd() - 0.5) * 0.06;
        for (const B of [-1, 1]) {
          const ut = theta + B * (0.4 + rnd() * 0.91);
          const len = ((0.10 + 0.05 * upperBoost) * RS + 0.53 * T) * (1 - G * 0.38) * (0.84 + 0.34 * rnd());
          const Q = V + G * q;
          const ny = M - T * 0.098 * Math.sin(G * Math.PI) - Math.tan(jitter) * G * q;
          const st = (U % 2 === 0 ? 0.58 + 0.68 * rnd() : -0.3 + 0.73 * rnd()) - 0.14 * h;
          const col = tint.clone().multiplyScalar(0.89 + 0.29 * rnd());
          items.push({
            matrix: makeMatrix(
              Q * dx, ny, Q * dz,
              st, Math.PI / 2 - ut, B * (0.25 + rnd() * 0.94),
              len * (0.47 + 0.26 * rnd() + 0.10 * upperBoost), len, len,
            ),
            color: col,
          });
        }
      }

      // tip shoot
      const J = 0.77 + rnd() * 0.12;
      const R = (0.12 + 0.04 * upperBoost) * RS + Math.max(0.18, 0.32 * T);
      const tipR = V + J * q;
      const tipY = M - q * J * Math.tan(jitter) - 0.063 * T;
      items.push({
        matrix: makeMatrix(
          tipR * dx, tipY, tipR * dz,
          jitter * 0.55 + (rnd() - 0.5) * 0.35,
          g + (rnd() - 0.5) * 0.5,
          (rnd() - 0.5) * 0.8,
          R * (0.62 + 0.10 * upperBoost), R, R,
        ),
        color: tint.clone().multiplyScalar(0.9 + 0.25 * rnd()),
      });
    }
  }

  // Dense crown-tip tuft rings right below the topper star (h = 0.85..0.985)
  // so the upper spire reads plush and full even in bright daylight.
  for (let c = 0; c < 32; c++) {
    const u = c / 32;
    const h = 0.85 + u * 0.135;
    const theta = c * 2.39996 + (rnd() - 0.5) * 0.32;
    const y0 = TREE.baseY + h * TREE_H;
    const envR = radiusAt(h, theta);
    const rOff = envR * (0.08 + 0.18 * rnd());
    const dx = Math.cos(theta), dz = Math.sin(theta);
    const len = Math.max(0.22 * RS, envR * (0.95 + 0.22 * rnd()));
    const wid = len * (0.62 + 0.18 * rnd());
    const pitch = -0.35 - u * 0.52 + (rnd() - 0.5) * 0.22;
    const tint = new THREE.Color().setHSL(0.24 + rnd() * 0.09, 0.18 + rnd() * 0.16, 0.50 + rnd() * 0.22);
    items.push({
      matrix: makeMatrix(
        rOff * dx, y0, rOff * dz,
        pitch, Math.PI / 2 - theta, (rnd() - 0.5) * 0.65,
        wid, len * 0.9, len,
      ),
      color: tint,
    });
  }

  const mat = new THREE.MeshLambertMaterial({
    map: needleSprayTexture(),
    color: 0xffffff,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    emissive: 0x081810,
    emissiveIntensity: 0.32,
  });
  mat.name = 'FirNeedles';
  const blades = addInstanced(group, branchBladeGeometry(), mat, items, 'needle-sprays');

  ctx.treeFoliageMat = mat;
  ctx.firGroup = group;
  ctx.needlesMesh = blades;
  ctx.needleStats = {
    cards: items.length,
    branches: branchCount,
    layers,
    whorls: layers,
    shoots: items.length,
  };
  return group;
}
