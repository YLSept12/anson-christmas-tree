// Lightweight cached loader for local bundled geometry exported by
// tools/blender/*.py (both JSON bundles and compact GLB packs). Always fails
// soft (returns null) so procedural fallbacks remain intact and scene.ready
// is never blocked.
import * as THREE from 'three';

const _bundleCache = new Map();
const _glbCache = new Map();
let _gltfLoaderPromise = null;

function getGLTFLoader() {
  if (!_gltfLoaderPromise) {
    _gltfLoaderPromise = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
    ])
      .then(async ([loaderMod, decoderMod]) => {
        if (!loaderMod || !loaderMod.GLTFLoader) return null;
        const loader = new loaderMod.GLTFLoader();
        if (decoderMod && decoderMod.MeshoptDecoder) {
          await decoderMod.MeshoptDecoder.ready;
          loader.setMeshoptDecoder(decoderMod.MeshoptDecoder);
        }
        return loader;
      })
      .catch(() => null);
  }
  return _gltfLoaderPromise;
}

/**
 * Decode embedded GLB images via createImageBitmap (zero blob: URL requests),
 * strip image/texture blocks from an in-memory JSON copy before GLTFLoader.parse(),
 * and reattach the decoded THREE.Textures to matching materials by name.
 */
async function loadGLBNoBlobRequests(loader, url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res || !res.ok) return null;
  const buf = await res.arrayBuffer();
  if (typeof createImageBitmap !== 'function' || buf.byteLength < 28) {
    return new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
  }
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) {
    return new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
  }
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLen + 8 > buf.byteLength) {
    return new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
  }
  const binOff = 20 + jsonLen;
  if (dv.getUint32(binOff + 4, true) !== 0x004e4942) {
    return new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
  }
  const binLen = dv.getUint32(binOff, true);
  const binStart = binOff + 8;
  const binBytes = new Uint8Array(buf, binStart, Math.min(binLen, buf.byteLength - binStart));

  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  if (!Array.isArray(json.images) || !json.images.length) {
    return new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
  }

  // Record which material names reference which embedded image indices
  const matTexRefs = new Map();
  const texturesDef = Array.isArray(json.textures) ? json.textures : [];
  const usedImgIdx = new Set();
  for (const m of (json.materials || [])) {
    if (!m || !m.name) continue;
    const refs = {};
    const pbr = m.pbrMetallicRoughness;
    if (pbr && pbr.baseColorTexture && texturesDef[pbr.baseColorTexture.index]) {
      const idx = texturesDef[pbr.baseColorTexture.index].source;
      if (typeof idx === 'number') { refs.map = idx; usedImgIdx.add(idx); }
      delete pbr.baseColorTexture;
    }
    if (m.normalTexture && texturesDef[m.normalTexture.index]) {
      const idx = texturesDef[m.normalTexture.index].source;
      if (typeof idx === 'number') { refs.normalMap = idx; usedImgIdx.add(idx); }
      refs.normalScale = m.normalTexture.scale == null ? 1.0 : m.normalTexture.scale;
      delete m.normalTexture;
    }
    if (refs.map != null || refs.normalMap != null) matTexRefs.set(m.name, refs);
  }

  // Decode each referenced embedded image directly from BIN bytes into THREE.Texture
  const decoded = new Map();
  await Promise.all([...usedImgIdx].map(async (imgIdx) => {
    const im = json.images[imgIdx];
    if (!im || typeof im.bufferView !== 'number') return;
    const bv = json.bufferViews[im.bufferView];
    if (!bv) return;
    const off = bv.byteOffset || 0;
    const slice = binBytes.subarray(off, off + bv.byteLength);
    const blob = new Blob([slice], { type: im.mimeType || 'image/jpeg' });
    const bmp = await createImageBitmap(blob);
    const tex = new THREE.Texture(bmp);
    tex.flipY = false;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    decoded.set(imgIdx, tex);
  }));

  // Strip images/textures/samplers so GLTFLoader.parse() creates zero blob: URLs
  delete json.images;
  delete json.textures;
  delete json.samplers;
  const rawJson = new TextEncoder().encode(JSON.stringify(json));
  const padJsonLen = Math.ceil(rawJson.byteLength / 4) * 4;
  const totalLen = 12 + 8 + padJsonLen + 8 + binBytes.byteLength;
  const stripped = new Uint8Array(totalLen);
  const sdv = new DataView(stripped.buffer);
  sdv.setUint32(0, 0x46546c67, true);
  sdv.setUint32(4, 2, true);
  sdv.setUint32(8, totalLen, true);
  sdv.setUint32(12, padJsonLen, true);
  sdv.setUint32(16, 0x4e4f534a, true);
  stripped.set(rawJson, 20);
  for (let i = rawJson.byteLength; i < padJsonLen; i++) stripped[20 + i] = 0x20;
  const sBinOff = 20 + padJsonLen;
  sdv.setUint32(sBinOff, binBytes.byteLength, true);
  sdv.setUint32(sBinOff + 4, 0x004e4942, true);
  stripped.set(binBytes, sBinOff + 8);

  const gltf = await new Promise((resolve, reject) => loader.parse(stripped.buffer, '', resolve, reject));
  if (gltf && gltf.scene && matTexRefs.size) {
    gltf.scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of mats) {
        const ref = mat && matTexRefs.get(mat.name);
        if (!ref) continue;
        if (ref.map != null && decoded.has(ref.map)) {
          const t = decoded.get(ref.map);
          t.colorSpace = THREE.SRGBColorSpace;
          mat.map = t;
          mat.color.set(0xffffff);
        }
        if (ref.normalMap != null && decoded.has(ref.normalMap)) {
          const t = decoded.get(ref.normalMap);
          t.colorSpace = THREE.NoColorSpace;
          mat.normalMap = t;
          if (mat.normalScale) mat.normalScale.setScalar(ref.normalScale);
        }
        mat.needsUpdate = true;
      }
    });
  }
  return gltf;
}

/**
 * Dynamically import local GLTFLoader (once) and fetch/cache a same-origin GLB.
 * Returns the parsed glTF object or null on any error without throwing.
 */
export function loadGLB(url) {
  if (!url) return Promise.resolve(null);
  if (_glbCache.has(url)) return _glbCache.get(url);
  const promise = (async () => {
    try {
      const loader = await getGLTFLoader();
      if (!loader) return null;
      const gltf = await loadGLBNoBlobRequests(loader, url);
      return gltf && gltf.scene ? gltf : null;
    } catch {
      return null;
    }
  })();
  _glbCache.set(url, promise);
  return promise;
}

/**
 * Fetch and cache a JSON mesh bundle from the same origin.
 * Returns null on network, HTTP, or schema errors without throwing.
 */
export function loadAssetBundle(url) {
  if (!url) return Promise.resolve(null);
  if (_bundleCache.has(url)) return _bundleCache.get(url);
  const promise = (async () => {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res || !res.ok) return null;
      const json = await res.json();
      if (!json || typeof json !== 'object' || !json.assets || typeof json.assets !== 'object') {
        return null;
      }
      return json;
    } catch {
      return null;
    }
  })();
  _bundleCache.set(url, promise);
  return promise;
}

/**
 * Build an indexed THREE.BufferGeometry from a compact bundle part:
 *   { name, material, pos, norm?, uv?, col?, idx }
 */
export function buildGeometry(part) {
  if (!part || !Array.isArray(part.pos) || !Array.isArray(part.idx) || part.pos.length < 9 || part.idx.length < 3) {
    return null;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
  if (Array.isArray(part.norm) && part.norm.length === part.pos.length) {
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(part.norm, 3));
  }
  const vertCount = part.pos.length / 3;
  if (Array.isArray(part.uv) && part.uv.length === vertCount * 2) {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
  }
  if (Array.isArray(part.col) && part.col.length === part.pos.length) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(part.col, 3));
  }
  if (vertCount > 65535) {
    geo.setIndex(new THREE.Uint32BufferAttribute(part.idx, 1));
  } else {
    geo.setIndex(new THREE.Uint16BufferAttribute(part.idx, 1));
  }
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Dispose all BufferGeometries inside a group or array of meshes. */
export function disposeObjectGeometries(root) {
  if (!root) return;
  const list = Array.isArray(root) ? root : [root];
  for (const item of list) {
    if (!item) continue;
    item.traverse((obj) => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
    });
  }
}
