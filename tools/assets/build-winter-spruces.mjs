#!/usr/bin/env node
/**
 * Offline winter spruce generator built on SamG-Coder/ProcThreeTree (MIT, v2.27.0).
 *
 * Generates three normalized (+Y up, trunk root at origin (0,0,0), height 1.0m)
 * winter spruce variants packed into apps/web/public/assets/winter-spruces.glb:
 *   - SpruceFull : full snow-laden Norway Spruce (near/mid InstancedMesh)
 *   - SpruceTall : slender Nordic alpine Black Spruce spire (near/mid InstancedMesh)
 *   - SpruceFar  : low-LOD ProcThreeTree needle spruce (mid/far backdrop bands)
 *
 * Runtime dependencies are never modified: `three` is resolved from the workspace's
 * own node_modules via Node 24's built-in module.registerHooks, and the resulting
 * GLB is compressed afterwards with `npm run assets:optimize` (EXT_meshopt_compression).
 *
 * Usage:
 *   node tools/assets/build-winter-spruces.mjs --proc-three-tree <path-to-ProcThreeTree>
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_GLB = path.join(ROOT, 'apps', 'web', 'public', 'assets', 'winter-spruces.glb');
const DEFAULT_BLENDER = 'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe';

function parseArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const PROC_TREE_DIR = path.resolve(
  parseArg('--proc-three-tree', path.join(os.tmpdir(), 'ProcThreeTree-t35')),
);

// Resolve ProcThreeTree's `three` imports to this repo's local three package.
const THREE_DIR = path.join(ROOT, 'node_modules', 'three');
const THREE_URL = pathToFileURL(path.join(THREE_DIR, 'build', 'three.module.js')).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three') return { url: THREE_URL, shortCircuit: true };
    if (specifier.startsWith('three/addons/')) {
      const sub = specifier.slice('three/addons/'.length);
      return {
        url: pathToFileURL(path.join(THREE_DIR, 'examples', 'jsm', sub)).href,
        shortCircuit: true,
      };
    }
    if (specifier.startsWith('three/')) {
      const sub = specifier.slice('three/'.length);
      return { url: pathToFileURL(path.join(THREE_DIR, sub)).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

// Minimal lossless PNG encoder (RGBA or RGB) using Node's built-in zlib.
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(w, h, data, channels = 4) {
  const stride = w * channels;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 1; // Sub filter
    for (let x = 0; x < stride; x++) {
      const cur = data[y * stride + x];
      const left = x >= channels ? data[y * stride + x - channels] : 0;
      raw[rowOff + 1 + x] = (cur - left) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // RGBA or RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Thicken spruce needle cutouts gently (2-pass organic alpha boost) and bleed
 * needle RGB into immediate transparent pixels so GPU mipmaps stay lush and full
 * at mid/far distance (18-42m) while preserving feathery needle tips up close.
 */
function postProcessLeafAtlas(rgba, n) {
  const out = new Uint8ClampedArray(rgba);
  const side = n / 2;
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  // Two gentle passes of 4-connected organic needle thickening inside each tile
  const passes = [
    { minSrcAlpha: 180, multiAlpha: 255, singleAlpha: 235, rgbMul: 0.97 },
    { minSrcAlpha: 195, multiAlpha: 215, singleAlpha: 165, rgbMul: 0.94 },
  ];
  for (const pass of passes) {
    const src = new Uint8ClampedArray(out);
    for (let tile = 0; tile < 4; tile++) {
      const ox = (tile % 2) * side;
      const oy = (tile >> 1) * side;
      for (let y = 2; y < side - 2; y++) {
        for (let x = 2; x < side - 2; x++) {
          const idx = (oy + y) * n + (ox + x);
          if (src[idx * 4 + 3] >= pass.minSrcAlpha) continue;
          let hits = 0;
          let sr = 0;
          let sg = 0;
          let sb = 0;
          for (const [dx, dy] of dirs) {
            const ni = (oy + y + dy) * n + (ox + x + dx);
            if (src[ni * 4 + 3] >= pass.minSrcAlpha) {
              hits++;
              sr += src[ni * 4];
              sg += src[ni * 4 + 1];
              sb += src[ni * 4 + 2];
            }
          }
          if (hits >= 1) {
            const nextA = hits >= 2 ? pass.multiAlpha : pass.singleAlpha;
            if (nextA > out[idx * 4 + 3]) {
              out[idx * 4] = Math.round((sr / hits) * pass.rgbMul);
              out[idx * 4 + 1] = Math.round((sg / hits) * pass.rgbMul);
              out[idx * 4 + 2] = Math.round((sb / hits) * pass.rgbMul);
              out[idx * 4 + 3] = nextA;
            }
          }
        }
      }
    }
  }

  // Step 2: 1-pass RGB color bleed into immediate transparent neighbors (for bilinear
  // filtering at alphaTest edges), keeping far transparent pixels uniform for high PNG compression.
  const bled = new Uint8ClampedArray(out);
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const idx = y * n + x;
      if (out[idx * 4 + 3] > 0) continue;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const ni = (y + dy) * n + (x + dx);
          if (out[ni * 4 + 3] > 0) {
            sr += out[ni * 4];
            sg += out[ni * 4 + 1];
            sb += out[ni * 4 + 2];
            cnt++;
          }
        }
      }
      if (cnt > 0) {
        bled[idx * 4] = Math.round(sr / cnt);
        bled[idx * 4 + 1] = Math.round(sg / cnt);
        bled[idx * 4 + 2] = Math.round(sb / cnt);
      } else {
        bled[idx * 4] = 216;
        bled[idx * 4 + 1] = 224;
        bled[idx * 4 + 2] = 230;
      }
    }
  }
  out.set(bled);

  // Clear 1px border around each quadrant to prevent UV wrap bleed
  for (let tile = 0; tile < 4; tile++) {
    const ox = (tile % 2) * side;
    const oy = (tile >> 1) * side;
    for (let k = 0; k < side; k++) {
      for (const [bx, by] of [
        [ox + k, oy],
        [ox + k, oy + side - 1],
        [ox, oy + k],
        [ox + side - 1, oy + k],
      ]) {
        out[(by * n + bx) * 4 + 3] = 0;
      }
    }
  }
  return out;
}

/**
 * Compress an opaque RGBA buffer to compact JPEG via Blender 5.2 if available,
 * falling back to RGB PNG otherwise.
 */
function encodeOpaqueBarkTexture(rgba, n) {
  const rgb = new Uint8Array(n * n * 3);
  for (let i = 0; i < n * n; i++) {
    rgb[i * 3] = rgba[i * 4];
    rgb[i * 3 + 1] = rgba[i * 4 + 1];
    rgb[i * 3 + 2] = rgba[i * 4 + 2];
  }
  const pngBytes = encodePng(n, n, rgb, 3);
  if (fs.existsSync(DEFAULT_BLENDER)) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spruce-bark-jpg-'));
    try {
      const inPng = path.join(tmpDir, 'bark.png');
      const outJpg = path.join(tmpDir, 'bark.jpg');
      fs.writeFileSync(inPng, pngBytes);
      const py = `
import bpy
img = bpy.data.images.load(r"${inPng}")
scene = bpy.context.scene
scene.render.image_settings.file_format = 'JPEG'
scene.render.image_settings.quality = 82
img.save_render(r"${outJpg}", scene=scene)
`;
      execFileSync(DEFAULT_BLENDER, ['-b', '--python-expr', py], { stdio: 'pipe' });
      if (fs.existsSync(outJpg)) {
        const jpgBytes = fs.readFileSync(outJpg);
        if (jpgBytes.byteLength < pngBytes.byteLength) {
          return { bytes: jpgBytes, mimeType: 'image/jpeg' };
        }
      }
    } catch {
      // fall back to PNG below
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  return { bytes: pngBytes, mimeType: 'image/png' };
}

/**
 * Extract only level 0 (trunk) and level 1 (primary bough skeleton) from
 * ProcThreeTree's full wood geometry, saving ~1,000+ hidden inner-twig triangles
 * so the triangle budget goes into lush, detailed layered needle sprays.
 */
function buildSkeletonBark(
  woodGeo,
  { trunkRows = 11, trunkCols = 7, branchRows = 3, branchCols = 4, maxLevel = 1 },
) {
  const lg = woodGeo.lodGrids;
  const srcPos = woodGeo.attributes.position.array;
  const srcNorm = woodGeo.attributes.normal.array;
  const srcUv = woodGeo.attributes.uv.array;

  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  let start = 0;
  let vBase = 0;

  for (let i = 0; i < lg.length; i += 3) {
    const rows = lg[i];
    const cols = lg[i + 1];
    const level = lg[i + 2];
    if (level <= maxLevel) {
      const h = Math.min(rows, level === 0 ? trunkRows : branchRows);
      const w = Math.min(cols, level === 0 ? trunkCols : branchCols);
      for (let y = 0; y <= h; y++) {
        const sy = Math.round((y * rows) / h);
        const rowOff = start + sy * (cols + 1);
        for (let x = 0; x <= w; x++) {
          const sx = Math.round((x * cols) / w);
          const pick = rowOff + sx;
          pos.push(srcPos[pick * 3], srcPos[pick * 3 + 1], srcPos[pick * 3 + 2]);
          norm.push(srcNorm[pick * 3], srcNorm[pick * 3 + 1], srcNorm[pick * 3 + 2]);
          uv.push(srcUv[pick * 2], srcUv[pick * 2 + 1]);
        }
      }
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const a = vBase + y * (w + 1) + x;
          const b = a + 1;
          const c = a + (w + 1) + 1;
          const d = a + (w + 1);
          idx.push(a, b, c, a, c, d);
        }
      }
      vBase += (h + 1) * (w + 1);
    }
    start += (rows + 1) * (cols + 1);
  }

  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    uvs: new Float32Array(uv),
    indices: new Uint16Array(idx),
  };
}

/**
 * Normalize positions so trunk base sits at (0,0,0) and crown apex reaches y = 1.0,
 * transfer soft volumetric normals onto leaf cards, and bake natural evergreen +
 * frosted snow vertex colors (strictly linear float32 in [0, 1]).
 */
function normalizeAndShadeVariant(barkData, leafGeo, { seed, snowAmount, crownRadiusEst }) {
  // Measure maxY across bark + leaf so height is exactly 1.0m
  let maxY = 0.001;
  for (let i = 1; i < barkData.positions.length; i += 3) {
    if (barkData.positions[i] > maxY) maxY = barkData.positions[i];
  }
  const lPosSrc = leafGeo.attributes.position.array;
  for (let i = 1; i < lPosSrc.length; i += 3) {
    if (lPosSrc[i] > maxY) maxY = lPosSrc[i];
  }
  const invH = 1 / maxY;

  // --- Bark: scale, clamp base >= 0, bake rich wood AO + subtle top snow dust ---
  const bPos = barkData.positions;
  const bNorm = barkData.normals;
  const bVerts = bPos.length / 3;
  const bCol = new Uint8Array(bVerts * 4);
  for (let i = 0; i < bVerts; i++) {
    const x = bPos[i * 3] * invH;
    const y = Math.max(0, bPos[i * 3 + 1] * invH);
    const z = bPos[i * 3 + 2] * invH;
    bPos[i * 3] = x;
    bPos[i * 3 + 1] = y;
    bPos[i * 3 + 2] = z;

    const nx = bNorm[i * 3];
    const ny = bNorm[i * 3 + 1];
    const nz = bNorm[i * 3 + 2];
    const len = Math.hypot(nx, ny, nz) || 1;
    const uny = ny / len;
    bNorm[i * 3] = nx / len;
    bNorm[i * 3 + 1] = uny;
    bNorm[i * 3 + 2] = nz / len;

    // Gentle vertical ambient occlusion + crisp snow dust on upper branch tops
    const ao = mix(0.50, 0.80, smoothstep(0.0, 0.72, y));
    const grain = Math.sin(x * 29 + z * 19 + seed) * Math.cos(y * 23 - z * 17);
    const bSnow = smoothstep(0.52, 0.88, uny + 0.14 * grain) * smoothstep(0.06, 0.24, y) * 0.65;
    bCol[i * 4] = Math.round(clamp01(mix(0.68 * ao, 0.80, bSnow)) * 255);
    bCol[i * 4 + 1] = Math.round(clamp01(mix(0.62 * ao, 0.86, bSnow)) * 255);
    bCol[i * 4 + 2] = Math.round(clamp01(mix(0.58 * ao, 0.94, bSnow)) * 255);
    bCol[i * 4 + 3] = 255;
  }

  // --- Leaves: normalize, clamp drooping low tips, transfer crown normals, bake snow ---
  const lVerts = lPosSrc.length / 3;
  const lPos = new Float32Array(lVerts * 3);
  const lNorm = new Float32Array(lVerts * 3);
  const lUv = new Float32Array(leafGeo.attributes.uv.array);
  const lCol = new Uint8Array(lVerts * 4);
  const lNormSrc = leafGeo.attributes.normal.array;
  const lIdxSrc = leafGeo.index.array;
  const lIdx = lVerts < 65535 ? new Uint16Array(lIdxSrc) : new Uint32Array(lIdxSrc);

  for (let i = 0; i < lVerts; i++) {
    const x = lPosSrc[i * 3] * invH;
    const rawY = lPosSrc[i * 3 + 1] * invH;
    const y = Math.max(0.015, rawY);
    const z = lPosSrc[i * 3 + 2] * invH;
    lPos[i * 3] = x;
    lPos[i * 3 + 1] = y;
    lPos[i * 3 + 2] = z;

    // Raw geometric normal of the shoot card
    const gnx = lNormSrc[i * 3];
    const gny = lNormSrc[i * 3 + 1];
    const gnz = lNormSrc[i * 3 + 2];
    const gLen = Math.hypot(gnx, gny, gnz) || 1;
    const rnx = gnx / gLen;
    const rny = gny / gLen;
    const rnz = gnz / gLen;

    // Smooth conical-spherical crown normal transfer for soft volumetric shading
    const rXZ = Math.hypot(x, z);
    const expectedR = Math.max(0.04, crownRadiusEst * (1 - y * 0.86));
    const radFrac = clamp01(rXZ / expectedR);

    const cx = rXZ > 0.0005 ? x / rXZ : 0;
    const cz = rXZ > 0.0005 ? z / rXZ : 0;
    const cy = 0.42 + 0.24 * y;
    const cLen = Math.hypot(cx, cy, cz) || 1;

    let fnx = mix(rnx, cx / cLen, 0.68);
    let fny = mix(Math.max(-0.25, rny), cy / cLen, 0.68);
    let fnz = mix(rnz, cz / cLen, 0.68);
    const fLen = Math.hypot(fnx, fny, fnz) || 1;
    fnx /= fLen;
    fny /= fLen;
    fnz /= fLen;
    lNorm[i * 3] = fnx;
    lNorm[i * 3 + 1] = fny;
    lNorm[i * 3 + 2] = fnz;

    // Organic winter snow distribution:
    // Upper/outer faces of drooping boughs collect frosted snow pillows;
    // sheltered lower/inner needles reveal rich deep Nordic evergreen pine.
    const whorlBand = Math.sin(y * 34.0 + Math.atan2(z, x) * 2.5 + seed * 0.13);
    const clump =
      Math.sin(x * 23.0 + z * 17.0 + seed * 0.37) * Math.cos(y * 27.0 - x * 13.0) * 0.65 +
      whorlBand * 0.35;

    // Combine true card upward tilt + outer exposure + organic snow pillow clumps
    // Tuned so ~68-72% of the crown reveals lush, living Nordic spruce green while
    // ~28-32% on upper/outer sky-facing bough crests holds crisp fluffy winter snow.
    const snowSignal =
      rny * 0.64 +
      radFrac * 0.24 +
      y * 0.14 +
      clump * 0.28 +
      (snowAmount - 0.5) * 0.30;
    const snowMask = smoothstep(0.54, 0.92, snowSignal);

    // Subtle interior ambient occlusion so the crown has deep dark-green heart
    const ao = mix(0.56, 1.0, smoothstep(0.14, 0.86, radFrac) * 0.70 + y * 0.30);

    // Vibrant living Nordic spruce green (linear RGB -> healthy lush pine in daylight)
    const pineR = mix(0.012, 0.028, radFrac) * ao;
    const pineG = mix(0.062, 0.148, radFrac) * ao;
    const pineB = mix(0.025, 0.058, radFrac) * ao;

    // Crisp fluffy winter snow pillows on upper bough ridges (balanced for day & night)
    const snowLight = mix(0.84, 1.0, smoothstep(0.18, 0.95, y) * 0.55 + 0.45 * radFrac);
    const snowR = 0.62 * snowLight;
    const snowG = 0.72 * snowLight;
    const snowB = 0.84 * snowLight;

    // Clean evergreen-to-snow transition without washing out green boughs into grey
    const frostK = snowMask * 0.84;
    lCol[i * 4] = Math.round(clamp01(mix(pineR, snowR, frostK)) * 255);
    lCol[i * 4 + 1] = Math.round(clamp01(mix(pineG, snowG, frostK)) * 255);
    lCol[i * 4 + 2] = Math.round(clamp01(mix(pineB, snowB, frostK)) * 255);
    lCol[i * 4 + 3] = 255;
  }

  return {
    bark: {
      positions: bPos,
      normals: bNorm,
      uvs: barkData.uvs,
      colors: bCol,
      indices: barkData.indices,
    },
    leaf: {
      positions: lPos,
      normals: lNorm,
      uvs: lUv,
      colors: lCol,
      indices: lIdx,
    },
  };
}

/**
 * Build a hidden irregular deep-evergreen inner crown volume (~140 tris) tucked
 * strictly inside the outer needle sprays (radius ~0.40-0.48x outer crown) so
 * spruces read plush and solid without empty sky/snow holes at any distance.
 * Colors match sRGB #132c1d..#1f462d (linear RGB) with light frost near the tip.
 */
function buildInnerEvergreenCore({ crownRadiusEst, baseY = 0.13, topY = 0.95, radiusScale = 0.44, seed = 1 }) {
  const RINGS = 8;
  const SEG = 8;
  const pos = [];
  const col = [];
  const idx = [];

  const pushVert = (x, y, z, r, g, b) => {
    pos.push(x, y, z);
    col.push(
      Math.round(clamp01(r) * 255),
      Math.round(clamp01(g) * 255),
      Math.round(clamp01(b) * 255),
      255,
    );
    return pos.length / 3 - 1;
  };

  const rings = [];
  for (let r = 0; r < RINGS; r++) {
    const f = r / (RINGS - 1);
    const y = mix(baseY, topY - 0.05, f);
    // Taper naturally inside the spruce silhouette with subtle whorl stepping
    const whorl = 1 + 0.13 * Math.sin(f * Math.PI * 5.5 + seed * 0.3);
    const baseR = Math.max(0.014, crownRadiusEst * radiusScale * (1 - f * 0.84) ** 0.92 * whorl);
    const ring = [];
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2 + r * 0.42;
      const lobe = 0.86 + 0.20 * Math.sin(a * 3.0 + r * 1.7 + seed) + 0.08 * Math.cos(a * 2.0 - r * 2.1);
      const rr = baseR * lobe;
      // Linear equivalents of deep Nordic fir green (#132c1d -> #1f462d) + subtle tip frost
      const upK = clamp01(f * 0.72 + (s % 2 === 0 ? 0.14 : 0));
      const tipFrost = smoothstep(0.76, 1.0, f) * 0.34;
      const cr = mix(mix(0.007, 0.016, upK), 0.18, tipFrost);
      const cg = mix(mix(0.026, 0.064, upK), 0.26, tipFrost);
      const cb = mix(mix(0.012, 0.028, upK), 0.24, tipFrost);
      ring.push(pushVert(Math.cos(a) * rr, y + Math.sin(a * 2 + r) * 0.012, Math.sin(a) * rr, cr, cg, cb));
    }
    rings.push(ring);
  }

  // Bottom closure hub & top frosted spire hub
  const botHub = pushVert(0, baseY - 0.01, 0, 0.006, 0.022, 0.010);
  const topHub = pushVert(0, topY, 0, 0.08, 0.16, 0.14);

  for (let s = 0; s < SEG; s++) {
    const n = (s + 1) % SEG;
    // Bottom cap (CCW downward)
    idx.push(botHub, rings[0][s], rings[0][n]);
    // Top cap (CCW outward + upward)
    idx.push(topHub, rings[RINGS - 1][n], rings[RINGS - 1][s]);
  }
  for (let r = 0; r < RINGS - 1; r++) {
    for (let s = 0; s < SEG; s++) {
      const n = (s + 1) % SEG;
      const a = rings[r][s];
      const b = rings[r][n];
      const c = rings[r + 1][n];
      const d = rings[r + 1][s];
      // CCW outward
      idx.push(b, a, d, b, d, c);
    }
  }

  // Smooth outward vertex normals
  const vCount = pos.length / 3;
  const norm = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const abx = pos[b] - pos[a];
    const aby = pos[b + 1] - pos[a + 1];
    const abz = pos[b + 2] - pos[a + 2];
    const acx = pos[c] - pos[a];
    const acy = pos[c + 1] - pos[a + 1];
    const acz = pos[c + 2] - pos[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const k of [a, b, c]) {
      norm[k] += nx;
      norm[k + 1] += ny;
      norm[k + 2] += nz;
    }
  }
  for (let i = 0; i < vCount; i++) {
    const x = norm[i * 3];
    const y = norm[i * 3 + 1];
    const z = norm[i * 3 + 2];
    const len = Math.hypot(x, y, z) || 1;
    norm[i * 3] = x / len;
    norm[i * 3 + 1] = y / len;
    norm[i * 3 + 2] = z / len;
  }

  return {
    positions: new Float32Array(pos),
    normals: norm,
    colors: new Uint8Array(col),
    indices: new Uint16Array(idx),
  };
}

function addPrimitive(doc, buffer, data, material) {
  const prim = doc.createPrimitive();
  prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(data.positions).setBuffer(buffer));
  prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(data.normals).setBuffer(buffer));
  if (data.uvs) {
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(data.uvs).setBuffer(buffer));
  }
  if (data.colors) {
    const colorAcc = doc
      .createAccessor()
      .setType(data.colors instanceof Uint8Array ? 'VEC4' : 'VEC3')
      .setNormalized(data.colors instanceof Uint8Array)
      .setArray(data.colors)
      .setBuffer(buffer);
    prim.setAttribute('COLOR_0', colorAcc);
  }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(data.indices).setBuffer(buffer));
  prim.setMaterial(material);
  return prim;
}

async function main() {
  const entry = path.join(PROC_TREE_DIR, 'src', 'index.js');
  if (!fs.existsSync(entry)) {
    throw new Error(`ProcThreeTree not found at ${PROC_TREE_DIR}. Pass --proc-three-tree <dir>.`);
  }
  const ptt = await import(pathToFileURL(entry).href);

  // Shared high-clarity winter spruce needle atlas (from Blue Spruce longer needles, snow habit)
  const leafRes = 256;
  const leafMaps = ptt.generateMaps(
    {
      species: 'Blue Spruce',
      habit: 'snow',
      seed: 755,
      resolution: leafRes,
      barkResolution: 256,
    },
    'leaf',
  );
  const processedLeafRgba = postProcessLeafAtlas(leafMaps.albedo.image.data, leafRes);
  const leafPngBytes = encodePng(leafRes, leafRes, processedLeafRgba, 4);

  // Shared scaly winter spruce bark texture (from Norway Spruce, minimal winter moss)
  const barkRes = 256;
  const barkMaps = ptt.generateMaps(
    {
      species: 'Norway Spruce',
      habit: 'natural',
      seed: 2203,
      bark: '#665042',
      lichen: 0.04,
      weathering: 0.42,
      barkResolution: barkRes,
    },
    'bark',
  );
  const barkEncoded = encodeOpaqueBarkTexture(barkMaps.albedo.image.data, barkRes);

  // Variant 1: SpruceFull — lush, dense snow-laden Norway Spruce
  const fullRecipe = {
    species: 'Norway Spruce',
    habit: 'snow',
    seed: 2203,
    start: 0.10,
    spread: 0.28,
    branches: 54,
    forks: 7,
    droop: 0.38,
    leafSize: 0.31,
    density: 1.95,
    resolution: 256,
    barkResolution: 256,
  };
  const fullTree = ptt.createTree(fullRecipe);
  const fullLod = ptt.createMeshLOD(fullTree, 0.0049);
  const fullBarkRaw = buildSkeletonBark(fullTree.children[0].geometry, {
    trunkRows: 9,
    trunkCols: 6,
    branchRows: 2,
    branchCols: 3,
    maxLevel: 1,
  });
  const fullData = normalizeAndShadeVariant(fullBarkRaw, fullLod.children[1].geometry, {
    seed: 2203,
    snowAmount: 0.44,
    crownRadiusEst: 0.30,
  });
  fullData.core = buildInnerEvergreenCore({
    crownRadiusEst: 0.30,
    baseY: 0.12,
    topY: 0.95,
    radiusScale: 0.45,
    seed: 2203,
  });
  fullLod.dispose();
  fullTree.dispose();

  // Variant 2: SpruceTall — dense slender Nordic alpine Black Spruce spire
  const tallRecipe = {
    species: 'Black Spruce',
    habit: 'snow',
    seed: 2345,
    start: 0.10,
    spread: 0.18,
    branches: 50,
    forks: 6,
    droop: 0.32,
    leafSize: 0.29,
    density: 1.95,
    resolution: 256,
    barkResolution: 256,
  };
  const tallTree = ptt.createTree(tallRecipe);
  const tallLod = ptt.createMeshLOD(tallTree, 0.0049);
  const tallBarkRaw = buildSkeletonBark(tallTree.children[0].geometry, {
    trunkRows: 9,
    trunkCols: 6,
    branchRows: 2,
    branchCols: 3,
    maxLevel: 1,
  });
  const tallData = normalizeAndShadeVariant(tallBarkRaw, tallLod.children[1].geometry, {
    seed: 2345,
    snowAmount: 0.42,
    crownRadiusEst: 0.22,
  });
  tallData.core = buildInnerEvergreenCore({
    crownRadiusEst: 0.22,
    baseY: 0.13,
    topY: 0.95,
    radiusScale: 0.44,
    seed: 2345,
  });
  tallLod.dispose();
  tallTree.dispose();

  // Variant 3: SpruceFar — dense ProcThreeTree low-LOD needle spruce (~1,050-1,200 tris)
  // with built-in deep evergreen inner crown core so mid/far trees stay lush and solid.
  const farRecipe = {
    species: 'Norway Spruce',
    habit: 'snow',
    seed: 2291,
    start: 0.09,
    spread: 0.26,
    branches: 46,
    forks: 6,
    droop: 0.36,
    leafSize: 0.39,
    density: 1.90,
    resolution: 256,
    barkResolution: 256,
  };
  const farTree = ptt.createTree(farRecipe);
  const farLod = ptt.createMeshLOD(farTree, 0.0024);
  const farBarkRaw = buildSkeletonBark(farTree.children[0].geometry, {
    trunkRows: 6,
    trunkCols: 5,
    branchRows: 1,
    branchCols: 3,
    maxLevel: 0,
  });
  const farData = normalizeAndShadeVariant(farBarkRaw, farLod.children[1].geometry, {
    seed: 2291,
    snowAmount: 0.42,
    crownRadiusEst: 0.28,
  });
  farData.core = buildInnerEvergreenCore({
    crownRadiusEst: 0.28,
    baseY: 0.11,
    topY: 0.95,
    radiusScale: 0.46,
    seed: 2291,
  });
  farLod.dispose();
  farTree.dispose();

  // Assemble clean glTF 2.0 binary via @gltf-transform/core
  const doc = new Document();
  const buffer = doc.createBuffer('winter-spruces-buf');
  const scene = doc.createScene('WinterSpruces');

  const leafTex = doc
    .createTexture('Tex_SpruceLeaf')
    .setMimeType('image/png')
    .setImage(new Uint8Array(leafPngBytes));
  const barkTex = doc
    .createTexture('Tex_SpruceBark')
    .setMimeType(barkEncoded.mimeType)
    .setImage(new Uint8Array(barkEncoded.bytes));

  const matBark = doc
    .createMaterial('Mat_SpruceBark')
    .setBaseColorTexture(barkTex)
    .setBaseColorFactor([1, 1, 1, 1])
    .setRoughnessFactor(0.92)
    .setMetallicFactor(0.0)
    .setDoubleSided(false);

  const matCore = doc
    .createMaterial('Mat_SpruceCore')
    .setBaseColorFactor([1, 1, 1, 1])
    .setRoughnessFactor(0.95)
    .setMetallicFactor(0.0)
    .setDoubleSided(false);

  const matLeaf = doc
    .createMaterial('Mat_SpruceLeaf')
    .setBaseColorTexture(leafTex)
    .setBaseColorFactor([1, 1, 1, 1])
    .setRoughnessFactor(0.88)
    .setMetallicFactor(0.0)
    .setAlphaMode('MASK')
    .setAlphaCutoff(0.28)
    .setDoubleSided(true);

  const addSpruceGroup = (name, data) => {
    const group = doc.createNode(name);
    const barkMesh = doc
      .createMesh(`${name}_Bark`)
      .addPrimitive(addPrimitive(doc, buffer, data.bark, matBark));
    const coreMesh = doc
      .createMesh(`${name}_Core`)
      .addPrimitive(addPrimitive(doc, buffer, data.core, matCore));
    const leafMesh = doc
      .createMesh(`${name}_Leaf`)
      .addPrimitive(addPrimitive(doc, buffer, data.leaf, matLeaf));
    group.addChild(doc.createNode(`${name}_Bark`).setMesh(barkMesh));
    group.addChild(doc.createNode(`${name}_Core`).setMesh(coreMesh));
    group.addChild(doc.createNode(`${name}_Leaf`).setMesh(leafMesh));
    scene.addChild(group);
  };

  addSpruceGroup('SpruceFull', fullData);
  addSpruceGroup('SpruceTall', tallData);
  addSpruceGroup('SpruceFar', farData);

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const glbBytes = await io.writeBinary(doc);
  fs.mkdirSync(path.dirname(OUT_GLB), { recursive: true });
  fs.writeFileSync(OUT_GLB, glbBytes);

  const stats = {
    outGlb: path.relative(ROOT, OUT_GLB),
    uncompressedBytes: glbBytes.byteLength,
    textures: {
      leafPng: `${leafRes}x${leafRes} (${leafPngBytes.byteLength.toLocaleString()} B)`,
      bark: `${barkRes}x${barkRes} ${barkEncoded.mimeType} (${barkEncoded.bytes.byteLength.toLocaleString()} B)`,
    },
    variants: {
      SpruceFull: {
        barkTris: fullData.bark.indices.length / 3,
        coreTris: fullData.core.indices.length / 3,
        leafTris: fullData.leaf.indices.length / 3,
        totalTris:
          (fullData.bark.indices.length + fullData.core.indices.length + fullData.leaf.indices.length) / 3,
      },
      SpruceTall: {
        barkTris: tallData.bark.indices.length / 3,
        coreTris: tallData.core.indices.length / 3,
        leafTris: tallData.leaf.indices.length / 3,
        totalTris:
          (tallData.bark.indices.length + tallData.core.indices.length + tallData.leaf.indices.length) / 3,
      },
      SpruceFar: {
        barkTris: farData.bark.indices.length / 3,
        coreTris: farData.core.indices.length / 3,
        leafTris: farData.leaf.indices.length / 3,
        totalTris:
          (farData.bark.indices.length + farData.core.indices.length + farData.leaf.indices.length) / 3,
      },
    },
  };
  console.log('[build-winter-spruces] generated:', JSON.stringify(stats, null, 2));
}

main().catch((err) => {
  console.error('[build-winter-spruces] failed:', err);
  process.exit(1);
});
