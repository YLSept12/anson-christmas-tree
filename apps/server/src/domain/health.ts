import { type HealthResponse, SERVER_VERSION } from '@anson-tree/shared';

export function buildHealthPayload(): HealthResponse {
  return {
    ok: true,
    version: SERVER_VERSION,
    db: 'ok',
  };
}
