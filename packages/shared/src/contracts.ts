export const SERVER_VERSION = '2.0.0-alpha';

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
export const MAX_PHOTO_BYTES = 256 * 1024;
export const TOKEN_TTL_MS = 30 * 60 * 1000;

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
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface TierInfo {
  score: number;
  maxHeight: number;
  label: string;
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
}

export interface HealthResponse {
  ok: true;
  version: string;
  db: 'ok';
}

export interface VisitorMeResponse {
  canDecorate: boolean;
  maxTier: TierInfo | null;
  remainingQuota: {
    ornaments: number;
    letters: number;
  };
}

export interface ApiErrorResponse {
  error: string;
  code?: ErrorCode;
}
