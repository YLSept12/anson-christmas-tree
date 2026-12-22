// Built-in tree dressings: 76 glass baubles in four sculpted profiles, 19
// draped gold bead garlands and 13 red satin bows. They are part of the tree
// sculpture itself (not tracked in scene.ornaments, no pick targets), so user
// ornaments stay the only interactive pieces on the fir.
import * as THREE from '/vendor/three.module.min.js';
import { TREE, TREE_H, radiusAt } from './treeShape.js';
import { seededRandom } from './fir.js';
import { physical } from './pbr.js';

const TAU = Math.PI * 2;

// Controlled seven-colour glass palette: gold, champagne, silver-white, warm
// red, deep burgundy, soft pink, antique bronze. No neon hues.
const GLASS_PALETTE = [
  0xc9a05a, 0xe2cfa6, 0xd6d9dc, 0xa6262e, 0x7e1c25, 0xd8a3a8, 0x8f5d3a,
];

const PROFILES = [
  // 0: classic round bauble
  [[0.001, -1], [0.28, -0.97], [0.58, -0.86], [0.82, -0.64], [0.96, -0.35],
    [1.0, -0.05], [0.95, 0.24], [0.82, 0.50], [0.62, 0.70], [0.42, 0.82],
    [0.26, 0.88], [0.18, 0.93]],
  // 1: elongated teardrop
  [[0.001, -1], [0.22, -0.98], [0.48, -0.90], [0.72, -0.74], [0.90, -0.50],
    [0.99, -0.22], [0.98, 0.06], [0.86, 0.34], [0.68, 0.58], [0.48, 0.76],
    [0.30, 0.88], [0.16, 0.95]],
  // 2: onion finial
  [[0.001, -0.95], [0.24, -0.94], [0.46, -0.86], [0.64, -0.70], [0.75, -0.48],
    [0.73, -0.24], [0.58, -0.04], [0.42, 0.08], [0.38, 0.20], [0.54, 0.32],
    [0.60, 0.46], [0.50, 0.60], [0.30, 0.70], [0.16, 0.80], [0.15, 0.90],
    [0.08, 0.96]],
  // 3: fluted bell
  [[0.001, -0.98], [0.30, -0.95], [0.62, -0.84], [0.86, -0.64], [0.98, -0.38],
    [0.99, -0.08], [0.90, 0.22], [0.74, 0.48], [0.52, 0.68], [0.30, 0.82],
    [0.17, 0.92]],
];

/** Lathe a profile with gentle twist/flute ridges for hand-blown glass. */
function sculptedLathe(profile, flutes, amplitude, twist) {
  const pts = profile.map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 16);
  const pos = geo.getAttribute('position');
  const yMin = profile[0][1], ySpan = profile[profile.length - 1][1] - yMin || 1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    const lat = (y - yMin) / ySpan;
    const f = 1 + amplitude * Math.cos(flutes * angle + twist * lat * TAU + 0.35);
    pos.setX(i, x * f);
    pos.setZ(i, z * f);
  }
  geo.deleteAttribute('normal');
  geo.computeVertexNormals();
  return geo;
}

function setInstanced(mesh, items, tmpColor) {
  for (let i = 0; i < items.length; i++) {
    mesh.setMatrixAt(i, items[i].matrix);
    if (tmpColor && items[i].color) {
      tmpColor.copy(items[i].color);
      mesh.setColorAt(i, tmpColor);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

function compose(pos, quat, scale) {
  return new THREE.Matrix4().compose(pos, quat, scale);
}

// ------------------------------------------------------------------ baubles
function buildBaubles(group, rnd) {
  const buckets = PROFILES.map(() => []);
  const caps = [];
  const hooks = [];
  const N = 76;
  for (let i = 0; i < N; i++) {
    const h = Math.min(0.95, Math.max(0.04,
      0.055 + 0.863 * Math.pow((i + 0.4) / N, 1.13) + (rnd() - 0.5) * 0.046));
    const theta = i * 2.399963 + 0.65 + 0.39 * Math.sin(i * 0.43) + (rnd() - 0.5) * 0.95;
    const r = radiusAt(h, theta) * (0.90 + 0.12 * rnd());
    const shape = i % 7 === 0 ? 1 : i % 5 === 0 ? 3 : i % 3 === 0 ? 2 : 0;
    const baseR = (0.070 + 0.040 * rnd()) * (1 - 0.18 * h) * (shape === 1 || shape === 2 ? 1.12 : 1);
    const color = new THREE.Color(GLASS_PALETTE[Math.floor(rnd() * GLASS_PALETTE.length)]);
    const pos = new THREE.Vector3(Math.cos(theta) * r, TREE.baseY + h * TREE_H, Math.sin(theta) * r);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      (rnd() - 0.5) * 0.22, rnd() * TAU, (rnd() - 0.5) * 0.22, 'YXZ'));
    buckets[shape].push({
      matrix: compose(pos, quat, new THREE.Vector3(baseR, baseR, baseR)),
      color,
    });
    const topY = PROFILES[shape][PROFILES[shape].length - 1][1];
    // brass cap + little ring hook on top
    caps.push({
      matrix: compose(
        new THREE.Vector3(pos.x, pos.y + topY * baseR + 0.11 * baseR, pos.z),
        quat, new THREE.Vector3(baseR, baseR, baseR)),
    });
    hooks.push({
      matrix: compose(
        new THREE.Vector3(pos.x, pos.y + topY * baseR + 0.31 * baseR, pos.z),
        quat, new THREE.Vector3(baseR, baseR, baseR)),
    });
  }

  const glassMat = physical({
    color: 0xffffff, roughness: 0.16, metalness: 0.56,
    clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.75,
    emissive: 0x1a0f08, emissiveIntensity: 0.16,
  });
  glassMat.name = 'BaubleGlass';
  const shapes = [
    sculptedLathe(PROFILES[0], 10, 0.036, 0.28),
    sculptedLathe(PROFILES[1], 12, 0.030, 0.18),
    sculptedLathe(PROFILES[2], 14, 0.026, 0.65),
    sculptedLathe(PROFILES[3], 11, 0.070, 0.05),
  ];
  const tmpColor = new THREE.Color();
  for (let s = 0; s < shapes.length; s++) {
    if (!buckets[s].length) continue;
    const mesh = new THREE.InstancedMesh(shapes[s], glassMat, buckets[s].length);
    mesh.name = 'builtin-glass-' + s;
    setInstanced(mesh, buckets[s], tmpColor);
    group.add(mesh);
  }

  const goldMat = physical({
    color: 0xd4ac64, metalness: 0.92, roughness: 0.24, envMapIntensity: 1.55,
    emissive: 0x2a1c08, emissiveIntensity: 0.2,
  });
  goldMat.name = 'BaubleBrass';
  const capGeo = new THREE.CylinderGeometry(0.24, 0.29, 0.28, 10);
  const capMesh = new THREE.InstancedMesh(capGeo, goldMat, caps.length);
  capMesh.name = 'builtin-caps';
  setInstanced(capMesh, caps);
  group.add(capMesh);
  const hookGeo = new THREE.TorusGeometry(0.15, 0.035, 6, 14);
  const hookMesh = new THREE.InstancedMesh(hookGeo, goldMat, hooks.length);
  hookMesh.name = 'builtin-hooks';
  setInstanced(hookMesh, hooks);
  group.add(hookMesh);

  return N;
}

// ------------------------------------------------------------- bead garlands
function buildBeadGarlands(group, rnd) {
  const items = [];
  const bright = new THREE.Color(0xe8d2ac);
  const warm = new THREE.Color(0xcba05e);
  for (let i = 0; i < 19; i++) {
    const h0 = 0.12 + 0.72 * i / 19 + (rnd() - 0.5) * 0.04;
    const th0 = i * 2.39 - 1.1;
    const sweep = 0.7 + rnd() * 0.72;
    const sag = 0.068 + 0.054 * rnd();
    const arcLen = radiusAt(h0, th0) * sweep;
    const d = Math.max(6, Math.floor(arcLen / 0.048));
    for (let j = 0; j <= d; j++) {
      const t = j / d;
      const th = th0 + sweep * t;
      const h = h0 + 0.03 * t;
      const r = radiusAt(h, th) * (0.94 + 0.057 * Math.sin(Math.PI * t));
      const y = TREE.baseY + h * TREE_H - sag * 4 * t * (1 - t);
      const big = j % 4 === 0;
      const size = (big ? 0.024 : 0.0155) * (1 - 0.24 * h) * (0.96 + 0.08 * rnd());
      const m = compose(
        new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r),
        new THREE.Quaternion(),
        new THREE.Vector3(size, size, size),
      );
      items.push({ matrix: m, color: big ? bright : warm });
    }
  }
  const mat = physical({
    color: 0xffffff, metalness: 0.92, roughness: 0.24, envMapIntensity: 1.65,
    emissive: 0x241607, emissiveIntensity: 0.18,
  });
  mat.name = 'GoldBeads';
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), mat, items.length);
  mesh.name = 'gold-bead-garlands';
  setInstanced(mesh, items, new THREE.Color());
  group.add(mesh);
  return items.length;
}

// --------------------------------------------------------------------- bows
const CROSS = [-1, -0.91, 0, 0.91, 1];

function addRibbonStrip(pos, idx, centerFn, widthFn, acrossFn, frontFn, segments) {
  const start = pos.length / 3;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const c = centerFn(t);
    const w = widthFn(t);
    const a = acrossFn(t).normalize();
    const f = frontFn(t).normalize();
    for (let k = 0; k < CROSS.length; k++) {
      const y = CROSS[k];
      const camber = (1 - y * y) * w * 0.2;
      pos.push(
        c.x + a.x * y * w + f.x * camber,
        c.y + a.y * y * w + f.y * camber,
        c.z + a.z * y * w + f.z * camber,
      );
    }
    if (i < segments) {
      const row = start + i * CROSS.length;
      for (let k = 0; k < CROSS.length - 1; k++) {
        const a0 = row + k, a1 = a0 + 1, b0 = a0 + CROSS.length, b1 = b0 + 1;
        idx.push(a0, b0, a1, a1, b0, b1);
      }
    }
  }
}

function bowGeometry() {
  const pos = [], idx = [];
  for (const s of [-1, 1]) {
    // loop: starts and ends at the knot, bulges out sideways
    addRibbonStrip(pos, idx,
      (t) => {
        const ang = t * TAU;
        const open = 0.5 - 0.5 * Math.cos(ang);
        return new THREE.Vector3(
          s * (0.022 + 0.195 * open),
          0.065 * Math.sin(ang) + 0.03 * open,
          0.03 * Math.sin(ang) + 0.028 * open,
        );
      },
      (t) => {
        const ang = t * TAU;
        return 0.034 + 0.03 * (0.5 - 0.5 * Math.cos(ang));
      },
      (t) => {
        const ang = t * TAU;
        return new THREE.Vector3(0, Math.cos(ang), 0.55 * Math.sin(ang) + 0.35);
      },
      () => new THREE.Vector3(0, 0, 1),
      24);
    // hanging tail with a gentle flutter
    addRibbonStrip(pos, idx,
      (t) => new THREE.Vector3(
        s * (0.02 + 0.055 * t + 0.022 * Math.sin(t * Math.PI * 2 + s)),
        -0.015 - (0.24 + 0.035 * s) * t + 0.018 * Math.sin(t * Math.PI * 3 + s),
        0.015 + 0.042 * t + 0.022 * Math.sin(t * Math.PI * 2 + s),
      ),
      (t) => 0.046 - 0.012 * t,
      (t) => {
        const ang = s * (0.32 + 1.35 * t + 0.25 * Math.sin(t * Math.PI * 2));
        return new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
      },
      () => new THREE.Vector3(0, 0, 1),
      18);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildBows(group, rnd) {
  const items = [];
  const knots = [];
  for (let i = 0; i < 13; i++) {
    const h = 0.1 + 0.76 * i / 13;
    const theta = 0.78 + i * 2.39996;
    const r = radiusAt(h, theta) * 0.965;
    const pos = new THREE.Vector3(Math.cos(theta) * r, TREE.baseY + h * TREE_H, Math.sin(theta) * r);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      0.11, Math.PI / 2 - theta, 0.13 * Math.sin(i * 9.1), 'YXZ'));
    const p = (0.86 + 0.15 * Math.sin(i * 5.4)) * (1 - 0.18 * h);
    const scale = new THREE.Vector3(p, p, p);
    items.push({ matrix: compose(pos, quat, scale) });
    knots.push({ matrix: compose(pos.clone().add(new THREE.Vector3(0, 0.005, 0)), quat, new THREE.Vector3(p * 1.12, p * 1.12, p * 1.12)) });
  }

  const satin = physical({
    color: 0x9c1f2a, roughness: 0.44, metalness: 0.04,
    sheen: 0.85, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xe07a6a),
    clearcoat: 0.18, clearcoatRoughness: 0.3, side: THREE.DoubleSide, envMapIntensity: 0.9,
  });
  satin.name = 'BowSatin';
  const ribbon = new THREE.InstancedMesh(bowGeometry(), satin, items.length);
  ribbon.name = 'red-satin-bows';
  setInstanced(ribbon, items);
  group.add(ribbon);

  const knotMat = physical({
    color: 0xd4a156, metalness: 0.62, roughness: 0.34, envMapIntensity: 1.25,
    emissive: 0x241407, emissiveIntensity: 0.16,
  });
  knotMat.name = 'BowKnot';
  const knotGeo = new THREE.SphereGeometry(0.048, 10, 8);
  const knotMesh = new THREE.InstancedMesh(knotGeo, knotMat, knots.length);
  knotMesh.name = 'bow-knots';
  setInstanced(knotMesh, knots);
  group.add(knotMesh);

  return items.length;
}

export function buildTreeTrim(ctx) {
  const group = new THREE.Group();
  group.name = 'tree-trim';
  const rnd = seededRandom(0x122519);
  // fixed deterministic draw order: ornaments first, then garlands, then bows
  const ornaments = buildBaubles(group, rnd);
  const beads = buildBeadGarlands(group, rnd);
  const bows = buildBows(group, rnd);
  ctx.trimGroup = group;
  ctx.trimStats = { ornaments, beads, bows, garlands: 19 };
  return group;
}
