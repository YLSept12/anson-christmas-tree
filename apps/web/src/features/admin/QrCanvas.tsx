import { useEffect, useRef } from 'preact/hooks';
import { encode } from 'uqr';

interface QrCanvasProps {
  readonly value: string;
  readonly label?: string;
}

/**
 * Pure local QR renderer using uqr matrix encoder + HTML5 <canvas>.
 * Zero external requests, zero inline styles (strict CSP compliant).
 */
export function QrCanvas({ value, label = '验证器二维码' }: QrCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;
    const matrix = encode(value, { ecc: 'M', border: 2 });
    const size = matrix.size;
    const scale = Math.max(4, Math.floor(200 / size));
    const dim = size * scale;
    canvas.width = dim;
    canvas.height = dim;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#fdf6e7';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#0b1026';

    for (let row = 0; row < size; row++) {
      const cells = matrix.data[row];
      if (!cells) continue;
      for (let col = 0; col < size; col++) {
        if (cells[col]) {
          ctx.fillRect(col * scale, row * scale, scale, scale);
        }
      }
    }
  }, [value]);

  return (
    <div class="qr-frame">
      <canvas ref={canvasRef} class="qr-canvas" role="img" aria-label={label} />
    </div>
  );
}
