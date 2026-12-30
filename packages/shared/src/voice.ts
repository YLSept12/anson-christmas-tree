import { z } from 'zod';

export const MAX_VOICE_DURATION_SEC = 30;
export const MIN_VOICE_DURATION_SEC = 0.3;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024;
export const MAX_VOICE_FORM_BYTES = MAX_VOICE_BYTES + 128 * 1024;
export const MAX_VOICE_TITLE_LEN = 24;
export const VOICE_FILE_RE = /^[a-f0-9-]{8,64}\.(webm|m4a|ogg|mp3|wav)$/;

export const VOICE_TRIGGER_MODES = ['always', 'after_letter', 'christmas_only'] as const;
export type VoiceTriggerMode = (typeof VOICE_TRIGGER_MODES)[number];

export const VOICE_MIME_BY_EXT = {
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
} as const;

export type VoiceAudioExt = keyof typeof VOICE_MIME_BY_EXT;

export const VOICE_CAPSULE_POSITION = { x: -2.6, z: -0.9 } as const;
export const VOICE_CAPSULE_OCCUPIED_RADIUS = 0.24;

export const voiceTriggerModeSchema = z.enum(VOICE_TRIGGER_MODES);

export const voiceFileSchema = z.string().regex(VOICE_FILE_RE, 'invalid voice filename');

export interface VisitorVoiceCapsuleState {
  readonly available: boolean;
  readonly locked: boolean;
  readonly triggerMode: VoiceTriggerMode | null;
  readonly title: string | null;
  readonly durationSec: number | null;
  readonly version: string | null;
}

export const visitorVoiceCapsuleStateSchema = z
  .object({
    available: z.boolean(),
    locked: z.boolean(),
    triggerMode: voiceTriggerModeSchema.nullable(),
    title: z.string().min(1).max(MAX_VOICE_TITLE_LEN).nullable(),
    durationSec: z.number().finite().min(0).max(MAX_VOICE_DURATION_SEC).nullable(),
    version: z.string().min(1).max(64).nullable(),
  })
  .strict();

export interface AdminVoiceCapsuleInfo {
  readonly id: string;
  readonly title: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly durationMs: number;
  readonly enabled: boolean;
  readonly triggerMode: VoiceTriggerMode;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const adminVoiceCapsuleInfoSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1).max(MAX_VOICE_TITLE_LEN),
    mimeType: z.string().min(1),
    sizeBytes: z.number().int().min(1).max(MAX_VOICE_BYTES),
    durationMs: z
      .number()
      .int()
      .min(Math.round(MIN_VOICE_DURATION_SEC * 1000))
      .max(MAX_VOICE_DURATION_SEC * 1000),
    enabled: z.boolean(),
    triggerMode: voiceTriggerModeSchema,
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  .strict();

export interface AdminVoiceResponse {
  readonly capsule: AdminVoiceCapsuleInfo | null;
}

export const adminVoiceResponseSchema = z
  .object({
    capsule: adminVoiceCapsuleInfoSchema.nullable(),
  })
  .strict();

export interface AdminVoicePatchRequest {
  readonly enabled?: boolean | undefined;
  readonly triggerMode?: VoiceTriggerMode | undefined;
  readonly title?: string | undefined;
}

export const adminVoicePatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    triggerMode: voiceTriggerModeSchema.optional(),
    title: z.string().trim().min(1).max(MAX_VOICE_TITLE_LEN).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.enabled !== undefined || data.triggerMode !== undefined || data.title !== undefined,
    { message: 'At least one field must be provided' },
  );
