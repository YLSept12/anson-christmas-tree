import {
  type AdminOrnament,
  type CabinLetter,
  type OrnamentColor,
  type OrnamentType,
  PHOTO_FILE_RE,
  type PublicOrnament,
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

export function computeOrnamentsEtag(
  ornaments: readonly PublicOrnament[],
  letterCount: number,
): string {
  const digest = sha256Hex(JSON.stringify({ ornaments, letterCount })).slice(0, 20);
  return `W/"${digest}"`;
}
