// Distant village: a cozy cluster of snowy chalets tucked into the treeline.
// Geometry is merged per material into a handful of draw calls, with warm
// emissive windows and soft halos so the village reads as lived-in at night.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowSprite } from './textures.js';

function M(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
}
function addGeo(list, geo, mat4) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(mat4);
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  list.push(g);
}
function merged(list, mat) {
  if (!list.length) return null;
  const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

// Gently arched, softly undulating snow cap matching the sculpted foreground cabin.
function makePillowedSnowRoofGeo(w, half, rise, seed = 0) {
  const nx = 14, nz = 12;
  const positions = [];
  const uvs = [];
  const indices = [];
  const halfW = (w + 0.62) * 0.5;
  const zMax = half + 0.14;
  for (let ix = 0; ix <= nx; ix++) {
    const u = -1 + 2 * (ix / nx);
    const x = u * halfW;
    const endDrop = Math.pow(Math.abs(u), 3.4) * 0.16;
    for (let iz = 0; iz <= nz; iz++) {
      const s = -1 + 2 * (iz / nz);
      const az = Math.abs(s);
      const z = s * zMax;
      const baseRoofY = rise * (1 - Math.min(1, az * 0.96));
      const pillow = 0.28 + 0.14 * Math.exp(-Math.pow(az / 0.30, 2));
      const wave = Math.sin(x * 1.9 + s * 1.4 + seed) * 0.032 + Math.cos(x * 3.1 - seed * 0.7) * 0.018;
      const eaveDroop = az > 0.78 ? Math.pow((az - 0.78) / 0.22, 2) * (0.14 + 0.035 * Math.sin(x * 2.8 + seed)) : 0;
      const y = baseRoofY + pillow + wave - eaveDroop - endDrop;
      positions.push(x, y, z);
      uvs.push(ix / nx, iz / nz);
    }
  }
  const stride = nz + 1;
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const a = ix * stride + iz;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function houseGeo(w, h, d, seed = 0) {
  const walls = [], roofs = [], snow = [], windows = [], trim = [];
  // walls + stone footing
  addGeo(walls, new THREE.BoxGeometry(w, h, d), M(0, h / 2, 0));
  addGeo(trim, new THREE.BoxGeometry(w + 0.08, h * 0.24, d + 0.08), M(0, h * 0.12, 0));
  // pitched roof: two sloped slabs meeting at the ridge (ridge along X)
  const rise = h * 0.62, half = d / 2 + 0.28;
  const slope = Math.hypot(half, rise), ang = Math.atan2(rise, half);
  for (const s of [-1, 1]) {
    addGeo(roofs, new THREE.BoxGeometry(w + 0.5, 0.10, slope), M(0, h + rise / 2, s * half / 2, s * ang, 0, 0));
  }
  // gable triangles as slim boxes (front/back) + sculpted arched snow blanket
  for (const sx of [-1, 1]) {
    addGeo(walls, new THREE.BoxGeometry(0.10, rise * 0.62, d * 0.56), M(sx * (w / 2 - 0.05), h + rise * 0.30, 0));
  }
  addGeo(snow, makePillowedSnowRoofGeo(w, half, rise, seed), M(0, h, 0));
  // chimney
  addGeo(trim, new THREE.BoxGeometry(0.26, rise * 0.9, 0.26), M(w * 0.26, h + rise * 0.68, -d * 0.16));
  addGeo(snow, new THREE.TorusGeometry(0.145, 0.078, 7, 14), M(w * 0.26, h + rise * 1.15, -d * 0.16, Math.PI / 2, 0, 0, 1.05, 1.05, 0.78));
  // warm windows on the camera-facing +Z wall (2 or 3)
  const nWin = w > 2.1 ? 3 : 2;
  for (let i = 0; i < nWin; i++) {
    const x = (i - (nWin - 1) / 2) * (w * 0.27);
    addGeo(trim, new THREE.BoxGeometry(0.46, 0.60, 0.06), M(x, h * 0.54, d / 2 + 0.035));
    addGeo(windows, new THREE.PlaneGeometry(0.32, 0.44), M(x, h * 0.54, d / 2 + 0.075));
    // window cross bars are implied by two tiny dark strips
    addGeo(trim, new THREE.BoxGeometry(0.035, 0.44, 0.03), M(x, h * 0.54, d / 2 + 0.095));
    addGeo(trim, new THREE.BoxGeometry(0.32, 0.035, 0.03), M(x, h * 0.54, d / 2 + 0.095));
  }
  // doorway with warm fanlight
  addGeo(trim, new THREE.BoxGeometry(0.46, h * 0.46, 0.06), M(-w * 0.30, h * 0.23, d / 2 + 0.035));
  addGeo(windows, new THREE.PlaneGeometry(0.24, 0.20), M(-w * 0.30, h * 0.40, d / 2 + 0.072));
  return { walls, roofs, snow, windows, trim };
}

export function buildVillage(ctx) {
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x302d3a, roughness: 0.94, envMapIntensity: 0.16 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1f1b28, roughness: 0.9, envMapIntensity: 0.18 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0x9fafc7, roughness: 0.9, envMapIntensity: 0.18 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1d1820, roughness: 0.94, envMapIntensity: 0.12 });
  const winMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.92, 0.56, 0.25), fog: true });
  winMat.userData.baseColor = [0.92, 0.56, 0.25];
  const dimWin = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.48, 0.29, 0.13), fog: true });
  dimWin.userData.baseColor = [0.48, 0.29, 0.13];
  ctx.villageWindowMats = [winMat, dimWin];

  // x, z, w, h, d, yaw, scale
  const spots = [
    [-12.6, -23.6, 2.2, 1.7, 2.0, 0.42, 0.9],
    [-18.4, -17.4, 1.9, 1.5, 1.8, 0.30, 0.85],
    [5.6, -27.2, 2.0, 1.6, 1.9, 0.55, 0.85],
  ];
  const buckets = { walls: [], roofs: [], snow: [], windows: [], dim: [], trim: [] };
  const glows = [];
  let houseIdx = 0;
  for (const [x, z, w, h, d, yaw, sc] of spots) {
    const g = houseGeo(w, h, d, houseIdx++ * 2.17);
    const world = M(x, 0, z, 0, yaw, 0, sc, sc, sc);
    for (const k of ['walls', 'roofs', 'snow', 'windows', 'trim']) {
      for (const geo of g[k]) {
        geo.applyMatrix4(world);
        if (k === 'windows') {
          // alternate some windows to the dimmer material for variety
          (buckets.dim.length % 4 === 3 ? buckets.dim : buckets.windows).push(geo);
        } else {
          buckets[k].push(geo);
        }
      }
    }
    // warm halo + cool window spill on snow
    const glow = glowSprite(0xffbe6e, 2.2 * sc, 0.07);
    glow.userData.baseOpacity = 0.07;
    glow.position.set(x + Math.sin(yaw) * (d * 0.5 + 0.4) * sc, h * 0.6 * sc, z + Math.cos(yaw) * (d * 0.5 + 0.4) * sc);
    glows.push(glow);
  }
  const group = new THREE.Group();
  group.name = 'village';
  const add = (key, mat) => {
    const m = merged(buckets[key], mat);
    if (m) { m.frustumCulled = false; group.add(m); }
  };
  add('walls', wallMat);
  add('roofs', roofMat);
  add('trim', trimMat);
  add('snow', snowMat);
  add('windows', winMat);
  add('dim', dimWin);
  glows.forEach((g) => group.add(g));
  ctx.villageGlows = glows;
  ctx.scene.add(group);
  ctx.village = group;
}
