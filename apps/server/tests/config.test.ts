import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';

describe('parseConfig', () => {
  it('returns safe defaults when env is empty', () => {
    const cfg = parseConfig({});
    expect(cfg.port).toBe(3000);
    expect(cfg.host).toBe('0.0.0.0');
    expect(cfg.trustProxy).toBe(false);
    expect(cfg.allowSimTime).toBe(false);
    expect(cfg.nodeEnv).toBe('development');
    expect(cfg.isProduction).toBe(false);
    expect(cfg.dbPath).toBe(path.join(cfg.dataDir, 'xtree.db'));
  });

  it('parses valid explicit environment variables', () => {
    const cfg = parseConfig({
      PORT: '8080',
      HOST: '127.0.0.1',
      DATA_DIR: './tmp-data',
      TRUST_PROXY: '1',
      ALLOW_SIM_TIME: '1',
      NODE_ENV: 'production',
    });
    expect(cfg.port).toBe(8080);
    expect(cfg.host).toBe('127.0.0.1');
    expect(cfg.trustProxy).toBe(true);
    expect(cfg.allowSimTime).toBe(true);
    expect(cfg.nodeEnv).toBe('production');
    expect(cfg.isProduction).toBe(true);
  });

  it('parses TEST_SERVER_NOW_MS only in non-production and ignores it in production', () => {
    const devCfg = parseConfig({
      NODE_ENV: 'test',
      TEST_SERVER_NOW_MS: '1798200000000',
    });
    expect(devCfg.testServerNowMs).toBe(1_798_200_000_000);

    const prodCfg = parseConfig({
      NODE_ENV: 'production',
      TEST_SERVER_NOW_MS: '1798200000000',
    });
    expect(prodCfg.isProduction).toBe(true);
    expect(prodCfg.testServerNowMs).toBeNull();
  });

  it('fails fast on invalid PORT, TRUST_PROXY, or NODE_ENV', () => {
    expect(() => parseConfig({ PORT: '0' })).toThrow(/Invalid server configuration/);
    expect(() => parseConfig({ PORT: '70000' })).toThrow(/Invalid server configuration/);
    expect(() => parseConfig({ PORT: 'abc' })).toThrow(/Invalid server configuration/);
    expect(() => parseConfig({ TRUST_PROXY: 'yes' })).toThrow(/Invalid server configuration/);
    expect(() => parseConfig({ ALLOW_SIM_TIME: 'yes' })).toThrow(/Invalid server configuration/);
    expect(() => parseConfig({ NODE_ENV: 'staging' })).toThrow(/Invalid server configuration/);
  });
});
