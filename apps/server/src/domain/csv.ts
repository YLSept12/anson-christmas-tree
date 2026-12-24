import type { AdminOrnament, CabinLetter } from '@anson-tree/shared';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const LEADING_INVISIBLE_RE = /^(?:\s|\u200B|\u200C|\u200D|\uFEFF)+/;

export function csvEscape(value: unknown): string {
  const raw = value == null ? '' : String(value);
  const trimmedStart = raw.replace(LEADING_INVISIBLE_RE, '');
  const safe =
    FORMULA_PREFIX_RE.test(raw) || FORMULA_PREFIX_RE.test(trimmedStart) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function formatExportCsv(
  ornaments: readonly AdminOrnament[],
  letters: readonly CabinLetter[],
): string {
  const header = 'kind,id,type,color,score,anonymous,name,text,createdAt\n';
  const ornamentRows = ornaments.map((o) =>
    [
      'ornament',
      o.id,
      o.type,
      o.color,
      typeof o.score === 'number' ? o.score : '',
      o.anonymous,
      o.anonymous ? '' : (o.name ?? ''),
      o.blessing ?? '',
      o.createdAt,
    ]
      .map(csvEscape)
      .join(','),
  );
  const letterRows = letters.map((l) =>
    [
      'letter',
      l.id,
      '',
      '',
      '',
      l.anonymous,
      l.anonymous ? '' : (l.name ?? ''),
      l.text,
      l.createdAt,
    ]
      .map(csvEscape)
      .join(','),
  );
  return `\uFEFF${header}${[...ornamentRows, ...letterRows].join('\n')}`;
}
