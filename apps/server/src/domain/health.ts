import { type HealthResponse, SERVER_VERSION } from '@anson-tree/shared';

export function buildHealthPayload(count: number, letterCount: number): HealthResponse {
  return {
    ok: true,
    version: SERVER_VERSION,
    db: 'ok',
    count,
    letterCount,
  };
}
