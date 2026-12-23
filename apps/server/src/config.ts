import path from 'node:path';
import { z } from 'zod';

const envBooleanSchema = z
  .enum(['0', '1', 'true', 'false'])
  .optional()
  .transform((value) => value === '1' || value === 'true');

const configSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  DATA_DIR: z.string().trim().min(1).optional(),
  TRUST_PROXY: envBooleanSchema,
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly dataDir: string;
  readonly dbPath: string;
  readonly trustProxy: boolean;
  readonly nodeEnv: 'development' | 'production' | 'test';
  readonly isProduction: boolean;
}

export function parseConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const parsed = configSchema.safeParse({
    PORT: env.PORT,
    HOST: env.HOST,
    DATA_DIR: env.DATA_DIR,
    TRUST_PROXY: env.TRUST_PROXY,
    NODE_ENV: env.NODE_ENV,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server configuration: ${details}`);
  }

  const dataDir = path.resolve(parsed.data.DATA_DIR ?? path.join(process.cwd(), 'data'));

  return {
    port: parsed.data.PORT,
    host: parsed.data.HOST,
    dataDir,
    dbPath: path.join(dataDir, 'xtree.db'),
    trustProxy: parsed.data.TRUST_PROXY,
    nodeEnv: parsed.data.NODE_ENV,
    isProduction: parsed.data.NODE_ENV === 'production',
  };
}

export function loadConfig(): ServerConfig {
  return parseConfig(process.env);
}
