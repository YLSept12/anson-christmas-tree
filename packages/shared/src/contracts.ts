import type { FestivalPhase } from './festival.js';
import type { PublicAnnualGingerbread } from './gingerbread.js';
import type { HolidayGiftEffect } from './holiday.js';
import type { VisitorVoiceCapsuleState } from './voice.js';

export const SERVER_VERSION = '2.1.0';

export const STANDARD_ORNAMENT_TYPES = [
  'ball',
  'star',
  'bell',
  'snowflake',
  'gift',
  'candy',
] as const;

export const ORNAMENT_TYPES = [...STANDARD_ORNAMENT_TYPES, 'photo'] as const;

export const ORNAMENT_COLORS = [
  'red',
  'gold',
  'silver',
  'blue',
  'pink',
  'green',
  'purple',
  'white',
] as const;

export type StandardOrnamentType = (typeof STANDARD_ORNAMENT_TYPES)[number];
export type OrnamentType = (typeof ORNAMENT_TYPES)[number];
export type OrnamentColor = (typeof ORNAMENT_COLORS)[number];

export const EGG_TOTAL = 13;

export const MAX_LETTER = 500;
export const MAX_NAME = 20;
export const MAX_PER_DEVICE = 3;
export const MAX_LETTERS_PER_DEVICE = 10;
export const MAX_TOTAL = 2000;
export const MAX_LETTERS_TOTAL = 5000;
export const MAX_JSON_BODY_BYTES = 16 * 1024;
export const MAX_ORNAMENT_FORM_BYTES = 450 * 1024;
export const MAX_PHOTO_BYTES = 256 * 1024;
export const TOKEN_TTL_MS = 30 * 60 * 1000;

export const HEIGHT_MIN = 0.03;
export const HEIGHT_MAX = 0.97;
export const RADIUS_MIN = 0.8;
export const RADIUS_MAX = 1.15;
export const RADIUS_DEFAULT = 1.0;

export const DEVICE_COOKIE_NAME = 'xtree_dev';
export const QUIZ_COOKIE_NAME = 'xtree_quiz';
export const ADMIN_SESSION_COOKIE_NAME = 'xtree_admin';
export const DEVICE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
export const QUIZ_COOKIE_MAX_AGE_SECONDS = Math.floor(TOKEN_TTL_MS / 1000);
export const ADMIN_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export const MIN_ADMIN_PASSWORD_LENGTH = 8;
export const MAX_QUIZ_BODY_BYTES = 64 * 1024;

export const PHOTO_FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

export const PHOTO_MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const;

export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  QUIZ_REQUIRED: 'quiz_required',
  HEIGHT_TIER: 'height_tier',
  HOLIDAY_NOT_ACTIVE: 'HOLIDAY_NOT_ACTIVE',
  ALREADY_CLAIMED: 'ALREADY_CLAIMED',
  VOICE_NOT_FOUND: 'VOICE_NOT_FOUND',
  VOICE_LOCKED: 'VOICE_LOCKED',
  INVALID_AUDIO: 'INVALID_AUDIO',
  AUDIO_TOO_LONG: 'AUDIO_TOO_LONG',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface TierInfo {
  score: number;
  maxHeight: number;
  label: string;
}

export interface QuizOption {
  id: string;
  text: string;
}

export interface QuizQuestion {
  id: string;
  text: string;
  options: QuizOption[];
  answer: string;
}

export interface QuizConfig {
  passScore: number;
  questions: QuizQuestion[];
}

export interface PublicQuizQuestion {
  id: string;
  text: string;
  options: QuizOption[];
}

export interface PublicQuizResponse {
  total: number;
  passScore: number;
  questions: PublicQuizQuestion[];
}

export interface QuizSubmitRequest {
  answers: Record<string, string>;
}

export interface QuizSubmitResponse {
  score: number;
  total: number;
  passScore: number;
  passed: boolean;
  maxHeight?: number;
  tierLabel?: string;
  expiresAt?: number;
}

export interface PublicOrnament {
  id: string;
  type: OrnamentType;
  color: OrnamentColor;
  theta: number;
  height: number;
  radius: number;
  anonymous: boolean;
  name: string | null;
  score: number | null;
  system: boolean;
  createdAt: string;
  blessing?: string;
  photoUrl?: string;
  holidayYear?: number | null;
}

export interface PublicOrnamentsResponse {
  ornaments: PublicOrnament[];
  count: number;
  letterCount: number;
}

export interface CreateOrnamentResponse {
  ornament: PublicOrnament;
  count: number;
}

export interface PublicLettersCountResponse {
  count: number;
}

export interface CreateLetterResponse {
  ok: true;
  count: number;
}

export interface CabinLetter {
  id: string;
  text: string;
  anonymous: boolean;
  name: string | null;
  createdAt: string;
}

export interface CabinLettersResponse {
  letters: CabinLetter[];
  count: number;
}

export interface HealthResponse {
  ok: true;
  version: string;
  db: 'ok';
  count: number;
  letterCount: number;
}

export interface VisitorHolidayInfo {
  phase: FestivalPhase;
  year: number;
  annualGiftAvailable: boolean;
  annualGiftClaimed: boolean;
  claimedRewardId: string | null;
}

export interface VisitorMeResponse {
  canDecorate: boolean;
  maxTier: TierInfo | null;
  remainingQuota: {
    ornaments: number;
    letters: number;
  };
  serverNowMs: number;
  isAdmin: boolean;
  allowSimTime: boolean;
  holiday: VisitorHolidayInfo;
  voiceCapsule: VisitorVoiceCapsuleState;
  annualGingerbread: PublicAnnualGingerbread | null;
  annualGingerbreadArchive: readonly PublicAnnualGingerbread[];
}

export interface AnnualGiftClaimRequest {
  preview?: boolean;
}

export interface AnnualGiftClaimResponse {
  ok: true;
  preview: boolean;
  year: number;
  rewardId: string;
  title: string;
  text: string;
  effect: HolidayGiftEffect;
  claimedAt: string;
}

export interface ApiErrorResponse {
  error: string;
  code?: ErrorCode;
  maxHeight?: number;
  tierLabel?: string;
  year?: number;
  rewardId?: string;
}

export type SseEventName =
  | 'ornament:created'
  | 'ornament:deleted'
  | 'letter:created'
  | 'letter:deleted'
  | 'voice:updated'
  | 'gingerbread:updated';

export type SseEventPayload =
  | {
      type: 'ornament:created';
      ornament: PublicOrnament;
      count: number;
    }
  | {
      type: 'ornament:deleted';
      id: string;
      count: number;
    }
  | {
      type: 'letter:created';
      count: number;
    }
  | {
      type: 'letter:deleted';
      count: number;
    }
  | {
      type: 'voice:updated';
    }
  | {
      type: 'gingerbread:updated';
    };

export interface AuthStatusResponse {
  initialized: boolean;
  authenticated: boolean;
  passkeyCount: number;
}

export interface AdminSetupRequest {
  password: string;
}

export interface AdminSetupResponse {
  ok: true;
}

export interface AdminLoginRequest {
  password: string;
}

export interface AdminPasskeyInfo {
  id: string;
  label: string | null;
  createdAt: string;
  transports: string[];
}

export interface AdminOrnament {
  id: string;
  type: OrnamentType;
  color: OrnamentColor;
  theta: number;
  height: number;
  radius: number;
  anonymous: boolean;
  name: string | null;
  score: number | null;
  system: boolean;
  blessing: string | null;
  createdAt: string;
  photoUrl?: string;
  holidayYear?: number | null;
}

export interface AdminOrnamentsResponse {
  ornaments: AdminOrnament[];
  count: number;
}

export interface AdminLettersResponse {
  letters: CabinLetter[];
  count: number;
}

export interface AdminQuizResponse {
  passScore: number;
  total: number;
  questions: QuizQuestion[];
}

export interface AdminCabinResponse {
  configured: boolean;
}

export interface AdminExportJson {
  ornaments: AdminOrnament[];
  letters: CabinLetter[];
}
