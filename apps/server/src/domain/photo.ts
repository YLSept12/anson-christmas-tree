import { MAX_PHOTO_BYTES, PHOTO_MIME } from '@anson-tree/shared';

export interface DetectedImageFormat {
  readonly ext: keyof typeof PHOTO_MIME;
  readonly mime: (typeof PHOTO_MIME)[keyof typeof PHOTO_MIME];
}

export function detectImageFormat(bytes: Uint8Array): DetectedImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: PHOTO_MIME.jpg };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mime: PHOTO_MIME.png };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return { ext: 'webp', mime: PHOTO_MIME.webp };
  }
  return null;
}

export type PhotoValidationResult =
  | { readonly ok: true; readonly format: DetectedImageFormat }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

export function validatePhotoBytes(bytes: Uint8Array): PhotoValidationResult {
  if (bytes.byteLength === 0) {
    return { ok: false, status: 400, error: '相片为空，请重新选择。' };
  }
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    return { ok: false, status: 413, error: '相片太大啦（上限 256 KB），换一张再试试吧。' };
  }
  const format = detectImageFormat(bytes);
  if (!format) {
    return { ok: false, status: 400, error: '只支持真实的 JPEG、PNG 或 WebP 图片。' };
  }
  return { ok: true, format };
}
