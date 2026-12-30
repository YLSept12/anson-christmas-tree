import {
  type AnnualGiftClaimResponse,
  type CabinLettersResponse,
  type CreateLetterResponse,
  type CreateOrnamentResponse,
  type HealthResponse,
  type OrnamentColor,
  type PublicOrnament,
  type PublicOrnamentsResponse,
  type PublicQuizResponse,
  type QuizSubmitResponse,
  type StandardOrnamentType,
  type VisitorMeResponse,
  annualGiftClaimResponseSchema,
  apiErrorResponseSchema,
  cabinLettersResponseSchema,
  createLetterResponseSchema,
  createOrnamentResponseSchema,
  healthResponseSchema,
  publicOrnamentsResponseSchema,
  publicQuizResponseSchema,
  quizSubmitResponseSchema,
  visitorMeResponseSchema,
} from '@anson-tree/shared';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly maxHeight: number | undefined;
  readonly tierLabel: string | undefined;
  readonly year: number | undefined;
  readonly rewardId: string | undefined;

  constructor(
    status: number,
    message: string,
    extra?: {
      code?: string | undefined;
      maxHeight?: number | undefined;
      tierLabel?: string | undefined;
      year?: number | undefined;
      rewardId?: string | undefined;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = extra?.code;
    this.maxHeight = extra?.maxHeight;
    this.tierLabel = extra?.tierLabel;
    this.year = extra?.year;
    this.rewardId = extra?.rewardId;
  }
}

function normalizeOrnament(raw: {
  id: string;
  type: PublicOrnament['type'];
  color: PublicOrnament['color'];
  theta: number;
  height: number;
  radius: number;
  anonymous: boolean;
  name: string | null;
  score: number | null;
  system: boolean;
  createdAt: string;
  blessing?: string | undefined;
  photoUrl?: string | undefined;
  holidayYear?: number | null | undefined;
}): PublicOrnament {
  return {
    id: raw.id,
    type: raw.type,
    color: raw.color,
    theta: raw.theta,
    height: raw.height,
    radius: raw.radius,
    anonymous: raw.anonymous,
    name: raw.name,
    score: raw.score,
    system: raw.system,
    createdAt: raw.createdAt,
    ...(raw.blessing !== undefined ? { blessing: raw.blessing } : {}),
    ...(raw.photoUrl !== undefined ? { photoUrl: raw.photoUrl } : {}),
    ...(typeof raw.holidayYear === 'number' ? { holidayYear: raw.holidayYear } : {}),
  };
}

async function throwApiError(res: Response, fallback: string): Promise<never> {
  try {
    const raw: unknown = await res.json();
    const parsed = apiErrorResponseSchema.safeParse(raw);
    if (parsed.success) {
      throw new ApiError(res.status, parsed.data.error, {
        code: parsed.data.code,
        maxHeight: parsed.data.maxHeight,
        tierLabel: parsed.data.tierLabel,
        year: parsed.data.year,
        rewardId: parsed.data.rewardId,
      });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
  }
  throw new ApiError(res.status, fallback);
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch('/api/health', {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, `Health check failed (${res.status})`);
  return healthResponseSchema.parse(await res.json());
}

export async function fetchMe(signal?: AbortSignal): Promise<VisitorMeResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (typeof location !== 'undefined') {
    const simParam = new URLSearchParams(location.search).get('simTime');
    if (simParam) {
      headers['X-Preview-Sim-Time'] = simParam;
    }
  }
  const res = await fetch('/api/me', {
    method: 'GET',
    credentials: 'same-origin',
    headers,
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '获取访客状态失败');
  return visitorMeResponseSchema.parse(await res.json());
}

export const fetchVisitorMe = fetchMe;

export type FetchOrnamentsResult =
  | { readonly notModified: true; readonly etag: string | null }
  | {
      readonly notModified: false;
      readonly etag: string | null;
      readonly data: PublicOrnamentsResponse;
    };

export async function fetchOrnaments(
  etag?: string | null,
  signal?: AbortSignal,
): Promise<FetchOrnamentsResult> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (etag) {
    headers['If-None-Match'] = etag;
  }
  const res = await fetch('/api/ornaments', {
    method: 'GET',
    credentials: 'same-origin',
    headers,
    ...(signal ? { signal } : {}),
  });
  const nextEtag = res.headers.get('etag') ?? etag ?? null;
  if (res.status === 304) {
    return { notModified: true, etag: nextEtag };
  }
  if (!res.ok) await throwApiError(res, '加载装饰失败');
  const parsed = publicOrnamentsResponseSchema.parse(await res.json());
  return {
    notModified: false,
    etag: nextEtag,
    data: {
      ornaments: parsed.ornaments.map(normalizeOrnament),
      count: parsed.count,
      letterCount: parsed.letterCount,
    },
  };
}

export async function fetchQuiz(signal?: AbortSignal): Promise<PublicQuizResponse> {
  const res = await fetch('/api/quiz', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '题目没加载出来，检查一下网络再试。');
  return publicQuizResponseSchema.parse(await res.json());
}

export async function submitQuiz(
  answers: Readonly<Record<string, string>>,
  signal?: AbortSignal,
): Promise<QuizSubmitResponse> {
  const res = await fetch('/api/quiz/submit', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ answers }),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '判卷失败，稍后再试。');
  const parsed = quizSubmitResponseSchema.parse(await res.json());
  return {
    score: parsed.score,
    total: parsed.total,
    passScore: parsed.passScore,
    passed: parsed.passed,
    ...(parsed.maxHeight !== undefined ? { maxHeight: parsed.maxHeight } : {}),
    ...(parsed.tierLabel !== undefined ? { tierLabel: parsed.tierLabel } : {}),
    ...(parsed.expiresAt !== undefined ? { expiresAt: parsed.expiresAt } : {}),
  };
}

export interface CreateStandardOrnamentInput {
  readonly type: StandardOrnamentType;
  readonly color: OrnamentColor;
  readonly theta: number;
  readonly height: number;
  readonly radius: number;
  readonly anonymous: boolean;
  readonly name?: string | undefined;
}

export async function createOrnamentJson(
  input: CreateStandardOrnamentInput,
  signal?: AbortSignal,
): Promise<CreateOrnamentResponse> {
  const payload = {
    type: input.type,
    color: input.color,
    theta: input.theta,
    height: input.height,
    radius: input.radius,
    anonymous: input.anonymous,
    ...(!input.anonymous && input.name ? { name: input.name } : {}),
  };
  const res = await fetch('/api/ornaments', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '挂失败了，稍后再试。');
  const parsed = createOrnamentResponseSchema.parse(await res.json());
  return {
    ornament: normalizeOrnament(parsed.ornament),
    count: parsed.count,
  };
}

export interface CreatePhotoOrnamentInput {
  readonly color: OrnamentColor;
  readonly theta: number;
  readonly height: number;
  readonly radius: number;
  readonly anonymous: boolean;
  readonly name?: string | undefined;
  readonly photoBlob: Blob;
}

export async function createPhotoOrnamentFormData(
  input: CreatePhotoOrnamentInput,
  signal?: AbortSignal,
): Promise<CreateOrnamentResponse> {
  const form = new FormData();
  form.append('type', 'photo');
  form.append('color', input.color);
  form.append('theta', String(input.theta));
  form.append('height', String(input.height));
  form.append('radius', String(input.radius));
  form.append('anonymous', String(input.anonymous));
  if (!input.anonymous && input.name) {
    form.append('name', input.name);
  }
  form.append('photo', input.photoBlob, 'photo.jpg');

  const res = await fetch('/api/ornaments', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    body: form,
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '相框挂失败了，稍后再试。');
  const parsed = createOrnamentResponseSchema.parse(await res.json());
  return {
    ornament: normalizeOrnament(parsed.ornament),
    count: parsed.count,
  };
}

export interface CreateLetterInput {
  readonly text: string;
  readonly anonymous: boolean;
  readonly name?: string | undefined;
}

export async function createLetter(
  input: CreateLetterInput,
  signal?: AbortSignal,
): Promise<CreateLetterResponse> {
  const payload = {
    text: input.text,
    anonymous: input.anonymous,
    ...(!input.anonymous && input.name ? { name: input.name } : {}),
  };
  const res = await fetch('/api/letters', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '寄失败了，稍后再试。');
  return createLetterResponseSchema.parse(await res.json());
}

export async function fetchCabinLetters(
  password: string,
  signal?: AbortSignal,
): Promise<CabinLettersResponse> {
  const res = await fetch('/api/cabin/letters', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '门没打开，稍后再试。');
  return cabinLettersResponseSchema.parse(await res.json());
}

export async function claimAnnualGift(
  options: { readonly preview?: boolean } = {},
  signal?: AbortSignal,
): Promise<AnnualGiftClaimResponse> {
  const payload = options.preview ? { preview: true } : {};
  const res = await fetch('/api/holiday/gift/claim', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) await throwApiError(res, '年度限定礼盒暂时没打开，稍后再试。');
  return annualGiftClaimResponseSchema.parse(await res.json());
}

export { normalizeOrnament };
