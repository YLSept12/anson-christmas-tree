// Far background: layered mountain ridges with snow-line gradients and three
// receding bands of ProcThreeTree snow-laden spruces (SpruceFar + mid-ground
// SpruceTall accents) lit by live scene lights and continuous FogExp2 so near,
// mid and far trees share one unified winter visual language.
import * as THREE from 'three';
import { loadGLB } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';

// Exact match to rolling snow elevation in ground.js so every distant spruce
// roots cleanly on hillside slopes instead of floating or sinking.
function groundYAt(x, z) {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, 9.5, 23);
  const hills = (Math.sin(x * 0.15 + 1.3) * Math.cos(z * 0.13) * 1.15 +
    Math.sin(x * 0.08 - z * 0.10 + 0.8) * 0.85 + Math.cos(x * 0.27 + z * 0.23) * 0.32) * k;
  const inner = 1 - THREE.MathUtils.smoothstep(r, 6.5, 11);
  const gentle = (Math.sin(x * 1.3 + 0.4) * Math.cos(z * 1.15) * 0.022 +
    Math.sin(x * 2.1 - z * 1.7) * 0.012) * inner;
  const bowl = Math.min(0.10, r * r * 0.0012) * (1 - k);
  return hills + gentle - 0.026 - bowl;
}

const VILLAGE_CHALETS = [
  [-12.6, -23.6],
  [-18.4, -17.4],
  [5.6, -27.2],
];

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

// Lightweight transient placeholder while winter-spruces.glb loads asynchronously.
function transientFallbackGeometry() {
  const geo = new THREE.ConeGeometry(0.28, 1.0, 6);
  geo.translate(0, 0.5, 0);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const y = geo.attributes.position.getY(i);
    colors[i * 3] = 0.08 + y * 0.14;
    colors[i * 3 + 1] = 0.16 + y * 0.18;
    colors[i * 3 + 2] = 0.14 + y * 0.22;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function generateBandPlacements(count, rMin, rMax, hMin, hMax, seed, shadeMul, minSpacing, skipSector = null, tallChance = 0) {
  const placed = [];
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let guard = 0;
  while (placed.length < count && guard++ < count * 12) {
    // cluster centres + scattered singles -> natural Nordic forest rhythm
    let a = rnd() * Math.PI * 2;
    if (rnd() < 0.62) {
      const c = Math.floor(rnd() * 7) * (Math.PI * 2 / 7) + seed * 0.37;
      a = c + (rnd() - 0.5) * 0.55;
    }
    if (skipSector) {
      let da = Math.abs(a - skipSector[0]);
      if (da > Math.PI) da = Math.PI * 2 - da;
      if (da < skipSector[1]) continue;
    }
    const r = rMin + Math.pow(rnd(), 0.82) * (rMax - rMin);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // Keep distant village chalets unobstructed
    let nearVillage = false;
    for (const [vx, vz] of VILLAGE_CHALETS) {
      if (Math.hypot(x - vx, z - vz) < 4.8) {
        nearVillage = true;
        break;
      }
    }
    if (nearVillage) continue;
    let crowded = false;
    for (let i = 0; i < placed.length; i++) {
      if (Math.hypot(x - placed[i].x, z - placed[i].z) < minSpacing) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;

    const h = hMin + rnd() * (hMax - hMin);
    const tone = (0.90 + rnd() * 0.18) * shadeMul;
    const cool = 0.97 + rnd() * 0.06;
    const variant = tallChance > 0 && rnd() < tallChance ? 'tall' : 'far';
    placed.push({
      x,
      y: groundYAt(x, z) - 0.15,
      z,
      h,
      xzScale: h * (0.86 + rnd() * 0.24),
      rotY: rnd() * Math.PI * 2,
      tiltX: (rnd() - 0.5) * 0.045,
      tiltZ: (rnd() - 0.5) * 0.045,
      rCol: tone * (2 - cool),
      gCol: tone,
      bCol: tone * cool,
      variant,
    });
  }
  return placed;
}

function makeBackdropSpruceMaterial(srcMat) {
  const isLeaf = srcMat.name === 'Mat_SpruceLeaf' || srcMat.alphaTest > 0;
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: srcMat.map || null,
    vertexColors: true,
    fog: true,
    side: isLeaf ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: isLeaf ? 0.28 : 0,
    transparent: false,
    depthWrite: true,
  });
  if (isLeaf) {
    // Match near-spruce upward-lit conifer card normals so double-sided shoots
    // never flip dark into ground bounce and blend continuously across distance.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace(
          'gl_FrontFacing ? 1.0 : - 1.0',
          '1.0',
        ),
      );
    };
    mat.customProgramCacheKey = () => 'winter-spruce-backdrop-leaf-v1';
  }
  return mat;
}

/** Re-derive distant mountain ridge colours from the live theme's horizon colours + day/night lift. */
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

  const saver = ctx.quality === 'saver';
  // village direction: along the opening camera's view ray into -x,-z
  const villageAngle = Math.atan2(-0.89, -0.46); // ~ -2.05 rad
  const b2Specs = generateBandPlacements(
    saver ? 24 : 42, 18.5, 26.5, 4.2, 5.9, 303, 0.95, 2.7, [villageAngle, 0.22], saver ? 0 : 0.24,
  );
  const b1Specs = generateBandPlacements(
    saver ? 28 : 46, 27.5, 35.0, 5.2, 7.2, 202, 0.88, 3.2, [villageAngle, 0.16], 0,
  );
  const b0Specs = generateBandPlacements(
    saver ? 26 : 46, 36.0, 42.5, 6.2, 8.5, 101, 0.82, 3.6, null, 0,
  );
  const allSpecs = [...b2Specs, ...b1Specs, ...b0Specs];

  // Lightweight lit+fogged fallback mesh until winter-spruces.glb resolves
  const fbGeo = transientFallbackGeometry();
  const fbMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, fog: true });
  const fbMesh = new THREE.InstancedMesh(fbGeo, fbMat, allSpecs.length);
  fbMesh.name = 'backdrop-spruce-fallback';
  fbMesh.castShadow = false;
  fbMesh.receiveShadow = false;
  fbMesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  allSpecs.forEach((sp, i) => {
    dummy.position.set(sp.x, sp.y, sp.z);
    dummy.rotation.set(sp.tiltX, sp.rotY, sp.tiltZ);
    dummy.scale.set(sp.xzScale, sp.h, sp.xzScale);
    dummy.updateMatrix();
    fbMesh.setMatrixAt(i, dummy.matrix);
    col.setRGB(sp.rCol, sp.gCol, sp.bCol);
    fbMesh.setColorAt(i, col);
  });
  fbMesh.instanceMatrix.needsUpdate = true;
  if (fbMesh.instanceColor) fbMesh.instanceColor.needsUpdate = true;
  g.add(fbMesh);

  ctx.scene.add(g);
  ctx.backdrop = g;
  ctx.backdropParts = { farRidge, midRidge, nearRidge, bands: [fbMesh] };
  updateBackdropTheme(ctx, new THREE.Color(0x1a4a7a), new THREE.Color(0x0a1836));

  // Swap all three bands seamlessly to ProcThreeTree SpruceFar (+ optional b2 SpruceTall)
  loadGLB(ASSET_URLS.winterSpruces).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.backdropParts) return;
    const farRoot = gltf.scene.getObjectByName('SpruceFar');
    if (!farRoot) return;
    const tallRoot = gltf.scene.getObjectByName('SpruceTall');

    const collectParts = (root) => {
      const list = [];
      if (!root) return list;
      root.traverse((o) => {
        if (o.isMesh && o.geometry && o.material) list.push(o);
      });
      return list;
    };
    const farParts = collectParts(farRoot);
    if (!farParts.length) return;
    const tallParts = collectParts(tallRoot);

    const sharedMats = new Map();
    const getMat = (srcMat) => {
      const key = srcMat.name || srcMat.uuid;
      if (!sharedMats.has(key)) sharedMats.set(key, makeBackdropSpruceMaterial(srcMat));
      return sharedMats.get(key);
    };

    const instDummy = new THREE.Object3D();
    const instColor = new THREE.Color();
    const mounted = [];
    const mountGroup = (parts, specs, tag) => {
      if (!parts.length || !specs.length) return;
      for (const part of parts) {
        const mat = getMat(part.material);
        const isLeaf = part.material.name === 'Mat_SpruceLeaf' || part.material.alphaTest > 0;
        const partKind = isLeaf ? 'leaf' : part.material.name === 'Mat_SpruceCore' ? 'core' : 'bark';
        const im = new THREE.InstancedMesh(part.geometry, mat, specs.length);
        im.name = `backdrop-spruce-${tag}-${partKind}`;
        im.castShadow = false;
        im.receiveShadow = false;
        im.frustumCulled = false;
        specs.forEach((sp, i) => {
          instDummy.position.set(sp.x, sp.y, sp.z);
          instDummy.rotation.set(sp.tiltX, sp.rotY, sp.tiltZ);
          instDummy.scale.set(sp.xzScale, sp.h, sp.xzScale);
          instDummy.updateMatrix();
          im.setMatrixAt(i, instDummy.matrix);
          instColor.setRGB(sp.rCol, sp.gCol, sp.bCol);
          im.setColorAt(i, instColor);
        });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        g.add(im);
        mounted.push(im);
      }
    };

    const farSpecs = tallParts.length
      ? allSpecs.filter((s) => s.variant !== 'tall')
      : allSpecs;
    const tallSpecs = tallParts.length
      ? allSpecs.filter((s) => s.variant === 'tall')
      : [];

    mountGroup(farParts, farSpecs, 'far');
    mountGroup(tallParts, tallSpecs, 'mid-tall');

    g.remove(fbMesh);
    fbGeo.dispose();
    fbMat.dispose();
    ctx.backdropParts.bands = mounted;
  });
}
