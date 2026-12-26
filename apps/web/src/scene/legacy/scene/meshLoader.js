// Lightweight cached loader for local GLB packs exported by tools/blender/*.py.
// Always fails soft (returns null) so procedural fallbacks remain intact and
// scene.ready is never blocked.
import * as THREE from 'three';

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

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'specularMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
];

function disposeTextureSafe(tex, seenTextures) {
  if (!tex || !tex.isTexture || seenTextures.has(tex)) return;
  seenTextures.add(tex);
  if (tex.image && typeof tex.image.close === 'function') {
    try { tex.image.close(); } catch { /* ignore already-closed bitmap */ }
  }
  if (typeof tex.dispose === 'function') tex.dispose();
}

export function disposeMaterialTextures(mat, seenTextures = new Set()) {
  if (!mat) return;
  for (const key of MATERIAL_TEXTURE_KEYS) {
    disposeTextureSafe(mat[key], seenTextures);
  }
  if (mat.uniforms && typeof mat.uniforms === 'object') {
    for (const u of Object.values(mat.uniforms)) {
      if (u && u.value) disposeTextureSafe(u.value, seenTextures);
    }
  }
}

export function disposeObjectResources(root, seenTextures = new Set()) {
  if (!root) return;
  const list = Array.isArray(root) ? root : [root];
  for (const item of list) {
    if (!item) continue;
    item.traverse((obj) => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          disposeMaterialTextures(mat, seenTextures);
          if (typeof mat.dispose === 'function') mat.dispose();
        }
      }
    });
  }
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
    if (pbr && pbr.metallicRoughnessTexture && texturesDef[pbr.metallicRoughnessTexture.index]) {
      const idx = texturesDef[pbr.metallicRoughnessTexture.index].source;
      if (typeof idx === 'number') { refs.metallicRoughnessMap = idx; usedImgIdx.add(idx); }
      delete pbr.metallicRoughnessTexture;
    }
    if (m.normalTexture && texturesDef[m.normalTexture.index]) {
      const idx = texturesDef[m.normalTexture.index].source;
      if (typeof idx === 'number') { refs.normalMap = idx; usedImgIdx.add(idx); }
      refs.normalScale = m.normalTexture.scale == null ? 1.0 : m.normalTexture.scale;
      delete m.normalTexture;
    }
    if (m.emissiveTexture && texturesDef[m.emissiveTexture.index]) {
      const idx = texturesDef[m.emissiveTexture.index].source;
      if (typeof idx === 'number') { refs.emissiveMap = idx; usedImgIdx.add(idx); }
      delete m.emissiveTexture;
    }
    if (m.occlusionTexture && texturesDef[m.occlusionTexture.index]) {
      const idx = texturesDef[m.occlusionTexture.index].source;
      if (typeof idx === 'number') { refs.aoMap = idx; usedImgIdx.add(idx); }
      refs.aoMapIntensity = m.occlusionTexture.strength == null ? 1.0 : m.occlusionTexture.strength;
      delete m.occlusionTexture;
    }
    if (
      refs.map != null ||
      refs.metallicRoughnessMap != null ||
      refs.normalMap != null ||
      refs.emissiveMap != null ||
      refs.aoMap != null
    ) {
      matTexRefs.set(m.name, refs);
    }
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
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none' }).catch(() =>
      createImageBitmap(blob),
    );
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
        if (ref.metallicRoughnessMap != null && decoded.has(ref.metallicRoughnessMap)) {
          const t = decoded.get(ref.metallicRoughnessMap);
          t.colorSpace = THREE.NoColorSpace;
          mat.metalnessMap = t;
          mat.roughnessMap = t;
        }
        if (ref.normalMap != null && decoded.has(ref.normalMap)) {
          const t = decoded.get(ref.normalMap);
          t.colorSpace = THREE.NoColorSpace;
          mat.normalMap = t;
          if (mat.normalScale) mat.normalScale.setScalar(ref.normalScale);
        }
        if (ref.emissiveMap != null && decoded.has(ref.emissiveMap)) {
          const t = decoded.get(ref.emissiveMap);
          t.colorSpace = THREE.SRGBColorSpace;
          mat.emissiveMap = t;
        }
        if (ref.aoMap != null && decoded.has(ref.aoMap)) {
          const t = decoded.get(ref.aoMap);
          t.colorSpace = THREE.NoColorSpace;
          mat.aoMap = t;
          if (ref.aoMapIntensity != null) mat.aoMapIntensity = ref.aoMapIntensity;
        }
        mat.needsUpdate = true;
      }
    });
  }
  return gltf;
}

/**
 * Dynamically import local GLTFLoader (once) and fetch/cache a same-origin GLB.
 * Pass `{ cache: false }` for one-shot lazy bundles whose nodes/attributes are
 * mutated directly by the consumer (e.g. sleigh.js).
 * Returns the parsed glTF object or null on any error without throwing.
 */
export function loadGLB(url, { cache = true } = {}) {
  if (!url) return Promise.resolve(null);
  if (cache && _glbCache.has(url)) return _glbCache.get(url);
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
  if (cache) _glbCache.set(url, promise);
  return promise;
}

/**
 * Release all geometries, materials, and textures held in the GLB cache
 * (including any still-pending promises when they resolve) and empty it.
 */
export function clearAssetCaches(seenTextures = new Set()) {
  const pending = [..._glbCache.values()];
  _glbCache.clear();
  for (const promise of pending) {
    promise
      .then((gltf) => {
        if (!gltf || !gltf.scene) return;
        disposeObjectResources(gltf.scene, seenTextures);
      })
      .catch(() => {});
  }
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
