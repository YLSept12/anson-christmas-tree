import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { migrateDatabase, openDatabase } from './infra/db.js';
import { createPhotoStorage } from './infra/photos.js';
import { DEFAULT_SSE_HEARTBEAT_MS, createSseHub } from './infra/sse.js';
import { createAppStore } from './infra/store.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
migrateDatabase(db);

const store = createAppStore(db, config);
store.ensureSeeded();

const photoStorage = createPhotoStorage(config.photosDir);
const sseHub = createSseHub(DEFAULT_SSE_HEARTBEAT_MS);

const bootWallMs = Date.now();
const testAnchorMs = !config.isProduction ? config.testServerNowMs : null;
const now =
  testAnchorMs !== null ? () => testAnchorMs + (Date.now() - bootWallMs) : () => Date.now();

const app = createApp({ db, config, store, photoStorage, sseHub, now });

const server = serve(
  {
    fetch: app.fetch,
    hostname: config.host,
    port: config.port,
  },
  (info) => {
    console.log(`Anson's Christmas Tree v2 listening on http://${config.host}:${info.port}`);
  },
);

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);
  sseHub.closeAll();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => {
    db.close();
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
