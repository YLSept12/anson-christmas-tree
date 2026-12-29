// Mid-ground log cabin, kept as a warm anchor rather than a second hero:
// muted timber, thick snow roof, a few amber windows, a porch lantern and
// chimney smoke. Smaller and dimmer than the tree by design.
import * as THREE from 'three';
import { glowSprite, windowTexture, snowTexture, cabinLogTextures, logEndTexture, stoneMasonryTextures, roofShingleTextures } from './textures.js';
import { LAYOUT } from './layout.js';
import { GeoBucket, standard, physical, registerEnvMaterial } from './pbr.js';
import { loadGLB, disposeObjectGeometries } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';

// Subtle stripe-free powdery snow tangent-normal map for close-up roof drifts.
let _powderNormalTex = null;
export function clearCabinTextures() {
  if (_powderNormalTex) {
    _powderNormalTex.dispose();
    _powderNormalTex = null;
  }
}
function powderSnowNormalTexture() {
  if (_powderNormalTex) return _powderNormalTex;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const h = new Float32Array(S * S);
  const makeGrid = (n, seed) => {
    let s = seed >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const arr = new Float32Array(n * n);
    for (let i = 0; i < arr.length; i++) arr[i] = rnd();
    return (u, v) => {
      const x = ((u % 1) + 1) % 1 * n, y = ((v % 1) + 1) % 1 * n;
      const x0 = Math.floor(x), y0 = Math.floor(y);
      let fx = x - x0, fy = y - y0;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const xa = x0 % n, xb = (x0 + 1) % n, ya = y0 % n, yb = (y0 + 1) % n;
      return (arr[ya * n + xa] * (1 - fx) + arr[ya * n + xb] * fx) * (1 - fy)
           + (arr[yb * n + xa] * (1 - fx) + arr[yb * n + xb] * fx) * fy;
    };
  };
  const n1 = makeGrid(6, 311), n2 = makeGrid(14, 419), n3 = makeGrid(32, 521), n4 = makeGrid(64, 631);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      h[y * S + x] = n1(u, v) * 0.45 + n2(u, v) * 0.30 + n3(u, v) * 0.16 + n4(u, v) * 0.09;
    }
  }
  const str = 1.65;
  for (let y = 0; y < S; y++) {
    const y0 = ((y - 1 + S) % S) * S, y1 = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const x0 = (x - 1 + S) % S, x1 = (x + 1) % S;
      const dx = (h[y * S + x1] - h[y * S + x0]) * str;
      const dy = (h[y1 + x] - h[y0 + x]) * str;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      const i = (y * S + x) * 4;
      img.data[i] = (nx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  _powderNormalTex = tex;
  return tex;
}

function makeIcicleGeometry() {
  // Slender procedural fallback profile used only if t7-sculpted.glb fails to load.
  const pts = [
    new THREE.Vector2(0.0, 1.0),
    new THREE.Vector2(0.019, 0.96),
    new THREE.Vector2(0.015, 0.78),
    new THREE.Vector2(0.013, 0.60),
    new THREE.Vector2(0.009, 0.36),
    new THREE.Vector2(0.005, 0.16),
    new THREE.Vector2(0.0, 0.0),
  ];
  const geo = new THREE.LatheGeometry(pts, 6);
  geo.translate(0, -1.0, 0);
  geo.computeVertexNormals();
  return geo;
}

// Transparent high-reflection Fresnel ice crystal shader.
// Center stays clear so timber logs & warm amber windows shine through,
// while grazing edges & melt ripples catch sharp cool moonlight and warm window glints.
function createIceMaterial({ useVertexColor = false } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    vertexColors: useVertexColor,
    uniforms: {
      uUseAttr: { value: useVertexColor ? 1.0 : 0.0 },
      uMoonDir: { value: new THREE.Vector3(-0.52, 0.68, -0.45).normalize() },
      uKeyDir: { value: new THREE.Vector3(0.42, 0.34, 0.84).normalize() },
      uIceCore: { value: new THREE.Color(0x9bc7ef) },
      uIceRim: { value: new THREE.Color(0xdcf1ff) },
      uWarmGlow: { value: new THREE.Color(0xffbe6b) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying vec3 vIceMeta;
      uniform float uUseAttr;
      void main() {
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          mat3 nMat = mat3(modelMatrix) * mat3(instanceMatrix);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          mat3 nMat = mat3(modelMatrix);
        #endif
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(nMat * normal);
        #ifdef USE_COLOR
          vIceMeta = color;
        #else
          vIceMeta = vec3(0.18, 0.35, 0.55);
        #endif
        if (uUseAttr < 0.5) vIceMeta = vec3(0.16, 0.35, 0.55);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      varying vec3 vIceMeta;
      uniform vec3 uMoonDir;
      uniform vec3 uKeyDir;
      uniform vec3 uIceCore;
      uniform vec3 uIceRim;
      uniform vec3 uWarmGlow;
      void main() {
        vec3 N = normalize(vWorldNorm);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float rootFrost = vIceMeta.r;
        float warmProx = vIceMeta.g;
        float shimmer = vIceMeta.b;

        // Sharp Fresnel edge highlight makes every irregular ripple & ridge gleam.
        float fresnel = pow(1.0 - ndv, 2.55);
        float innerRim = pow(1.0 - ndv, 1.45);

        // Dual light crisp specular highlights (cool moon + warm lantern/tree key).
        vec3 hMoon = normalize(uMoonDir + V);
        vec3 hKey = normalize(uKeyDir + V);
        float specMoon = pow(max(dot(N, hMoon), 0.0), 64.0) * 1.15
                       + pow(max(dot(N, hMoon), 0.0), 16.0) * 0.24;
        float specKey = pow(max(dot(N, hKey), 0.0), 52.0) * 0.95
                      + pow(max(dot(N, hKey), 0.0), 14.0) * 0.18;

        // Simulated vertical glass refraction caustic streak along curved fluting.
        float caustic = pow(max(0.0, 1.0 - abs(dot(N, normalize(V + vec3(0.18, 0.05, 0.0))))), 3.6);
        float warmRefract = warmProx * (0.30 + 0.70 * innerRim) * (0.55 + 0.45 * shimmer);

        vec3 baseCol = mix(uIceCore * 0.55, uIceRim, fresnel * 0.85 + rootFrost * 0.28);
        baseCol += uIceRim * (specMoon * 1.25 + caustic * 0.42);
        baseCol += mix(uIceRim, uWarmGlow, 0.65) * (specKey * 0.95);
        baseCol += uWarmGlow * warmRefract * 0.44;

        // Clear center (~0.15-0.23) so logs & warm window light show through;
        // crisp bright alpha along grazing contours, specular glints, and snowy root seam.
        float alpha = 0.14 + fresnel * 0.62 + rootFrost * 0.24
                    + clamp(specMoon * 0.55 + specKey * 0.45 + caustic * 0.22, 0.0, 0.65);
        alpha = clamp(alpha, 0.0, 0.90);

        gl_FragColor = vec4(baseCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function populateIcicles(mesh, count, seedStart, sampler, minLen, maxLen, widthMin, widthMax, clusterFreq, skipXAbs = 0) {
  const dummy = new THREE.Object3D();
  let seed = seedStart >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const validUs = [];
  if (skipXAbs > 0) {
    // Sample outside the porch overhang so main-eave icicles never poke through porch snow.
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const p = sampler(u);
      if (p && Math.abs(p[0]) >= skipXAbs) validUs.push(u);
    }
  }
  for (let i = 0; i < count; i++) {
    let u;
    if (validUs.length >= 2) {
      const k = Math.min(validUs.length - 1, Math.floor((i / Math.max(1, count - 1)) * (validUs.length - 1)));
      u = THREE.MathUtils.clamp(validUs[k] + (rnd() - 0.5) * 0.012, 0.01, 0.99);
    } else {
      const baseU = count === 1 ? 0.5 : i / (count - 1);
      u = THREE.MathUtils.clamp(baseU + (rnd() - 0.5) * (0.45 / Math.max(1, count)), 0.01, 0.99);
    }
    const p = sampler(u);
    if (!p) continue;
    if (skipXAbs > 0 && Math.abs(p[0]) < skipXAbs) {
      dummy.scale.setScalar(0.0001);
      dummy.position.set(p[0], p[1], p[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      continue;
    }
    // Natural drip clustering: wave envelope produces long icicle clusters flanked by short drops.
    const cluster = 0.5 + 0.5 * Math.sin(u * Math.PI * clusterFreq + 0.65);
    const len = minLen + (maxLen - minLen) * (0.28 + 0.72 * cluster * (0.65 + rnd() * 0.55));
    const w = widthMin + (widthMax - widthMin) * (0.45 + 0.55 * (len - minLen) / Math.max(0.01, maxLen - minLen));
    dummy.position.set(p[0], p[1] + 0.025, p[2]);
    dummy.rotation.set(0, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.045);
    dummy.scale.set(w, len, w);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

export function buildCabin(ctx) {
  const cabin = new THREE.Group();
  cabin.name = 'cabin';
  const W = 3.9, D = 3.1, wallH = 2.2;

  const snowMap = snowTexture();
  const snowNormal = powderSnowNormalTexture();
  const logTex = cabinLogTextures();
  const logEndTex = logEndTexture();
  const stoneTex = stoneMasonryTextures();
  const shingleTex = roofShingleTextures();
  const wood = standard({
    color: 0xb88f6c, map: logTex.map, normalMap: logTex.normalMap,
    normalScale: new THREE.Vector2(0.62, 0.62), roughness: 0.86, envMapIntensity: 0.24,
  });
  const woodLight = standard({
    color: 0xca9f78, map: logTex.map, normalMap: logTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.84, envMapIntensity: 0.26,
  });
  const logEndMat = standard({ color: 0xc8a278, map: logEndTex, roughness: 0.88, envMapIntensity: 0.20 });
  const woodDark = standard({ color: 0x453022, roughness: 0.86, envMapIntensity: 0.22 });
  const snowMat = physical({
    color: 0xcbd8e8, map: snowMap, normalMap: snowNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.88, metalness: 0, envMapIntensity: 0.28,
    sheen: 0.28, sheenColor: new THREE.Color(0xdbe8fb), sheenRoughness: 0.82,
  });
  const roofSnowMat = physical({
    color: 0xc2d0e2, map: snowMap, normalMap: snowNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.90, metalness: 0, envMapIntensity: 0.26,
    sheen: 0.32, sheenColor: new THREE.Color(0xdce8fa), sheenRoughness: 0.84,
  });
  // Separate vertex-color variants for Blender-sculpted snow so fallback meshes stay lit.
  const sculptedSnowMat = snowMat.clone();
  sculptedSnowMat.vertexColors = true;
  const sculptedRoofSnowMat = roofSnowMat.clone();
  sculptedRoofSnowMat.vertexColors = true;
  const stoneMat = standard({
    color: 0xd4dae5, map: stoneTex.map, normalMap: stoneTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.90, envMapIntensity: 0.20,
  });
  const sootMat = standard({ color: 0x101116, roughness: 0.98, metalness: 0, envMapIntensity: 0.05 });
  const roofMat = standard({
    color: 0x9a5a52, map: shingleTex.map, normalMap: shingleTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.88, envMapIntensity: 0.20,
  });
  const goldMat = physical({ color: 0xc6a05c, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.3 });
  const d = ctx.quality === 'saver' ? 1 : 2;

  // ---------- foundation + stacked log walls (merged per material) ----------
  const bucket = new GeoBucket();
  bucket.add(stoneMat, new THREE.BoxGeometry(W + 0.24, 0.34, D + 0.24), { pos: [0, 0.13, 0] });
  const rows = 9;
  const endCapGeo = new THREE.CircleGeometry(0.104, 10);
  for (let i = 0; i < rows; i++) {
    const y = 0.4 + i * 0.205;
    const mat = i % 2 ? wood : woodLight;
    const geoFB = new THREE.CylinderGeometry(0.105, 0.105, W + 0.46, 10);
    const geoSide = new THREE.CylinderGeometry(0.105, 0.105, D + 0.42, 10);
    for (const z of [D / 2, -D / 2]) {
      bucket.add(mat, geoFB, { pos: [0, y, z], rot: [0, 0, Math.PI / 2] });
      // Cross-notched log end caps with annual growth rings
      bucket.add(logEndMat, endCapGeo, { pos: [W / 2 + 0.232, y, z], rot: [0, Math.PI / 2, 0] });
      bucket.add(logEndMat, endCapGeo, { pos: [-W / 2 - 0.232, y, z], rot: [0, -Math.PI / 2, 0] });
    }
    for (const x of [W / 2, -W / 2]) {
      bucket.add(mat, geoSide, { pos: [x, y + 0.1, 0], rot: [Math.PI / 2, 0, 0] });
      bucket.add(logEndMat, endCapGeo, { pos: [x, y + 0.1, D / 2 + 0.212] });
      bucket.add(logEndMat, endCapGeo, { pos: [x, y + 0.1, -D / 2 - 0.212], rot: [0, Math.PI, 0] });
    }
  }
  for (const [x, z] of [[W / 2, D / 2], [-W / 2, D / 2], [W / 2, -D / 2], [-W / 2, -D / 2]]) {
    bucket.add(woodDark, new THREE.CylinderGeometry(0.135, 0.145, wallH, 10), { pos: [x, wallH / 2 + 0.2, z] });
  }
  // gables at both ends, meeting the roof slabs cleanly with horizontal tie-beams,
  // dark timber bargeboards and three exposed ridge/mid-slope purlins
  const ridgeY = wallH + 1.42, eaveY = wallH + 0.18, eaveZ = D / 2 + 0.58;
  const slope = Math.hypot(eaveZ, ridgeY - eaveY);
  const roofAngle = Math.atan2(ridgeY - eaveY, eaveZ);
  const roofHalfX = (W + 0.9) / 2;

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-D / 2, -0.08);
  gableShape.lineTo(-D / 2, 0.42);
  gableShape.lineTo(0, 1.34);
  gableShape.lineTo(D / 2, 0.42);
  gableShape.lineTo(D / 2, -0.08);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.16, bevelEnabled: false });
  for (const x of [W / 2 - 0.08, -W / 2 - 0.08]) {
    bucket.add(woodLight, gableGeo, { pos: [x, wallH + 0.1, 0], rot: [0, Math.PI / 2, 0] });
  }
  const tieBeamGeo = new THREE.BoxGeometry(0.18, 0.14, D + 0.34);
  for (const sX of [-1, 1]) {
    bucket.add(woodDark, tieBeamGeo, { pos: [sX * (W / 2 + 0.02), wallH + 0.12, 0] });
  }

  // Dark timber bargeboards framing the left/right roof overhangs beneath the snow blanket
  const bargeH = 0.185, bargeThick = 0.085;
  const bargeExtraRidge = 0.032, bargeExtraEave = 0.10;
  const bargeLen = slope + bargeExtraRidge + bargeExtraEave;
  const bargeGeo = new THREE.BoxGeometry(bargeThick, bargeH, bargeLen);
  const cosRoof = Math.cos(roofAngle), sinRoof = Math.sin(roofAngle);
  const bargeDyLocal = -(bargeH / 2 - 0.055);
  const bargeDzShift = (bargeExtraEave - bargeExtraRidge) / 2;
  for (const s of [1, -1]) {
    const a = s * roofAngle;
    const dzLocal = s * bargeDzShift;
    const by = (ridgeY + eaveY) / 2 + bargeDyLocal * cosRoof - dzLocal * Math.sin(a);
    const bz = (s * eaveZ) / 2 + bargeDyLocal * Math.sin(a) + dzLocal * cosRoof;
    for (const sX of [-1, 1]) {
      bucket.add(woodDark, bargeGeo, { pos: [sX * (roofHalfX - 0.015), by, bz], rot: [a, 0, 0] });
    }
  }

  // Exposed ridge and mid-slope log purlins with growth-ring end caps
  const purlinLen = W + 1.24;
  const purlinHalfX = purlinLen / 2;
  const purlinGeo = new THREE.CylinderGeometry(0.095, 0.095, purlinLen, 10);
  const purlinCapGeo = new THREE.CircleGeometry(0.094, 10);
  const slabBotAt = (az) => ridgeY - (az / eaveZ) * (ridgeY - eaveY) - 0.055 / cosRoof;
  const midPurlinZ = eaveZ * 0.5;
  for (const [py, pz] of [
    [slabBotAt(0) - 0.092, 0],
    [slabBotAt(midPurlinZ) - 0.092, midPurlinZ],
    [slabBotAt(midPurlinZ) - 0.092, -midPurlinZ],
  ]) {
    bucket.add(woodDark, purlinGeo, { pos: [0, py, pz], rot: [0, 0, Math.PI / 2] });
    bucket.add(logEndMat, purlinCapGeo, { pos: [purlinHalfX + 0.002, py, pz], rot: [0, Math.PI / 2, 0] });
    bucket.add(logEndMat, purlinCapGeo, { pos: [-purlinHalfX - 0.002, py, pz], rot: [0, -Math.PI / 2, 0] });
  }
  bucket.build(cabin, { castShadow: false, receiveShadow: false });

  // ---------- pitched roof + snow blanket (procedural fallback, swapped with Blender) ----------
  const fallbackSnow = new THREE.Group();
  fallbackSnow.name = 'cabin-snow-fallback';
  cabin.add(fallbackSnow);

  for (const s of [1, -1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.9, 0.11, slope + 0.16), roofMat);
    slab.position.set(0, (ridgeY + eaveY) / 2, s * eaveZ / 2);
    slab.rotation.x = s * roofAngle;
    cabin.add(slab);
  }
  {
    const midY = (ridgeY + eaveY) / 2;
    const zEdge = eaveZ + 0.14, yEdge = eaveY + 0.16;
    const shape = new THREE.Shape();
    shape.moveTo(-zEdge, yEdge);
    shape.quadraticCurveTo(-eaveZ * 0.48, midY + 0.42, 0, ridgeY + 0.38);
    shape.quadraticCurveTo(eaveZ * 0.48, midY + 0.42, zEdge, yEdge);
    shape.quadraticCurveTo(zEdge + 0.05, eaveY + 0.02, eaveZ + 0.02, eaveY);
    shape.lineTo(0, ridgeY + 0.03);
    shape.lineTo(-eaveZ - 0.02, eaveY);
    shape.quadraticCurveTo(-zEdge - 0.05, eaveY + 0.02, -zEdge, yEdge);
    shape.closePath();
    const snowGeo = new THREE.ExtrudeGeometry(shape, {
      depth: W + 0.94, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05,
      bevelSegments: 2, curveSegments: 8,
    });
    snowGeo.computeBoundingBox();
    const bb = snowGeo.boundingBox;
    snowGeo.translate(0, 0, -(bb.min.z + bb.max.z) / 2);
    const blanket = new THREE.Mesh(snowGeo, roofSnowMat);
    blanket.name = 'cabin-snow-roof';
    blanket.rotation.y = Math.PI / 2;
    fallbackSnow.add(blanket);
  }

  // Slender transparent Fresnel ice crystal icicles (procedural fallback swapped
  // for Blender-sculpted irregular clusters when t7-sculpted.glb finishes loading).
  const iceFallbackMat = createIceMaterial({ useVertexColor: false });
  const iceSculptedMat = createIceMaterial({ useVertexColor: true });
  const icicleGeo = makeIcicleGeometry();
  const icCount = d === 1 ? 10 : 18;
  const icicles = new THREE.InstancedMesh(icicleGeo, iceFallbackMat, icCount);
  icicles.name = 'cabin-icicles-main';
  icicles.renderOrder = 3;
  populateIcicles(
    icicles, icCount, 0x1c1c1e,
    (u) => [-W / 2 - 0.34 + u * (W + 0.68), eaveY + 0.04, eaveZ + 0.14],
    0.06, 0.38, 0.72, 1.15, 4.6, 1.06,
  );
  cabin.add(icicles);

  const porchIcCount = d === 1 ? 6 : 12;
  const porchIcicles = new THREE.InstancedMesh(icicleGeo, iceFallbackMat, porchIcCount);
  porchIcicles.name = 'cabin-icicles-porch';
  porchIcicles.renderOrder = 3;
  populateIcicles(
    porchIcicles, porchIcCount, 0x2c4f6e,
    (u) => [-0.88 + u * 1.76, 2.09, D / 2 + 0.87],
    0.05, 0.25, 0.65, 1.05, 3.2,
  );
  cabin.add(porchIcicles);

  // ---------- warm windows (the main amber accent outside the tree) ----------
  ctx.cabinWindowMats = [];
  ctx.cabinGlows = [];
  const winTex = windowTexture();
  const makeWindow = (w, h) => {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.09), woodDark);
    g.add(frame);
    const paneMat = new THREE.MeshBasicMaterial({ map: winTex, color: 0xffffff });
    paneMat.userData.baseColor = [1.02, 0.84, 0.58];
    ctx.cabinWindowMats.push(paneMat);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paneMat);
    pane.position.z = 0.06;
    g.add(pane);
    const barV = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, 0.04), woodDark);
    barV.position.z = 0.075; g.add(barV);
    const barH = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.04), woodDark);
    barH.position.z = 0.075; g.add(barH);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.085, 0.2), snowMat);
    sill.position.set(0, -h / 2 - 0.12, 0.06);
    sill.name = 'window-sill-fallback';
    g.add(sill);
    g.userData.sillFallback = sill;
    const glow = glowSprite(0xffb964, 1.25, 0.13);
    glow.userData.baseOpacity = 0.13;
    glow.position.z = 0.3;
    g.add(glow);
    ctx.cabinGlows.push(glow);
    g.userData.fallbackParts = [frame, barV, barH];
    return g;
  };
  const sillFallbacks = [];
  const winGroups = [];
  for (const x of [-1.15, 1.15]) {
    const win = makeWindow(0.7, 0.86);
    win.position.set(x, 1.45, D / 2 + 0.135);
    cabin.add(win);
    winGroups.push({ group: win, kind: 'front' });
    if (win.userData.sillFallback) sillFallbacks.push({ parent: win, mesh: win.userData.sillFallback });
  }
  const sideWin = makeWindow(0.62, 0.76);
  sideWin.rotation.y = Math.PI / 2;
  sideWin.position.set(W / 2 + 0.135, 1.45, -0.25);
  cabin.add(sideWin);
  winGroups.push({ group: sideWin, kind: 'side' });
  if (sideWin.userData.sillFallback) sillFallbacks.push({ parent: sideWin, mesh: sideWin.userData.sillFallback });

  // ---------- door + wreath + snow-laden porch ----------
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.72, 0.09),
    standard({ color: 0x75252b, roughness: 0.62, envMapIntensity: 0.25 }));
  door.position.set(0, 1.1, D / 2 + 0.135);
  cabin.add(door);
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.86, 0.06), woodDark);
  doorFrame.position.set(0, 1.14, D / 2 + 0.095);
  cabin.add(doorFrame);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), goldMat);
  knob.position.set(0.28, 1.06, D / 2 + 0.21);
  cabin.add(knob);

  const wreath = new THREE.Group();
  const wreathMat = standard({ color: 0x2c513a, roughness: 0.82, envMapIntensity: 0.2 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.07, 8, 22), wreathMat);
  ring.scale.z = 0.8;
  wreath.add(ring);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const sprig = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.17, 5), wreathMat);
    sprig.position.set(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0.02);
    sprig.rotation.z = a + Math.PI / 2;
    wreath.add(sprig);
  }
  const berryMat = physical({ color: 0x9e2229, roughness: 0.24, clearcoat: 0.6, envMapIntensity: 1.0 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.25;
    const berry = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), berryMat);
    berry.position.set(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.09);
    wreath.add(berry);
  }
  const bowMat = physical({ color: 0x8f232b, roughness: 0.5, sheen: 0.5, sheenRoughness: 0.5, envMapIntensity: 0.7 });
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 4), bowMat);
    wing.rotation.z = s * 1.9;
    wing.position.set(s * 0.075, -0.24, 0.07);
    wreath.add(wing);
  }
  wreath.position.set(0, 1.56, D / 2 + 0.22);
  cabin.add(wreath);

  const step = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.5), stoneMat);
  step.position.set(0, 0.08, D / 2 + 0.4);
  cabin.add(step);
  const stepSnow = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.46), snowMat);
  stepSnow.position.set(0, 0.17, D / 2 + 0.4);
  cabin.add(stepSnow);
  for (const x of [-0.76, 0.76]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.08, 8), woodDark);
    post.position.set(x, 1.08, D / 2 + 0.7);
    cabin.add(post);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), snowMat);
    cap.scale.y = 0.6;
    cap.position.set(x, 2.15, D / 2 + 0.7);
    cabin.add(cap);
  }
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.085, 0.92), roofMat);
  porchRoof.position.set(0, 2.18, D / 2 + 0.4);
  porchRoof.rotation.x = 0.2;
  cabin.add(porchRoof);
  const porchSnow = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.11, 0.88), snowMat);
  porchSnow.position.set(0, 2.28, D / 2 + 0.38);
  porchSnow.rotation.x = 0.2;
  fallbackSnow.add(porchSnow);

  // hanging porch lantern (pivot at the top for the swing animation)
  const lantern = new THREE.Group();
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.26, 6), woodDark);
  chain.position.y = 0.13;
  lantern.add(chain);
  const lampCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  lampCoreMat.userData.baseColor = [1.15, 0.76, 0.38];
  ctx.cabinWindowMats.push(lampCoreMat);
  const lampCore = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), lampCoreMat);
  lampCore.position.y = -0.08;
  lantern.add(lampCore);
  const lampCap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.1, 8), woodDark);
  lampCap.position.y = 0.02;
  lantern.add(lampCap);
  const lampGlow = glowSprite(0xffb866, 1.15, 0.3);
  lampGlow.position.y = -0.08;
  lantern.add(lampGlow);
  lantern.position.set(0.55, 2.04, D / 2 + 0.68);
  cabin.add(lantern);
  ctx.porchLantern = lantern;
  ctx.porchLampCoreMat = lampCoreMat;
  ctx.porchLampGlow = lampGlow;
  ctx.cabinDoorFlashUntil = 0;
  ctx.cabinWindowFlashUntil = 0;

  // ---------- chimney + dark recessed flue + snow ring ----------
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.35, 0.48), stoneMat);
  chimney.position.set(1.15, ridgeY - 0.22, -0.38);
  cabin.add(chimney);
  const flue = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.28), sootMat);
  flue.position.set(1.15, ridgeY + 0.435, -0.38);
  flue.name = 'chimney-flue';
  cabin.add(flue);
  const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.62), snowMat);
  chimCap.position.set(1.15, ridgeY + 0.52, -0.38);
  fallbackSnow.add(chimCap);
  ctx.chimneyLocal = new THREE.Vector3(1.15, ridgeY + 0.64, -0.38);
  // Small chimney-top tap target (never expands over the cabin body so cabin-hit stays intact)
  const chimneyHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.48, 8, 6),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  chimneyHit.position.set(1.15, ridgeY + 0.56, -0.38);
  chimneyHit.name = 'chimney-hit';
  cabin.add(chimneyHit);
  ctx.chimneyHit = chimneyHit;
  ctx.chimneyEmberUntil = 0;

  // ---------- woodpile against the side wall ----------
  const pileGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.8, 8);
  for (let r = 0; r < 3; r++) {
    const count = r === 2 ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const log = new THREE.Mesh(pileGeo, r % 2 ? wood : woodLight);
      log.rotation.x = Math.PI / 2;
      log.position.set(-W / 2 - 0.12, 0.1 + r * 0.17, -0.55 + (i - (count - 1) / 2) * 0.21);
      cabin.add(log);
    }
  }
  const pileSnow = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), snowMat);
  pileSnow.scale.set(0.55, 0.3, 0.95);
  pileSnow.position.set(-W / 2 - 0.12, 0.57, -0.55);
  cabin.add(pileSnow);

  // Enlarged invisible tap zones for cabin door and warm windows.
  // Each protrudes slightly past cabin-hit on its outward wall so front/side taps
  // pick the door or window directly while staying clear of chimney-hit, mailbox-hit, and the tree.
  const invisibleHitMat = new THREE.MeshBasicMaterial({ visible: false });
  const cabinDoorHit = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.08, 0.90), invisibleHitMat);
  cabinDoorHit.position.set(0, 1.12, D / 2 + 0.47);
  cabinDoorHit.name = 'cabin-door-hit';
  cabin.add(cabinDoorHit);
  ctx.cabinDoorHit = cabinDoorHit;

  const winHitFrontGeo = new THREE.BoxGeometry(1.06, 1.24, 0.96);
  const winHitSideGeo = new THREE.BoxGeometry(0.76, 1.18, 1.04);
  ctx.cabinWindowHits = [];
  for (const x of [-1.18, 1.18]) {
    const wh = new THREE.Mesh(winHitFrontGeo, invisibleHitMat);
    wh.position.set(x, 1.45, D / 2 + 0.43);
    wh.name = 'cabin-window-hit';
    cabin.add(wh);
    ctx.cabinWindowHits.push(wh);
  }
  const sideWinHit = new THREE.Mesh(winHitSideGeo, invisibleHitMat);
  sideWinHit.position.set(W / 2 + 0.15, 1.45, -0.25);
  sideWinHit.name = 'cabin-window-hit';
  cabin.add(sideWinHit);
  ctx.cabinWindowHits.push(sideWinHit);

  // generous invisible tap target (opens the cabin door / password sheet)
  const cabinHit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, wallH + 2.1, D + 1.2),
    invisibleHitMat);
  cabinHit.position.set(0, (wallH + 2.1) / 2, 0.25);
  cabinHit.name = 'cabin-hit';
  cabin.add(cabinHit);
  ctx.cabinHit = cabinHit;

  cabin.position.set(LAYOUT.cabin[0], 0, LAYOUT.cabin[1]);
  cabin.rotation.y = 0.98;
  cabin.scale.setScalar(0.8);
  ctx.cabin = cabin;
  ctx.scene.add(cabin);

  // soft chimney smoke puffs
  const smokeCount = ctx.quality === 'high' ? 11 : ctx.quality === 'balanced' ? 7 : 4;
  ctx.smoke = [];
  for (let i = 0; i < smokeCount; i++) {
    const s = glowSprite(0x8fa0bc, 1, 0);
    s.material.blending = THREE.NormalBlending;
    ctx.scene.add(s);
    ctx.smoke.push({ sprite: s, phase: i / smokeCount });
  }

  // Pooled melt-water droplets under front eave / porch icicles (active only in 'calm' weather)
  const dripOrigins = [
    [-1.48, eaveY - 0.16, eaveZ + 0.14],
    [1.36, eaveY - 0.18, eaveZ + 0.14],
    [-0.48, 1.94, D / 2 + 0.87],
    [0.44, 1.92, D / 2 + 0.87],
  ];
  const dripCount = ctx.quality === 'saver' ? 2 : 4;
  const dripGeo = new THREE.SphereGeometry(0.022, 6, 5);
  const dripMat = new THREE.MeshBasicMaterial({
    color: 0xdcf1ff,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  ctx.icicleDrips = [];
  for (let i = 0; i < dripCount; i++) {
    const [dx, dy, dz] = dripOrigins[i];
    const drop = new THREE.Mesh(dripGeo, dripMat);
    drop.name = `icicle-drip-${i}`;
    drop.position.set(dx, dy, dz);
    drop.scale.set(0.75, 1.45, 0.75);
    drop.visible = false;
    drop.renderOrder = 4;
    cabin.add(drop);
    ctx.icicleDrips.push({
      mesh: drop,
      ox: dx,
      oy: dy,
      oz: dz,
      active: false,
      age: 0,
      cooldown: 1.2 + i * 2.1,
      seed: i * 1.73 + 0.5,
    });
  }

  // Asynchronously swap procedural cabin snow and icicles for the Blender-sculpted GLB.
  ctx.cabinSnowAssetLoaded = false;
  loadGLB(ASSET_URLS.t7Sculpted).then((gltf) => {
    if (!gltf || !gltf.scene || ctx.disposed || !ctx.cabin) return;

    const snowParts = [
      { name: 'main-roof-snow', material: 'roofSnow' },
      { name: 'porch-snow', material: 'snow' },
      { name: 'chimney-snow', material: 'snow' },
      { name: 'sill-snow', material: 'snow' },
      { name: 'cabin-icicles', material: 'ice' },
    ];
    const snowGroup = new THREE.Group();
    snowGroup.name = 'cabin-snow-sculpted';
    let built = 0;
    let hasSculptedIcicles = false;
    let hasSculptedRoofSnow = false;
    for (const part of snowParts) {
      const src = gltf.scene.getObjectByName(part.name);
      if (!src || !src.isMesh || !src.geometry) continue;
      // Clone geometry so scene.dispose() never mutates the shared _glbCache scene.
      const geo = src.geometry.clone();
      const hasCol = !!geo.getAttribute('color');
      let mat;
      if (part.material === 'ice') {
        mat = hasCol ? iceSculptedMat : iceFallbackMat;
      } else if (part.material === 'roofSnow') {
        mat = hasCol ? sculptedRoofSnowMat : roofSnowMat;
        if (hasCol) hasSculptedRoofSnow = true;
      } else {
        mat = hasCol ? sculptedSnowMat : snowMat;
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = part.name === 'main-roof-snow' ? 'cabin-snow-roof' : `cabin-${part.name}`;
      if (part.material === 'ice') {
        mesh.renderOrder = 3;
        hasSculptedIcicles = true;
      }
      snowGroup.add(mesh);
      built++;
    }
    if (!built) {
      disposeObjectGeometries(snowGroup);
      return;
    }

    cabin.remove(fallbackSnow);
    disposeObjectGeometries(fallbackSnow);
    if (hasSculptedRoofSnow) roofSnowMat.dispose();
    for (const item of sillFallbacks) {
      item.parent.remove(item.mesh);
      if (item.mesh.geometry) item.mesh.geometry.dispose();
    }
    cabin.add(snowGroup);

    if (hasSculptedIcicles) {
      cabin.remove(icicles);
      cabin.remove(porchIcicles);
      icicleGeo.dispose();
      iceFallbackMat.dispose();
    }
    ctx.cabinSnowAssetLoaded = true;
  });

  // Asynchronously upgrade cabin door, wreath, louvered window frames & wrought-iron
  // porch lantern from the shared clearing-props GLB bundle.
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.cabin) return;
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
          o.material.envMapIntensity = o.material.metalness > 0.5 ? 0.85 : 0.24;
          o.material.needsUpdate = true;
          registerEnvMaterial(o.material);
        }
      });
      return c;
    };

    const gDoor = gltf.scene.getObjectByName('CabinDoor');
    if (gDoor) {
      const nextDoor = prep(gDoor);
      nextDoor.position.set(0, 1.1, D / 2 + 0.135);
      cabin.remove(door, doorFrame, knob);
      disposeObjectGeometries([door, doorFrame, knob]);
      cabin.add(nextDoor);
    }

    const gWreath = gltf.scene.getObjectByName('CabinWreath');
    if (gWreath) {
      const nextWreath = prep(gWreath);
      nextWreath.position.set(0, 1.52, D / 2 + 0.215);
      cabin.remove(wreath);
      disposeObjectGeometries(wreath);
      cabin.add(nextWreath);
    }

    const gWinF = gltf.scene.getObjectByName('CabinWindowFront');
    const gWinS = gltf.scene.getObjectByName('CabinWindowSide');
    for (const entry of winGroups) {
      const src = entry.kind === 'front' ? gWinF : gWinS;
      if (!src) continue;
      const parts = entry.group.userData.fallbackParts || [];
      parts.forEach((p) => { entry.group.remove(p); disposeObjectGeometries(p); });
      entry.group.add(prep(src));
    }

    const gLantern = gltf.scene.getObjectByName('CabinPorchLantern');
    if (gLantern) {
      lantern.remove(chain, lampCap);
      disposeObjectGeometries([chain, lampCap]);
      lantern.add(prep(gLantern));
    }
    ctx.cabinPropsAssetLoaded = true;
  });
}

/**
 * Updates pooled icicle melt droplets (zero per-frame allocations).
 * Only spawns new droplets when dripRate > 0.1 (calm / snow-stop weather).
 */
export function updateIcicleDrips(ctx, dt, dripRate) {
  const drips = ctx.icicleDrips;
  if (!drips || !drips.length) return;
  const allowSpawn = dripRate > 0.1;
  const saverSlow = ctx.quality === 'saver' ? 1.55 : 1.0;

  for (let i = 0; i < drips.length; i++) {
    const d = drips[i];
    if (!d.active) {
      if (!allowSpawn) {
        if (d.mesh.visible) d.mesh.visible = false;
        continue;
      }
      d.cooldown -= dt * dripRate;
      if (d.cooldown <= 0) {
        d.active = true;
        d.age = 0;
        d.mesh.position.set(d.ox, d.oy, d.oz);
        d.mesh.scale.set(0.35, 0.55, 0.35);
        d.mesh.visible = true;
      }
      continue;
    }

    d.age += dt;
    if (d.age < 0.34) {
      // Swell gently at the icicle tip before detaching
      const g = d.age / 0.34;
      const sx = 0.4 + g * 0.42;
      const sy = 0.65 + g * 0.95;
      d.mesh.position.set(d.ox, d.oy - g * 0.035, d.oz);
      d.mesh.scale.set(sx, sy, sx);
    } else {
      const fallT = d.age - 0.34;
      const y = d.oy - 0.035 - 0.5 * 5.6 * fallT * fallT;
      if (y <= 0.08) {
        d.active = false;
        d.mesh.visible = false;
        d.seed = (d.seed * 3.17 + 1.13) % 7.0;
        d.cooldown = (3.4 + d.seed * 0.75) * saverSlow;
      } else {
        d.mesh.position.set(d.ox, y, d.oz);
        d.mesh.scale.set(0.65, 1.85, 0.65);
      }
    }
  }
}
