// Far background: layered mountain ridges with snow-line gradients and three
// receding bands of irregular fir silhouettes. Colours derive from the live
// theme's horizon/fog, giving cool atmospheric depth behind the warm clearing.
import * as THREE from 'three';

function ridge(radius, amp, seed, ridgeBase = 0.5, jag = 1.0) {
  const N = 144;
  const pos = [];
  const col = [];
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    const h = ridgeBase + amp * (
      0.50 + 0.27 * Math.sin(a * 3.0 + seed) +
      0.18 * Math.sin(a * 7.0 + seed * 2.3) +
      0.11 * Math.abs(Math.sin(a * 13.0 + seed * 0.7)) * jag +
      0.06 * Math.abs(Math.sin(a * 27.0 + seed * 4.1)) * jag +
      0.035 * Math.sin(a * 53.0 + seed * 1.9) * jag);
    pos.push(x, -3, z, x, h, z);
    // haze at the foot, frost-blue highlight near crests
    col.push(0.62, 0.68, 0.84, 0.92, 0.96, 1.0);
    if (i < N) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -6;
  return m;
}

// A rag-edged spruce silhouette built from 5 drooping tiers (~100 tris).
function firSilhouetteGeometry() {
  const pos = [], col = [], idx = [];
  const TIERS = 5, SEG = 10;
  const push = (x, y, z, shade) => { pos.push(x, y, z); col.push(shade, shade, shade); return pos.length / 3 - 1; };
  const H = 1.0;
  for (let t = 0; t < TIERS; t++) {
    const f = t / (TIERS - 1);
    const yTop = 0.18 + f * 0.78;
    const yBot = 0.0 + f * 0.72;
    const rad = 0.36 * Math.pow(1 - f * 0.84, 1.0) + 0.045;
    const topC = push(0, yTop + 0.14 * (1 - f * 0.85), 0, 0.90 - f * 0.08);
    const ring = [];
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2 + t * 0.6;
      const jag = s % 2 === 0 ? 1.0 : 0.76;
      const rr = rad * jag * (0.9 + 0.18 * Math.sin(s * 2.7 + t * 1.9));
      const droop = s % 2 === 0 ? 0 : 0.055;
      ring.push(push(Math.cos(a) * rr, yBot - droop + (t % 2) * 0.02, Math.sin(a) * rr, 0.66 + f * 0.24));
    }
    for (let s = 0; s < SEG; s++) {
      const a = ring[s], b = ring[(s + 1) % SEG];
      idx.push(topC, a, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function forestBand(count, rMin, rMax, hMin, hMax, seed, skipSector = null) {
  const geo = firSilhouetteGeometry();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, count + 20);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let placed = 0;
  let guard = 0;
  while (placed < count && guard++ < count * 6) {
    // cluster centres + scattered singles -> natural forest rhythm, not a fence line
    let a = rnd() * Math.PI * 2;
    if (rnd() < 0.62) {
      const c = Math.floor(rnd() * 7) * (Math.PI * 2 / 7) + seed * 0.37;
      a = c + (rnd() - 0.5) * 0.55;
    }
    if (skipSector) {
      let da = Math.abs(a - skipSector[0]);
      if (da > Math.PI) da = Math.PI * 2 - da;
      if (da < skipSector[1] && rMin < 30) continue;
    }
    const r = rMin + Math.pow(rnd(), 0.8) * (rMax - rMin);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = hMin + rnd() * (hMax - hMin);
    const v = 0.82 + rnd() * 0.34;
    col.setRGB(v, v, v);
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
    dummy.scale.set(h * (0.52 + rnd() * 0.18), h, h * (0.52 + rnd() * 0.18));
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    mesh.setColorAt(placed, col);
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  return mesh;
}

/** Re-derive every silhouette colour from the live theme's horizon colours + day/night lift. */
export function updateBackdropTheme(ctx, skyLow, fog, brightness = 1, fogLift = 0) {
  const parts = ctx.backdropParts;
  if (!parts) return;
  const apply = (mat, mixSky, baseMul, liftMul) => {
    mat.color.copy(fog).lerp(skyLow, mixSky).multiplyScalar(baseMul * brightness);
    if (fogLift > 0) {
      mat.color.lerp(skyLow, Math.min(0.65, fogLift * liftMul));
    }
  };
  // far ridge sits in the horizon haze; the near ridge is darker and cooler
  apply(parts.farRidge.material, 0.66, 0.82, 0.85);
  apply(parts.midRidge.material, 0.42, 0.64, 0.65);
  apply(parts.nearRidge.material, 0.16, 0.50, 0.45);
  apply(parts.bands[0].material, 0.56, 0.50, 0.55);
  apply(parts.bands[1].material, 0.36, 0.40, 0.42);
  apply(parts.bands[2].material, 0.20, 0.32, 0.30);
}

export function buildBackdrop(ctx) {
  const g = new THREE.Group();
  g.name = 'backdrop';
  const farRidge = ridge(56, 6.2, 1.3, 1.2, 0.85);
  farRidge.renderOrder = -8;
  const midRidge = ridge(48, 4.2, 4.1, 0.8, 0.95);
  midRidge.renderOrder = -7;
  const nearRidge = ridge(40, 2.5, 7.7, 0.35, 1.0);
  nearRidge.renderOrder = -6;
  g.add(farRidge, midRidge, nearRidge);

  // village direction: along the opening camera's view ray into -x,-z
  const villageAngle = Math.atan2(-0.89, -0.46); // ~ -2.05 rad
  const b0 = forestBand(58, 40.5, 44.0, 5.4, 8.2, 101);
  const b1 = forestBand(66, 31.0, 36.0, 4.2, 6.6, 202, [villageAngle, 0.16]);
  const b2 = forestBand(72, 23.5, 28.5, 3.0, 5.0, 303, [villageAngle, 0.22]);
  g.add(b0, b1, b2);

  ctx.scene.add(g);
  ctx.backdrop = g;
  ctx.backdropParts = { farRidge, midRidge, nearRidge, bands: [b0, b1, b2] };
  updateBackdropTheme(ctx, new THREE.Color(0x1a4a7a), new THREE.Color(0x0a1836));
}
