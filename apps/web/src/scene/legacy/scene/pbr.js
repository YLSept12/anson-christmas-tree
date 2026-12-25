// Small PBR helpers shared by the procedural modules: a geometry bucket that
// merges transformed parts per material (keeping draw calls low), cached
// standard/physical material factories, and the shared environment-map hook
// used by glass, brass and lacquer materials.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let TIER = 'high';
let ENV_TEX = null;
const ENV_MATS = new Set();

/** balanced/saver swap clearcoat/sheen physical materials for lighter PBR. */
export function setQuality(name) { TIER = name || 'high'; }

export function setEnvironmentMap(tex) {
  ENV_TEX = tex || null;
  for (const m of ENV_MATS) {
    if (!m) continue;
    const changed = m.envMap !== ENV_TEX;
    m.envMap = ENV_TEX;
    if (changed) m.needsUpdate = true;
  }
}
export function registerEnvMaterial(m) {
  if (!m) return m;
  if (ENV_TEX && m.envMap !== ENV_TEX) { m.envMap = ENV_TEX; m.needsUpdate = true; }
  ENV_MATS.add(m);
  return m;
}

export function clearEnvMaterials() {
  ENV_MATS.clear();
  ENV_TEX = null;
}

export class GeoBucket {
  constructor() { this.map = new Map(); }
  add(mat, geo, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      s,
    );
    this._push(mat, g, m);
  }
  addTransformed(mat, geo, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    this._push(mat, g, matrix);
  }
  _push(mat, g, matrix) {
    g.applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  build(parent, { castShadow = true, receiveShadow = true } = {}) {
    const out = [];
    for (const [mat, list] of this.map) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
      out.push(mesh);
    }
    this.map.clear();
    return out;
  }
}

export function standard(opts) {
  return new THREE.MeshStandardMaterial(opts);
}

export function physical(opts) {
  if (TIER === 'high') return registerEnvMaterial(new THREE.MeshPhysicalMaterial(opts));
  const o = Object.assign({}, opts);
  delete o.clearcoat; delete o.clearcoatRoughness; delete o.sheen; delete o.sheenRoughness;
  delete o.sheenColor; delete o.ior; delete o.specularIntensity; delete o.transmission;
  if (opts.clearcoat) o.roughness = Math.min(1, (o.roughness ?? 0.5) + 0.04);
  return registerEnvMaterial(new THREE.MeshStandardMaterial(o));
}
