const TARGET_SIZE = 384;
const MAX_BYTES = 256 * 1024;

export interface ProcessedPhoto {
  readonly blob: Blob;
  readonly bytes: number;
  readonly previewUrl: string;
}

interface DecodedImage {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly close: () => void;
}

async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      try {
        const bmp = await createImageBitmap(file);
        return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
      } catch {
        // Fall through to HTMLImageElement decoder
      }
    }
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('invalid reader output'));
    };
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('decode failed'));
    el.src = dataUrl;
  });

  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    close: () => {},
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('toBlob returned null'));
      },
      'image/jpeg',
      quality,
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('preview encode failed'));
    };
    reader.onerror = () => reject(new Error('preview encode failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Center-crop an image file into a 384x384 JPEG with warm cream backdrop
 * (prevents transparent PNGs turning black) and adaptive quality <= 256 KB.
 */
export async function processPhotoFile(file: File): Promise<ProcessedPhoto> {
  const decoded = await decodeImageFile(file);
  try {
    const side = Math.min(decoded.width, decoded.height);
    if (!side || side < 1) {
      throw new Error('invalid image dimensions');
    }
    const sx = (decoded.width - side) / 2;
    const sy = (decoded.height - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas unavailable');
    }
    ctx.fillStyle = '#f4ead4';
    ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

    let blob = await canvasToJpegBlob(canvas, 0.82);
    if (blob.size > 160 * 1024) {
      blob = await canvasToJpegBlob(canvas, 0.68);
    }
    if (blob.size > 250 * 1024) {
      blob = await canvasToJpegBlob(canvas, 0.55);
    }
    if (!blob.size || blob.size > MAX_BYTES) {
      throw new Error('compressed image too large');
    }

    const previewUrl = await blobToDataUrl(blob);
    return { blob, bytes: blob.size, previewUrl };
  } finally {
    decoded.close();
  }
}
