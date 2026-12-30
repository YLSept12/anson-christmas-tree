import {
  type AdminAnnualGingerbread,
  type AdminCabinResponse,
  type AdminGingerbreadListResponse,
  type AdminGingerbreadUpsertRequest,
  type AdminLettersResponse,
  type AdminOrnament,
  type AdminOrnamentsResponse,
  type AdminPasskeyInfo,
  type AdminQuizResponse,
  type AdminSetupResponse,
  type AdminVoicePatchRequest,
  type AdminVoiceResponse,
  type AuthStatusResponse,
  type QuizConfig,
  type VoiceTriggerMode,
  adminAnnualGingerbreadSchema,
  adminCabinResponseSchema,
  adminGingerbreadListResponseSchema,
  adminLettersResponseSchema,
  adminOrnamentsResponseSchema,
  adminPasskeyInfoSchema,
  adminQuizResponseSchema,
  adminSetupResponseSchema,
  adminVoiceResponseSchema,
  authStatusResponseSchema,
} from '@anson-tree/shared';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { z } from 'zod';
import { ApiError } from './api.js';

const passkeyListSchema = z.object({
  passkeys: z.array(adminPasskeyInfoSchema),
});

const okResponseSchema = z.object({
  ok: z.literal(true),
});

const passkeyRegisterOptionsSchema = z.object({
  challengeId: z.string().min(1),
  options: z.unknown(),
});

const passkeyVerifyResponseSchema = z.object({
  ok: z.literal(true),
  passkey: adminPasskeyInfoSchema,
});

const cabinPutResponseSchema = z.object({
  ok: z.literal(true),
  configured: z.boolean(),
});

const quizPutResponseSchema = z.object({
  ok: z.literal(true),
  passScore: z.number().int().min(1),
  total: z.number().int().min(1),
  questions: adminQuizResponseSchema.shape.questions,
});

function normalizeAdminOrnament(raw: {
  id: string;
  type: AdminOrnament['type'];
  color: AdminOrnament['color'];
  theta: number;
  height: number;
  radius: number;
  anonymous: boolean;
  name: string | null;
  score: number | null;
  system: boolean;
  blessing: string | null;
  createdAt: string;
  photoUrl?: string | undefined;
  holidayYear?: number | null | undefined;
}): AdminOrnament {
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
    blessing: raw.blessing,
    createdAt: raw.createdAt,
    ...(raw.photoUrl !== undefined ? { photoUrl: raw.photoUrl } : {}),
    ...(typeof raw.holidayYear === 'number' ? { holidayYear: raw.holidayYear } : {}),
  };
}

async function readError(res: Response, fallback: string): Promise<never> {
  try {
    const raw: unknown = await res.json();
    if (raw && typeof raw === 'object' && 'error' in raw && typeof raw.error === 'string') {
      const code = 'code' in raw && typeof raw.code === 'string' ? raw.code : undefined;
      throw new ApiError(res.status, raw.error, { code });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
  }
  throw new ApiError(res.status, fallback);
}

export async function fetchAuthStatus(signal?: AbortSignal): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '无法获取管理员状态');
  return authStatusResponseSchema.parse(await res.json());
}

export async function setupAdmin(password: string): Promise<AdminSetupResponse> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) return readError(res, '初始化失败，请核对主密码');
  return adminSetupResponseSchema.parse(await res.json());
}

export async function loginAdmin(password: string): Promise<{ readonly ok: true }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) return readError(res, '主密码不正确');
  return okResponseSchema.parse(await res.json());
}

export async function logoutAdmin(): Promise<void> {
  const res = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '退出登录失败');
  okResponseSchema.parse(await res.json());
}

export async function fetchPasskeys(signal?: AbortSignal): Promise<AdminPasskeyInfo[]> {
  const res = await fetch('/api/auth/passkeys', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取通行密钥列表失败');
  return passkeyListSchema.parse(await res.json()).passkeys;
}

export async function deletePasskey(id: string): Promise<void> {
  const res = await fetch(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '解绑通行密钥失败');
  okResponseSchema.parse(await res.json());
}

export async function beginPasskeyRegister(): Promise<{
  readonly challengeId: string;
  readonly options: PublicKeyCredentialCreationOptionsJSON;
}> {
  const res = await fetch('/api/auth/passkey/register/options', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '无法创建通行密钥注册挑战');
  const parsed = passkeyRegisterOptionsSchema.parse(await res.json());
  return {
    challengeId: parsed.challengeId,
    options: parsed.options as PublicKeyCredentialCreationOptionsJSON,
  };
}

export async function verifyPasskeyRegister(input: {
  readonly challengeId: string;
  readonly label?: string | undefined;
  readonly response: RegistrationResponseJSON;
}): Promise<AdminPasskeyInfo> {
  const res = await fetch('/api/auth/passkey/register/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      challengeId: input.challengeId,
      ...(input.label ? { label: input.label } : {}),
      response: input.response,
    }),
  });
  if (!res.ok) return readError(res, '通行密钥注册校验失败');
  return passkeyVerifyResponseSchema.parse(await res.json()).passkey;
}

export async function beginPasskeyLogin(): Promise<{
  readonly challengeId: string;
  readonly options: PublicKeyCredentialRequestOptionsJSON;
}> {
  const res = await fetch('/api/auth/passkey/login/options', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '无法创建通行密钥登录挑战');
  const parsed = passkeyRegisterOptionsSchema.parse(await res.json());
  return {
    challengeId: parsed.challengeId,
    options: parsed.options as PublicKeyCredentialRequestOptionsJSON,
  };
}

export async function verifyPasskeyLogin(input: {
  readonly challengeId: string;
  readonly response: AuthenticationResponseJSON;
}): Promise<void> {
  const res = await fetch('/api/auth/passkey/login/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) return readError(res, '通行密钥验证失败');
  okResponseSchema.parse(await res.json());
}

export async function fetchAdminOrnaments(signal?: AbortSignal): Promise<AdminOrnamentsResponse> {
  const res = await fetch('/api/admin/ornaments', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取装饰列表失败');
  const parsed = adminOrnamentsResponseSchema.parse(await res.json());
  return {
    ornaments: parsed.ornaments.map(normalizeAdminOrnament),
    count: parsed.count,
  };
}

export async function deleteAdminOrnament(id: string): Promise<number> {
  const res = await fetch(`/api/admin/ornaments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '删除装饰失败');
  const parsed = z
    .object({ ok: z.literal(true), count: z.number().int().min(0) })
    .parse(await res.json());
  return parsed.count;
}

export async function fetchAdminLetters(signal?: AbortSignal): Promise<AdminLettersResponse> {
  const res = await fetch('/api/admin/letters', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取信件列表失败');
  return adminLettersResponseSchema.parse(await res.json());
}

export async function deleteAdminLetter(id: string): Promise<number> {
  const res = await fetch(`/api/admin/letters/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '删除信件失败');
  const parsed = z
    .object({ ok: z.literal(true), count: z.number().int().min(0) })
    .parse(await res.json());
  return parsed.count;
}

export async function downloadAdminExport(format: 'json' | 'csv'): Promise<void> {
  const res = await fetch(`/api/admin/export?format=${format}`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) return readError(res, '导出失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `christmas-tree-export.${format}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function fetchAdminQuiz(signal?: AbortSignal): Promise<AdminQuizResponse> {
  const res = await fetch('/api/admin/quiz', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取题库失败');
  return adminQuizResponseSchema.parse(await res.json());
}

export async function saveAdminQuiz(config: QuizConfig): Promise<AdminQuizResponse> {
  const res = await fetch('/api/admin/quiz', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(config),
  });
  if (!res.ok) return readError(res, '保存题库失败');
  const parsed = quizPutResponseSchema.parse(await res.json());
  return {
    passScore: parsed.passScore,
    total: parsed.total,
    questions: parsed.questions,
  };
}

export async function fetchAdminCabin(signal?: AbortSignal): Promise<AdminCabinResponse> {
  const res = await fetch('/api/admin/cabin', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取小屋状态失败');
  return adminCabinResponseSchema.parse(await res.json());
}

export async function saveAdminCabin(password: string): Promise<AdminCabinResponse> {
  const res = await fetch('/api/admin/cabin', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) return readError(res, '保存小屋密码失败');
  const parsed = cabinPutResponseSchema.parse(await res.json());
  return { configured: parsed.configured };
}

export async function fetchAdminVoice(signal?: AbortSignal): Promise<AdminVoiceResponse> {
  const res = await fetch('/api/admin/voice', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取语音胶囊失败');
  return adminVoiceResponseSchema.parse(await res.json());
}

export async function uploadAdminVoice(input: {
  readonly audio: Blob;
  readonly filename: string;
  readonly title?: string | undefined;
  readonly enabled?: boolean | undefined;
  readonly triggerMode?: VoiceTriggerMode | undefined;
}): Promise<AdminVoiceResponse> {
  const form = new FormData();
  form.append('audio', input.audio, input.filename);
  const trimmedTitle = input.title?.trim();
  if (trimmedTitle) {
    form.append('title', trimmedTitle);
  }
  if (input.enabled !== undefined) {
    form.append('enabled', String(input.enabled));
  }
  if (input.triggerMode !== undefined) {
    form.append('triggerMode', input.triggerMode);
  }
  const res = await fetch('/api/admin/voice', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    body: form,
  });
  if (!res.ok) return readError(res, '上传语音失败');
  return adminVoiceResponseSchema.parse(await res.json());
}

export async function patchAdminVoice(patch: AdminVoicePatchRequest): Promise<AdminVoiceResponse> {
  const res = await fetch('/api/admin/voice', {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return readError(res, '更新语音设置失败');
  return adminVoiceResponseSchema.parse(await res.json());
}

export async function deleteAdminVoice(): Promise<void> {
  const res = await fetch('/api/admin/voice', {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '删除语音失败');
  okResponseSchema.parse(await res.json());
}

const gingerbreadPutResponseSchema = z.object({
  ok: z.literal(true),
  item: adminAnnualGingerbreadSchema,
});

const gingerbreadDeleteResponseSchema = z.object({
  ok: z.literal(true),
  year: z.number().int(),
});

export async function fetchAdminGingerbread(
  signal?: AbortSignal,
): Promise<AdminGingerbreadListResponse> {
  const res = await fetch('/api/admin/gingerbread', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return readError(res, '获取年度姜饼人列表失败');
  return adminGingerbreadListResponseSchema.parse(await res.json());
}

export async function saveAdminGingerbread(
  input: AdminGingerbreadUpsertRequest,
): Promise<AdminAnnualGingerbread> {
  const res = await fetch('/api/admin/gingerbread', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) return readError(res, '保存年度姜饼人失败');
  return gingerbreadPutResponseSchema.parse(await res.json()).item;
}

export async function deleteAdminGingerbread(year: number): Promise<number> {
  const res = await fetch(`/api/admin/gingerbread/${encodeURIComponent(String(year))}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return readError(res, '删除年度姜饼人失败');
  return gingerbreadDeleteResponseSchema.parse(await res.json()).year;
}
