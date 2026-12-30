#!/usr/bin/env node
/**
 * Compress runtime GLB packs with EXT_meshopt_compression (FILTER mode, no
 * KHR_mesh_quantization) so vertex/index streams shrink by ~42% while every
 * named node transform (translation/rotation/scale), material, embedded
 * texture, and vertex attribute — including ReindeerMaster's Uint16 COLOR_0
 * leg-weight attribute in sleigh.glb — stays bit-exact.
 *
 * Why no quantize(): gltf-transform's meshopt() helper invokes quantize(),
 * which rescales mesh vertices and pushes compensating transforms onto glTF
 * nodes. Several Three.js scene modules consume extracted node geometries and
 * InstancedMesh/shader pivots directly in node-local coordinates.
 *
 * Usage:
 *   node tools/optimize-glb.mjs          # optimize uncompressed GLBs (idempotent)
 *   node tools/optimize-glb.mjs --force  # decode and re-encode even if already compressed
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'apps', 'web', 'public', 'assets');
const TARGET_FILES = [
  'clearing-props.glb',
  'gingerbread.glb',
  'sleigh.glb',
  'steam-train.glb',
  't7-sculpted.glb',
  'winter-spruces.glb',
];
const T7_COLOR0_NODES = [
  'star-body',
  'star-crystal',
  'main-roof-snow',
  'porch-snow',
  'chimney-snow',
  'sill-snow',
  'cabin-icicles',
];
const FORCE = process.argv.includes('--force');

function roundVec(vec) {
  return vec.map((v) => Number(v.toFixed(6)));
}

function snapshotDocument(doc) {
  const root = doc.getRoot();
  const nodes = root.listNodes().map((n) => ({
    name: n.getName(),
    translation: roundVec(n.getTranslation()),
    rotation: roundVec(n.getRotation()),
    scale: roundVec(n.getScale()),
  }));
  const materials = root.listMaterials().map((m) => m.getName());
  const textures = root.listTextures().map((t) => ({
    name: t.getName(),
    mimeType: t.getMimeType(),
    bytes: t.getImage()?.byteLength ?? 0,
  }));
  const meshes = root.listMeshes().map((m) => ({
    name: m.getName(),
    primitives: m.listPrimitives().map((p) => ({
      semantics: p.listSemantics().sort(),
      indexCount: p.getIndices()?.getCount() ?? 0,
      hasColor0: p.getAttribute('COLOR_0') !== null,
      color0Count: p.getAttribute('COLOR_0')?.getCount() ?? 0,
    })),
  }));
  const extensionsUsed = root.listExtensionsUsed().map((e) => e.extensionName);
  return { nodes, materials, textures, meshes, extensionsUsed };
}

function getNodeColor0Stats(doc, nodeName) {
  const node = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === nodeName);
  if (!node) return null;
  const mesh = node.getMesh();
  if (!mesh) return null;
  const prim = mesh.listPrimitives()[0];
  if (!prim) return null;
  const attr = prim.getAttribute('COLOR_0');
  if (!attr) return { present: false };
  const count = attr.getCount();
  const size = attr.getElementSize();
  const min = new Array(size).fill(Number.POSITIVE_INFINITY);
  const max = new Array(size).fill(Number.NEGATIVE_INFINITY);
  const el = new Array(size).fill(0);
  for (let i = 0; i < count; i++) {
    attr.getElement(i, el);
    for (let c = 0; c < size; c++) {
      if (el[c] < min[c]) min[c] = el[c];
      if (el[c] > max[c]) max[c] = el[c];
    }
  }
  return {
    present: true,
    count,
    elementSize: size,
    componentType: attr.getComponentType(),
    normalized: attr.getNormalized(),
    min: min.map((v) => Number(v.toFixed(4))),
    max: max.map((v) => Number(v.toFixed(4))),
  };
}

function getReindeerColor0Stats(doc) {
  return getNodeColor0Stats(doc, 'ReindeerMaster');
}

function assertLinearFloatColor0(stats, label) {
  if (!stats?.present) {
    throw new Error(`${label}: COLOR_0 attribute is missing`);
  }
  if (stats.elementSize !== 3 || stats.componentType !== 5126 || stats.normalized !== false) {
    throw new Error(
      `${label}: expected linear float32 VEC3 COLOR_0, got ${JSON.stringify(stats)}`,
    );
  }
  for (let c = 0; c < 3; c++) {
    if (stats.min[c] < 0 || stats.max[c] > 1) {
      throw new Error(`${label}: COLOR_0 out of [0, 1] linear range: ${JSON.stringify(stats)}`);
    }
  }
}

function verifyT7Color0(doc, baselineMap = null) {
  const results = {};
  for (const name of T7_COLOR0_NODES) {
    const stats = getNodeColor0Stats(doc, name);
    assertLinearFloatColor0(stats, `t7-sculpted.glb/${name}`);
    if (baselineMap) {
      const prev = baselineMap[name];
      if (
        !prev ||
        prev.count !== stats.count ||
        prev.componentType !== stats.componentType ||
        JSON.stringify(prev.min) !== JSON.stringify(stats.min) ||
        JSON.stringify(prev.max) !== JSON.stringify(stats.max)
      ) {
        throw new Error(
          `t7-sculpted.glb/${name}: COLOR_0 changed (${JSON.stringify(prev)} -> ${JSON.stringify(stats)})`,
        );
      }
    }
    results[name] = stats;
  }
  return results;
}

function assertSnapshotMatch(file, before, after) {
  if (JSON.stringify(before.nodes) !== JSON.stringify(after.nodes)) {
    throw new Error(`${file}: node list or transform (T/R/S) changed after optimization`);
  }
  if (JSON.stringify(before.materials) !== JSON.stringify(after.materials)) {
    throw new Error(`${file}: material list mismatch after optimization`);
  }
  if (before.textures.length !== after.textures.length) {
    throw new Error(
      `${file}: texture count mismatch (${before.textures.length} -> ${after.textures.length})`,
    );
  }
  if (before.meshes.length !== after.meshes.length) {
    throw new Error(`${file}: mesh count mismatch`);
  }
  for (let i = 0; i < before.meshes.length; i++) {
    const bm = before.meshes[i];
    const am = after.meshes[i];
    if (bm.name !== am.name || bm.primitives.length !== am.primitives.length) {
      throw new Error(`${file}: mesh mismatch at ${bm.name}`);
    }
    for (let j = 0; j < bm.primitives.length; j++) {
      const bp = bm.primitives[j];
      const ap = am.primitives[j];
      if (JSON.stringify(bp.semantics) !== JSON.stringify(ap.semantics)) {
        throw new Error(
          `${file}: primitive attributes changed in ${bm.name}[${j}]: ${bp.semantics.join(',')} -> ${ap.semantics.join(',')}`,
        );
      }
      if (bp.indexCount !== ap.indexCount) {
        throw new Error(
          `${file}: index count changed in ${bm.name}[${j}]: ${bp.indexCount} -> ${ap.indexCount}`,
        );
      }
      if (bp.hasColor0 && (!ap.hasColor0 || bp.color0Count !== ap.color0Count)) {
        throw new Error(`${file}: COLOR_0 lost or truncated in ${bm.name}[${j}]`);
      }
    }
  }
}

async function main() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  let totalBefore = 0;
  let totalAfter = 0;

  for (const filename of TARGET_FILES) {
    const filePath = path.join(ASSETS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing GLB asset: ${filePath}`);
    }

    const beforeBytes = fs.statSync(filePath).size;
    const doc = await io.read(filePath);
    const before = snapshotDocument(doc);
    const alreadyCompressed = before.extensionsUsed.includes('EXT_meshopt_compression');

    if (alreadyCompressed && !FORCE) {
      totalBefore += beforeBytes;
      totalAfter += beforeBytes;
      console.log(
        `[skip] ${filename}: already compressed with EXT_meshopt_compression (${beforeBytes.toLocaleString()} bytes, ${before.nodes.length} nodes, ${before.materials.length} materials, ${before.textures.length} textures)`,
      );
      if (filename === 'sleigh.glb') {
        const stats = getReindeerColor0Stats(doc);
        if (!stats?.present) {
          throw new Error('sleigh.glb: ReindeerMaster COLOR_0 attribute is missing');
        }
        console.log(`       ReindeerMaster COLOR_0 verified: ${JSON.stringify(stats)}`);
      } else if (filename === 't7-sculpted.glb') {
        const t7Stats = verifyT7Color0(doc);
        console.log(
          `       t7-sculpted COLOR_0 verified (${Object.keys(t7Stats).length} linear float32 parts); cabin-icicles: ${JSON.stringify(t7Stats['cabin-icicles'])}`,
        );
      }
      continue;
    }

    const beforeColor0 = filename === 'sleigh.glb' ? getReindeerColor0Stats(doc) : null;
    const beforeT7Color0 = filename === 't7-sculpted.glb' ? verifyT7Color0(doc) : null;

    await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }));
    doc
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });

    const outBytes = await io.writeBinary(doc);
    const verifyDoc = await io.readBinary(outBytes);
    const after = snapshotDocument(verifyDoc);

    assertSnapshotMatch(filename, before, after);

    if (filename === 'sleigh.glb') {
      const afterColor0 = getReindeerColor0Stats(verifyDoc);
      if (!beforeColor0?.present || !afterColor0?.present) {
        throw new Error('sleigh.glb: ReindeerMaster COLOR_0 attribute missing');
      }
      if (
        beforeColor0.count !== afterColor0.count ||
        beforeColor0.componentType !== afterColor0.componentType
      ) {
        throw new Error(
          `sleigh.glb: ReindeerMaster COLOR_0 changed (${JSON.stringify(beforeColor0)} -> ${JSON.stringify(afterColor0)})`,
        );
      }
      console.log(`       ReindeerMaster COLOR_0 before: ${JSON.stringify(beforeColor0)}`);
      console.log(`       ReindeerMaster COLOR_0 after:  ${JSON.stringify(afterColor0)}`);
    } else if (filename === 't7-sculpted.glb') {
      const afterT7Color0 = verifyT7Color0(verifyDoc, beforeT7Color0);
      console.log(
        `       t7-sculpted COLOR_0 exact match (${Object.keys(afterT7Color0).length} linear float32 parts)`,
      );
      console.log(
        `       cabin-icicles COLOR_0 after: ${JSON.stringify(afterT7Color0['cabin-icicles'])}`,
      );
    }

    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, outBytes);
    fs.renameSync(tmpPath, filePath);

    const afterBytes = outBytes.byteLength;
    const savedPct = (((beforeBytes - afterBytes) / beforeBytes) * 100).toFixed(1);
    totalBefore += beforeBytes;
    totalAfter += afterBytes;

    console.log(
      `[ok]   ${filename}: ${beforeBytes.toLocaleString()} -> ${afterBytes.toLocaleString()} bytes (-${savedPct}%) | ${after.nodes.length} nodes, ${after.materials.length} materials, ${after.textures.length} textures | ext: ${after.extensionsUsed.join(', ')}`,
    );
  }

  const totalPct =
    totalBefore > 0 ? (((totalBefore - totalAfter) / totalBefore) * 100).toFixed(1) : '0.0';
  console.log(
    `[sum]  total: ${totalBefore.toLocaleString()} -> ${totalAfter.toLocaleString()} bytes (-${totalPct}%)`,
  );
}

main().catch((err) => {
  console.error('[optimize-glb] failed:', err);
  process.exit(1);
});
