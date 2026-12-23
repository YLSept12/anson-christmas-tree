import type { Context } from 'hono';

export type BodyReadResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly status: 413; readonly error: string };

export async function readBodyLimited(c: Context, maxBytes: number): Promise<BodyReadResult> {
  const lenHeader = c.req.header('content-length');
  if (lenHeader) {
    const declared = Number.parseInt(lenHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, status: 413, error: '请求体过大。' };
    }
  }

  const stream = c.req.raw.body;
  if (!stream) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, status: 413, error: '请求体过大。' };
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

export type JsonReadResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string };

export async function readJsonBodyLimited(c: Context, maxBytes: number): Promise<JsonReadResult> {
  const body = await readBodyLimited(c, maxBytes);
  if (!body.ok) return body;
  const text = Buffer.from(body.bytes).toString('utf8');
  if (!text.trim()) {
    return { ok: true, data: {} };
  }
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: '请求格式不对。' };
  }
}
