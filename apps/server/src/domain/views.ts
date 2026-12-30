import {
  type AdminAnnualGingerbread,
  type AdminOrnament,
  type AdminVoiceCapsuleInfo,
  type CabinLetter,
  type GingerbreadScarfColor,
  type OrnamentColor,
  type OrnamentType,
  PHOTO_FILE_RE,
  type PublicAnnualGingerbread,
  type PublicOrnament,
  type VisitorVoiceCapsuleState,
  type VoiceTriggerMode,
} from '@anson-tree/shared';
import { sha256Hex } from './crypto.js';

export interface OrnamentViewInput {
  readonly id: string;
  readonly type: OrnamentType;
  readonly color: OrnamentColor;
  readonly theta: number;
  readonly height: number;
  readonly radius: number;
  readonly anonymous: boolean;
  readonly name: string | null;
  readonly score: number | null;
  readonly system: boolean;
  readonly blessing: string | null;
  readonly photoFile: string | null;
  readonly holidayYear?: number | null;
  readonly createdAt: string;
}

export interface LetterViewInput {
  readonly id: string;
  readonly text: string;
  readonly anonymous: boolean;
  readonly name: string | null;
  readonly createdAt: string;
}

export function toPublicOrnament(record: OrnamentViewInput): PublicOrnament {
  const view: PublicOrnament = {
    id: record.id,
    type: record.type,
    color: record.color,
    theta: record.theta,
    height: record.height,
    radius: record.radius,
    anonymous: record.anonymous,
    name: record.anonymous ? null : (record.name ?? null),
    score: typeof record.score === 'number' ? record.score : null,
    system: record.system,
    createdAt: record.createdAt,
  };
  if (record.system && record.blessing) {
    view.blessing = record.blessing;
  }
  if (record.type === 'photo' && record.photoFile && PHOTO_FILE_RE.test(record.photoFile)) {
    view.photoUrl = `/api/photos/${record.photoFile}`;
  }
  if (typeof record.holidayYear === 'number') {
    view.holidayYear = record.holidayYear;
  }
  return view;
}

export function toAdminOrnament(record: OrnamentViewInput): AdminOrnament {
  const view: AdminOrnament = {
    id: record.id,
    type: record.type,
    color: record.color,
    theta: record.theta,
    height: record.height,
    radius: record.radius,
    anonymous: record.anonymous,
    name: record.anonymous ? null : (record.name ?? null),
    score: typeof record.score === 'number' ? record.score : null,
    system: record.system,
    blessing: record.blessing ?? null,
    createdAt: record.createdAt,
  };
  if (record.type === 'photo' && record.photoFile && PHOTO_FILE_RE.test(record.photoFile)) {
    view.photoUrl = `/api/photos/${record.photoFile}`;
  }
  if (typeof record.holidayYear === 'number') {
    view.holidayYear = record.holidayYear;
  }
  return view;
}

export function toCabinLetter(record: LetterViewInput): CabinLetter {
  return {
    id: record.id,
    text: record.text,
    anonymous: record.anonymous,
    name: record.anonymous ? null : (record.name ?? null),
    createdAt: record.createdAt,
  };
}

export const toAdminLetter = toCabinLetter;

export interface VoiceCapsuleViewInput {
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

export function isVoiceCapsuleUnlocked(
  triggerMode: VoiceTriggerMode,
  context: { readonly visitorLetterCount: number; readonly isHolidayWindow: boolean },
): boolean {
  if (triggerMode === 'always') return true;
  if (triggerMode === 'after_letter') return context.visitorLetterCount > 0;
  return context.isHolidayWindow;
}

export function toAdminVoiceCapsule(record: VoiceCapsuleViewInput): AdminVoiceCapsuleInfo {
  return {
    id: record.id,
    title: record.title,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    durationMs: record.durationMs,
    enabled: record.enabled,
    triggerMode: record.triggerMode,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toVisitorVoiceCapsuleState(
  record: VoiceCapsuleViewInput | null,
  context: { readonly visitorLetterCount: number; readonly isHolidayWindow: boolean },
): VisitorVoiceCapsuleState {
  if (!record || !record.enabled) {
    return {
      available: false,
      locked: false,
      triggerMode: null,
      title: null,
      durationSec: null,
      version: null,
    };
  }
  const unlocked = isVoiceCapsuleUnlocked(record.triggerMode, context);
  if (!unlocked) {
    return {
      available: false,
      locked: true,
      triggerMode: record.triggerMode,
      title: null,
      durationSec: null,
      version: null,
    };
  }
  const durationSec = Math.round(record.durationMs / 100) / 10;
  const version = sha256Hex(`${record.id}:${record.updatedAt}`).slice(0, 12);
  return {
    available: true,
    locked: false,
    triggerMode: record.triggerMode,
    title: record.title,
    durationSec,
    version,
  };
}

export interface AnnualGingerbreadViewInput {
  readonly year: number;
  readonly name: string;
  readonly scarfColor: GingerbreadScarfColor;
  readonly blessing: string;
  readonly enabled: boolean;
  readonly updatedAt: string;
}

export function toAdminAnnualGingerbread(
  record: AnnualGingerbreadViewInput,
): AdminAnnualGingerbread {
  return {
    year: record.year,
    name: record.name,
    scarfColor: record.scarfColor,
    blessing: record.blessing,
    enabled: record.enabled,
    updatedAt: record.updatedAt,
  };
}

export function toPublicAnnualGingerbread(
  record: AnnualGingerbreadViewInput,
  arrived = true,
): PublicAnnualGingerbread {
  return {
    year: record.year,
    name: record.name,
    scarfColor: record.scarfColor,
    blessing: record.blessing,
    arrived,
  };
}

/**
 * Pure visitor-facing filter for annual gingerbread residents.
 * - Disabled records are never exposed.
 * - Future-year drafts (year > clock.year) are never exposed.
 * - Current-year record is exposed ONLY during the authoritative 12/24–25 holiday window.
 * - Enabled past-year records (year < clock.year) are exposed in the archive sorted year DESC.
 */
export function resolveVisitorAnnualGingerbreads(
  records: readonly AnnualGingerbreadViewInput[],
  clock: { readonly year: number; readonly isHolidayWindow: boolean },
): {
  readonly current: PublicAnnualGingerbread | null;
  readonly archive: readonly PublicAnnualGingerbread[];
} {
  let current: PublicAnnualGingerbread | null = null;
  const archive: PublicAnnualGingerbread[] = [];

  const sorted = [...records].sort((a, b) => b.year - a.year);
  for (const item of sorted) {
    if (!item.enabled) continue;
    if (item.year > clock.year) continue;
    if (item.year === clock.year) {
      if (!clock.isHolidayWindow) continue;
      const pub = toPublicAnnualGingerbread(item, true);
      current = pub;
      archive.push(pub);
      continue;
    }
    archive.push(toPublicAnnualGingerbread(item, true));
  }

  return { current, archive };
}

export function computeOrnamentsEtag(
  ornaments: readonly PublicOrnament[],
  letterCount: number,
): string {
  const digest = sha256Hex(JSON.stringify({ ornaments, letterCount })).slice(0, 20);
  return `W/"${digest}"`;
}
