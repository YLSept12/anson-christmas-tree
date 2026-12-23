import {
  type HealthResponse,
  type VisitorMeResponse,
  healthResponseSchema,
  visitorMeResponseSchema,
} from '@anson-tree/shared';

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch('/api/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) {
    throw new Error(`Health check failed with status ${res.status}`);
  }
  return healthResponseSchema.parse(await res.json());
}

export async function fetchVisitorMe(signal?: AbortSignal): Promise<VisitorMeResponse> {
  const res = await fetch('/api/me', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) {
    throw new Error(`Visitor status request failed with status ${res.status}`);
  }
  return visitorMeResponseSchema.parse(await res.json());
}
