import type { AdminOrnament, CabinLetter } from '@anson-tree/shared';

export function csvEscape(value: unknown): string {
  const str = value == null ? '' : String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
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
