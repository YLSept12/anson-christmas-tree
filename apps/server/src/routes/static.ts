import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES } from '@anson-tree/shared';
import { type Context, Hono } from 'hono';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function isImmutableAsset(relPath: string, ext: string): boolean {
  if (relPath.startsWith('/fonts/')) {
    return true;
  }
  return relPath.startsWith('/assets/') && (ext === '.js' || ext === '.css');
}

function computeWeakEtag(stat: fs.Stats): string {
  return `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
}

function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header.split(',').some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === etag || trimmed === '*';
  });
}

function extractRawPathname(rawUrl: string): string {
  const schemeIdx = rawUrl.indexOf('://');
  const afterHost = schemeIdx >= 0 ? rawUrl.indexOf('/', schemeIdx + 3) : rawUrl.indexOf('/');
  if (afterHost < 0) return '/';
  const queryIdx = rawUrl.indexOf('?', afterHost);
  const hashIdx = rawUrl.indexOf('#', afterHost);
  let end = rawUrl.length;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return rawUrl.slice(afterHost, end);
}

function hasTraversalToken(rawPathname: string): boolean {
  const lower = rawPathname.toLowerCase();
  return (
    lower.includes('..') ||
    lower.includes('%2e') ||
    lower.includes('%252e') ||
    lower.includes('\\') ||
    lower.includes('%5c') ||
    lower.includes('\0') ||
    lower.includes('%00')
  );
}

export function createStaticRoute(webDistDir: string): Hono {
  const router = new Hono();
  const resolvedRoot = path.resolve(webDistDir);

  async function serveStatic(c: Context, isHead: boolean) {
    const rawPathname = extractRawPathname(c.req.raw.url);

    // Keep /api/* strictly reserved for API routes and JSON 404 responses.
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) {
      return c.notFound();
    }

    if (hasTraversalToken(rawPathname)) {
      return c.json({ error: 'Forbidden', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    if (!fs.existsSync(resolvedRoot)) {
      return c.notFound();
    }

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(rawPathname);
    } catch {
      return c.json({ error: 'Bad Request', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    if (decodedPath.includes('..') || decodedPath.includes('\\') || decodedPath.includes('\0')) {
      return c.json({ error: 'Forbidden', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    let mappedPath = decodedPath;
    if (mappedPath === '/') {
      mappedPath = '/index.html';
    } else if (mappedPath === '/admin' || mappedPath === '/admin/') {
      mappedPath = '/admin.html';
    }

    const relativeTarget = mappedPath.replace(/^\/+/, '');
    const targetPath = path.resolve(resolvedRoot, relativeTarget);
    const rootPrefix = resolvedRoot.endsWith(path.sep)
      ? resolvedRoot
      : `${resolvedRoot}${path.sep}`;

    if (targetPath !== resolvedRoot && !targetPath.startsWith(rootPrefix)) {
      return c.json({ error: 'Forbidden', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(targetPath);
    } catch {
      return c.notFound();
    }

    if (!stat.isFile()) {
      return c.notFound();
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const immutable = isImmutableAsset(mappedPath, ext);

    c.header('Content-Type', contentType);
    if (immutable) {
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      const etag = computeWeakEtag(stat);
      c.header('Cache-Control', 'no-cache');
      c.header('ETag', etag);
      if (matchesIfNoneMatch(c.req.header('if-none-match'), etag)) {
        return c.body(null, 304);
      }
    }

    c.header('Content-Length', String(stat.size));
    if (isHead) {
      return c.body(null, 200);
    }

    const bytes = await fs.promises.readFile(targetPath);
    return c.body(new Uint8Array(bytes), 200);
  }

  router.get('*', (c) => serveStatic(c, false));
  router.on('HEAD', '*', (c) => serveStatic(c, true));

  return router;
}
