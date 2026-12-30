// Ground decals: soft blue contact shadows and quiet warm light pools for the
// current sparse prop set, merged into three draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { poolTexture, shadowTexture } from './textures.js';
import { LAYOUT } from './layout.js';

export function buildDecals(ctx) {
  const g = new THREE.Group();
  g.name = 'decals';
  const shadowStrong = [];
  const shadowSoft = [];
  const pools = [];

  const quad = (x, z, w, h, rot, y) => {
    const gx = new THREE.PlaneGeometry(1, 1);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, rot)),
      new THREE.Vector3(w, h, 1),
    );
    const g2 = gx.toNonIndexed();
    g2.applyMatrix4(m);
    return g2;
  };
  const shadow = (x, z, w, h, strong, rot = 0, y = 0.018) => {
    (strong ? shadowStrong : shadowSoft).push(quad(x, z, w, h, rot, y));
  };
  const pool = (x, z, w, h, color, strength, y = 0.03) => {
    const gx = quad(x, z, w, h, 0, y);
    const c = new THREE.Color(color).multiplyScalar(strength);
    const n = gx.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
    gx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    pools.push(gx);
  };

  // ---- contact shadows ----
  shadow(0, 0, 5.8, 5.2, true, 0.3, 0.020);
  shadow(0.05, 0, 3.6, 3.3, true, 0.3, 0.022);
  shadow(LAYOUT.cabin[0], LAYOUT.cabin[1], 6.2, 5.6, true, 0.2, 0.019);
  shadow(LAYOUT.snowman[0], LAYOUT.snowman[1], 1.15, 1.0, true);
  shadow(LAYOUT.character[0], LAYOUT.character[1], 1.35, 1.1, true);
  shadow(LAYOUT.mailbox[0], LAYOUT.mailbox[1], 0.95, 0.85, true);
  shadow(LAYOUT.gingerbreadBakery[0], LAYOUT.gingerbreadBakery[1], 1.05, 0.92, true);
  shadow(LAYOUT.sign[0], LAYOUT.sign[1], 1.05, 0.8, true);
  shadow(LAYOUT.bench[0], LAYOUT.bench[1], 1.85, 1.05, true, -0.45, 0.018);
  shadow(LAYOUT.streetlamp[0], LAYOUT.streetlamp[1], 0.95, 0.85, true, 0, 0.018);
  // soft halos
  shadow(0, 0, 8.2, 7.4, false, 0.3, 0.016);
  shadow(LAYOUT.cabin[0], LAYOUT.cabin[1], 8.6, 7.6, false, 0.2, 0.016);
  shadow(LAYOUT.character[0], LAYOUT.character[1], 2.1, 1.7, false, 0, 0.017);
  shadow(LAYOUT.snowman[0], LAYOUT.snowman[1], 1.8, 1.5, false, 0, 0.017);
  shadow(LAYOUT.bench[0], LAYOUT.bench[1], 2.5, 1.65, false, -0.45, 0.016);
  shadow(LAYOUT.pond[0], LAYOUT.pond[1], 3.8, 2.7, false, -0.25, 0.013);

  const shadowMat = (op) => new THREE.MeshBasicMaterial({
    map: shadowTexture(), color: 0x06122c, transparent: true, opacity: op,
    depthWrite: false, blending: THREE.NormalBlending, toneMapped: true,
  });
  const s1 = new THREE.Mesh(mergeGeometries(shadowStrong, false), shadowMat(0.5));
  const s2 = new THREE.Mesh(mergeGeometries(shadowSoft, false), shadowMat(0.28));
  s1.renderOrder = 1; s2.renderOrder = 1;
  g.add(s1, s2);

  // ---- warm light pools (additive, brightness encoded in vertex colour) ----
  // The tree owns the brightest pool, centered symmetrically at (0, 0).
  pool(0, 0, 8.8, 8.8, 0xffa64c, 0.48, 0.028);
  pool(0, 0, 5.2, 5.2, 0xffc47c, 0.34, 0.031);
  pool(LAYOUT.mailbox[0], LAYOUT.mailbox[1] + 0.1, 1.5, 1.3, 0xffa64c, 0.24, 0.034);
  pool(LAYOUT.gingerbreadBakery[0] + 0.18, LAYOUT.gingerbreadBakery[1] + 0.1, 1.35, 1.15, 0xffb25e, 0.20, 0.033);
  pool(LAYOUT.sign[0] + 0.2, LAYOUT.sign[1] + 0.1, 1.4, 1.2, 0xffa64c, 0.16, 0.034);
  pool(LAYOUT.snowman[0], LAYOUT.snowman[1], 1.3, 1.1, 0xffb866, 0.10, 0.035);
  // cabin window + porch spill (local right/front of the cabin, scale 0.8)
  const [cx, cz] = LAYOUT.cabin;
  const ry = 0.98;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  const rx = Math.cos(ry), rz = -Math.sin(ry);
  pool(cx + fx * 2.75, cz + fz * 2.75, 3.8, 3.1, 0xffa64c, 0.42, 0.030);
  pool(cx + fx * 2.1 + rx * 1.2, cz + fz * 2.1 + rz * 1.2, 2.4, 2.0, 0xffb45e, 0.26, 0.031);
  pool(cx + fx * 2.1 - rx * 1.2, cz + fz * 2.1 - rz * 1.2, 2.4, 2.0, 0xffb45e, 0.26, 0.031);
  (ctx.pathLanternPos || []).forEach(([x, z]) => pool(x, z, 1.3, 1.15, 0xffa64c, 0.22, 0.033));
  if (ctx.streetlampLanternPos) {
    const [lx, lz] = ctx.streetlampLanternPos;
    pool(lx, lz, 3.8, 3.4, 0xffa94d, 0.34, 0.029);
    pool(lx, lz, 1.9, 1.7, 0xffcb82, 0.28, 0.032);
  }
  pool(LAYOUT.bench[0], LAYOUT.bench[1], 2.4, 1.9, 0xffb25e, 0.16, 0.030);

  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTexture(), vertexColors: true, transparent: true, opacity: 1,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: true,
  });
  const pMesh = new THREE.Mesh(mergeGeometries(pools, false), poolMat);
  pMesh.renderOrder = 2;
  g.add(pMesh);

  ctx.scene.add(g);
  ctx.decalGroup = g;
}
