import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  ALLOW_SIM_TIME: envBooleanSchema,
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  QUIZ_FILE: z.string().trim().min(1).optional(),
  CABIN_FILE: z.string().trim().min(1).optional(),
  WEB_DIST_DIR: z.string().trim().min(1).optional(),
  QUIZ_SECRET: z.string().min(1).optional(),
  DEVICE_SECRET: z.string().min(1).optional(),
  CABIN_PASSWORD_HASH: z.string().trim().optional(),
  RP_ID: z.string().trim().min(1).default('localhost'),
  RP_NAME: z.string().trim().min(1).default("Anson's Christmas Tree"),
  RP_ORIGIN: z.string().trim().min(1).default('http://localhost:5173,http://localhost:3000'),
});

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly dataDir: string;
  readonly dbPath: string;
  readonly photosDir: string;
  readonly voicesDir: string;
  readonly trustProxy: boolean;
  readonly allowSimTime: boolean;
  readonly testServerNowMs: number | null;
  readonly nodeEnv: 'development' | 'production' | 'test';
  readonly isProduction: boolean;
  readonly quizSeedFile: string;
  readonly quizExampleFile: string;
  readonly cabinSeedFile: string;
  readonly webDistDir: string;
  readonly quizSecretEnv: string;
  readonly deviceSecretEnv: string;
  readonly cabinPasswordHashEnv: string;
  readonly rpId: string;
  readonly rpName: string;
  readonly rpOrigins: readonly string[];
}

const DEFAULT_CONFIG_DIR = fileURLToPath(new URL('../../../config', import.meta.url));
const DEFAULT_WEB_DIST_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

export function parseConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const parsed = configSchema.safeParse({
    PORT: env.PORT,
    HOST: env.HOST,
    DATA_DIR: env.DATA_DIR,
    TRUST_PROXY: env.TRUST_PROXY,
    ALLOW_SIM_TIME: env.ALLOW_SIM_TIME,
    NODE_ENV: env.NODE_ENV,
    QUIZ_FILE: env.QUIZ_FILE,
    CABIN_FILE: env.CABIN_FILE,
    WEB_DIST_DIR: env.WEB_DIST_DIR,
    QUIZ_SECRET: env.QUIZ_SECRET,
    DEVICE_SECRET: env.DEVICE_SECRET,
    CABIN_PASSWORD_HASH: env.CABIN_PASSWORD_HASH,
    RP_ID: env.RP_ID,
    RP_NAME: env.RP_NAME,
    RP_ORIGIN: env.RP_ORIGIN,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server configuration: ${details}`);
  }

  const dataDir = path.resolve(parsed.data.DATA_DIR ?? path.join(process.cwd(), 'data'));
  const quizSeedFile = path.resolve(
    parsed.data.QUIZ_FILE ?? path.join(process.cwd(), 'config', 'quiz.json'),
  );
  const quizExampleFile = path.resolve(path.join(DEFAULT_CONFIG_DIR, 'quiz.example.json'));
  const cabinSeedFile = path.resolve(
    parsed.data.CABIN_FILE ?? path.join(process.cwd(), 'config', 'cabin.json'),
  );
  const webDistDir = path.resolve(parsed.data.WEB_DIST_DIR ?? DEFAULT_WEB_DIST_DIR);

  const isProduction = parsed.data.NODE_ENV === 'production';
  let testServerNowMs: number | null = null;
  if (
    !isProduction &&
    typeof env.TEST_SERVER_NOW_MS === 'string' &&
    env.TEST_SERVER_NOW_MS.trim().length > 0
  ) {
    const candidate = Number(env.TEST_SERVER_NOW_MS.trim());
    if (Number.isSafeInteger(candidate) && candidate > 0) {
      testServerNowMs = candidate;
    }
  }

  return {
    port: parsed.data.PORT,
    host: parsed.data.HOST,
    dataDir,
    dbPath: path.join(dataDir, 'xtree.db'),
    photosDir: path.join(dataDir, 'photos'),
    voicesDir: path.join(dataDir, 'voices'),
    trustProxy: parsed.data.TRUST_PROXY,
    allowSimTime: parsed.data.ALLOW_SIM_TIME,
    testServerNowMs,
    nodeEnv: parsed.data.NODE_ENV,
    isProduction,
    quizSeedFile,
    quizExampleFile,
    cabinSeedFile,
    webDistDir,
    quizSecretEnv: parsed.data.QUIZ_SECRET ?? '',
    deviceSecretEnv: parsed.data.DEVICE_SECRET ?? '',
    cabinPasswordHashEnv: (parsed.data.CABIN_PASSWORD_HASH ?? '').toLowerCase(),
    rpId: parsed.data.RP_ID,
    rpName: parsed.data.RP_NAME,
    rpOrigins: parsed.data.RP_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  };
}

export function loadConfig(): ServerConfig {
  return parseConfig(process.env);
}
