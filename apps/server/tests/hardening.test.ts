import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';
import { createChallengeStore } from '../src/infra/challenges.js';
import { migrateDatabase, openDatabase } from '../src/infra/db.js';
import { createRateLimiter } from '../src/infra/limiter.js';
import { createSseHub } from '../src/infra/sse.js';
import { type OrnamentRecord, createAppStore } from '../src/infra/store.js';

describe('infra/limiter FIFO eviction', () => {
  it('evicts only the oldest key at capacity instead of clearing active bans', () => {
    let nowMs = 1_000_000;
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      maxKeys: 3,
      now: () => nowMs,
    });

    // Oldest key has 1 hit; next two keys are blocked (2 hits each).
    limiter.isLimited('oldest-ip');
    limiter.isLimited('banned-a');
    limiter.isLimited('banned-a');
    limiter.isLimited('banned-b');
    limiter.isLimited('banned-b');

    expect(limiter.isBlocked('banned-a')).toBe(true);
    expect(limiter.isBlocked('banned-b')).toBe(true);

    // Adding a 4th key triggers overflow: only oldest-ip should be evicted.
    nowMs += 100;
    limiter.isLimited('attacker-new');

    expect(limiter.isBlocked('banned-a')).toBe(true);
    expect(limiter.isBlocked('banned-b')).toBe(true);
    expect(limiter.isBlocked('attacker-new')).toBe(false);
    // oldest-ip was evicted, so a single new hit only puts it at 1/2 (not blocked).
    limiter.isLimited('oldest-ip');
    expect(limiter.isBlocked('oldest-ip')).toBe(false);
  });
});

describe('infra/challenges peek and FIFO eviction', () => {
  it('peeks without consuming, rejects mismatched kinds safely, and evicts oldest entries first', () => {
    let nowMs = 2_000_000;
    const store = createChallengeStore(() => nowMs, { maxChallenges: 3 });

    const id1 = store.issue('setup', { secret: 's1' }, 10_000);
    const id2 = store.issue('setup', { secret: 's2' }, 10_000);
    const id3 = store.issue('passkey_login', { secret: 's3' }, 10_000);

    // peek does not remove matching entry and does not burn mismatched kind.
    expect(store.peek<{ secret: string }>('setup', id1)).toEqual({ secret: 's1' });
    expect(store.peek<{ secret: string }>('passkey_login', id1)).toBeNull();
    expect(store.consume<{ secret: string }>('passkey_login', id1)).toBeNull();
    expect(store.peek<{ secret: string }>('setup', id1)).toEqual({ secret: 's1' });

    // Issuing a 4th challenge evicts only id1 (oldest), preserving id2 and id3.
    const id4 = store.issue('setup', { secret: 's4' }, 10_000);
    expect(store.peek('setup', id1)).toBeNull();
    expect(store.peek('setup', id2)).toEqual({ secret: 's2' });
    expect(store.peek('passkey_login', id3)).toEqual({ secret: 's3' });
    expect(store.peek('setup', id4)).toEqual({ secret: 's4' });

    // consume is atomic single-use.
    expect(store.consume('setup', id2)).toEqual({ secret: 's2' });
    expect(store.consume('setup', id2)).toBeNull();

    // Expired entries are purged on peek.
    nowMs += 10_001;
    expect(store.peek('setup', id4)).toBeNull();
  });
});

describe('infra/sse connection limits and cleanup', () => {
  it('releases IP slots when broadcast send throws', () => {
    const hub = createSseHub({ heartbeatMs: 0, maxClientsPerIp: 1, maxClientsGlobal: 2 });
    const badClient = {
      send() {
        throw new Error('broken pipe');
      },
      close() {},
    };
    const sub1 = hub.trySubscribe(badClient, '10.0.0.1');
    expect(sub1.ok).toBe(true);
    expect(hub.trySubscribe({ send() {}, close() {} }, '10.0.0.1').ok).toBe(false);

    hub.broadcast({ type: 'letter:created', count: 1 });
    expect(hub.size).toBe(0);

    const sub2 = hub.trySubscribe({ send() {}, close() {} }, '10.0.0.1');
    expect(sub2.ok).toBe(true);
    hub.closeAll();
    expect(hub.size).toBe(0);
  });
});

describe('infra/store insertWithQuotaCheck', () => {
  it('enforces maxPerDevice and maxTotal atomically inside a transaction', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-quota-'));
    const config = parseConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      QUIZ_FILE: path.resolve(process.cwd(), 'config', 'quiz.example.json'),
    });
    const db = openDatabase(config.dbPath);
    migrateDatabase(db);
    const store = createAppStore(db, config);

    const makeRecord = (id: string, deviceHash: string): OrnamentRecord => ({
      id,
      deviceHash,
      type: 'ball',
      color: 'gold',
      name: null,
      anonymous: true,
      height: 0.4,
      theta: 0.5,
      radius: 1.0,
      score: 7,
      system: false,
      blessing: null,
      photoFile: null,
      createdAt: '2026-12-24T00:00:00.000Z',
    });

    try {
      expect(
        store.ornaments.insertWithQuotaCheck(makeRecord('o1', 'dev-a'), {
          maxPerDevice: 2,
          maxTotal: 3,
        }),
      ).toBe('ok');
      expect(
        store.ornaments.insertWithQuotaCheck(makeRecord('o2', 'dev-a'), {
          maxPerDevice: 2,
          maxTotal: 3,
        }),
      ).toBe('ok');
      expect(
        store.ornaments.insertWithQuotaCheck(makeRecord('o3', 'dev-a'), {
          maxPerDevice: 2,
          maxTotal: 3,
        }),
      ).toBe('device_limit');
      expect(
        store.ornaments.insertWithQuotaCheck(makeRecord('o4', 'dev-b'), {
          maxPerDevice: 2,
          maxTotal: 3,
        }),
      ).toBe('ok');
      expect(
        store.ornaments.insertWithQuotaCheck(makeRecord('o5', 'dev-c'), {
          maxPerDevice: 2,
          maxTotal: 3,
        }),
      ).toBe('total_limit');
      expect(store.ornaments.count()).toBe(3);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
