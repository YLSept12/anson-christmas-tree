import fs from 'node:fs';
import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

export interface PngStructureComparison {
  readonly width: number;
  readonly height: number;
  readonly grid: number;
  readonly maeRgb: number;
  readonly maxCellDiff: number;
  readonly baselineDarkRatio: number;
  readonly actualDarkRatio: number;
  readonly baselineBrightRatio: number;
  readonly actualBrightRatio: number;
  readonly baselineWarmGoldRatio: number;
  readonly actualWarmGoldRatio: number;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Pure Node PNG decoder supporting 8-bit non-interlaced grayscale, RGB,
 * grayscale+alpha, and RGBA images across all five PNG scanline filters.
 */
export function decodePng(filePath: string): DecodedPng {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error(`Invalid PNG signature: ${filePath}`);
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Buffer[] = [];

  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) {
      throw new Error(`Truncated PNG chunk ${type} in ${filePath}`);
    }
    const chunk = buf.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8] ?? 0;
      colorType = chunk[9] ?? 0;
      interlace = chunk[12] ?? 0;
    } else if (type === 'IDAT') {
      idatChunks.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0) {
    throw new Error(`Missing IHDR dimensions in ${filePath}`);
  }
  if (bitDepth !== 8 || interlace !== 0) {
    throw new Error(
      `Unsupported PNG format in ${filePath} (bitDepth=${bitDepth}, interlace=${interlace})`,
    );
  }

  const bpp =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (bpp === 0) {
    throw new Error(`Unsupported PNG colorType=${colorType} in ${filePath}`);
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const rowBytes = width * bpp;
  const stride = rowBytes + 1;
  if (inflated.length < height * stride) {
    throw new Error(`Unexpected inflated PNG length in ${filePath}`);
  }

  const raw = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * stride] ?? 0;
    const srcOff = y * stride + 1;
    const dstOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const filt = inflated[srcOff + x] ?? 0;
      const a = x >= bpp ? (raw[dstOff + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (raw[prevOff + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (raw[prevOff + x - bpp] ?? 0) : 0;

      let val = filt;
      if (filter === 1) {
        val = (filt + a) & 0xff;
      } else if (filter === 2) {
        val = (filt + b) & 0xff;
      } else if (filter === 3) {
        val = (filt + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        val = (filt + paethPredictor(a, b, c)) & 0xff;
      } else if (filter !== 0) {
        throw new Error(`Unknown PNG scanline filter=${filter} in ${filePath}`);
      }
      raw[dstOff + x] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  if (colorType === 6) {
    rgba.set(raw);
  } else if (colorType === 2) {
    for (let i = 0, j = 0; i < raw.length; i += 3, j += 4) {
      rgba[j] = raw[i] ?? 0;
      rgba[j + 1] = raw[i + 1] ?? 0;
      rgba[j + 2] = raw[i + 2] ?? 0;
      rgba[j + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0, j = 0; i < raw.length; i += 2, j += 4) {
      const lum = raw[i] ?? 0;
      rgba[j] = lum;
      rgba[j + 1] = lum;
      rgba[j + 2] = lum;
      rgba[j + 3] = raw[i + 1] ?? 255;
    }
  } else {
    for (let i = 0, j = 0; i < raw.length; i += 1, j += 4) {
      const lum = raw[i] ?? 0;
      rgba[j] = lum;
      rgba[j + 1] = lum;
      rgba[j + 2] = lum;
      rgba[j + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function computeImageStats(img: DecodedPng, grid: number) {
  const { width, height, rgba } = img;
  const cells = new Float64Array(grid * grid * 3);
  for (let gy = 0; gy < grid; gy++) {
    const y0 = Math.floor((gy * height) / grid);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / grid));
    for (let gx = 0; gx < grid; gx++) {
      const x0 = Math.floor((gx * width) / grid);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / grid));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4;
          sr += rgba[i] ?? 0;
          sg += rgba[i + 1] ?? 0;
          sb += rgba[i + 2] ?? 0;
          count += 1;
        }
      }
      const ci = (gy * grid + gx) * 3;
      cells[ci] = sr / count;
      cells[ci + 1] = sg / count;
      cells[ci + 2] = sb / count;
    }
  }

  const totalPixels = width * height;
  let dark = 0;
  let bright = 0;
  let warmGold = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i] ?? 0;
    const g = rgba[i + 1] ?? 0;
    const b = rgba[i + 2] ?? 0;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum < 25) dark += 1;
    if (lum > 235) bright += 1;
    if (r > 160 && g > 110 && r > b + 35) warmGold += 1;
  }

  return {
    cells,
    darkRatio: dark / totalPixels,
    brightRatio: bright / totalPixels,
    warmGoldRatio: warmGold / totalPixels,
  };
}

/**
 * Cross-platform structural image comparison against a baseline PNG.
 * Downsamples to a grid to stay immune to OS font anti-aliasing and dynamic
 * snowfall frames while reliably catching black/white screens, layout shifts,
 * missing hero geometry, or broken themes.
 */
export function comparePngStructure(
  baselinePath: string,
  actualPath: string,
  grid = 48,
): PngStructureComparison {
  const baseline = decodePng(baselinePath);
  const actual = decodePng(actualPath);
  if (baseline.width !== actual.width || baseline.height !== actual.height) {
    throw new Error(
      `PNG dimension mismatch: baseline=${baseline.width}x${baseline.height}, actual=${actual.width}x${actual.height}`,
    );
  }

  const bStats = computeImageStats(baseline, grid);
  const aStats = computeImageStats(actual, grid);

  let sumDiff = 0;
  let maxCellDiff = 0;
  for (let i = 0; i < bStats.cells.length; i += 3) {
    const dr = Math.abs((bStats.cells[i] ?? 0) - (aStats.cells[i] ?? 0));
    const dg = Math.abs((bStats.cells[i + 1] ?? 0) - (aStats.cells[i + 1] ?? 0));
    const db = Math.abs((bStats.cells[i + 2] ?? 0) - (aStats.cells[i + 2] ?? 0));
    sumDiff += dr + dg + db;
    const cellAvg = (dr + dg + db) / 3;
    if (cellAvg > maxCellDiff) maxCellDiff = cellAvg;
  }

  return {
    width: actual.width,
    height: actual.height,
    grid,
    maeRgb: sumDiff / bStats.cells.length,
    maxCellDiff,
    baselineDarkRatio: bStats.darkRatio,
    actualDarkRatio: aStats.darkRatio,
    baselineBrightRatio: bStats.brightRatio,
    actualBrightRatio: aStats.brightRatio,
    baselineWarmGoldRatio: bStats.warmGoldRatio,
    actualWarmGoldRatio: aStats.warmGoldRatio,
  };
}
