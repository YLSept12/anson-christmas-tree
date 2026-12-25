import { describe, expect, it } from 'vitest';
import { csvEscape, formatExportCsv } from '../src/domain/csv.js';
import { hashAdminPassword, verifyAdminPassword } from '../src/domain/password.js';

describe('domain/password (scrypt)', () => {
  it('uses unique random salts and verifies passwords in constant time', () => {
    const h1 = hashAdminPassword('merry-christmas-2026!');
    const h2 = hashAdminPassword('merry-christmas-2026!');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(verifyAdminPassword('merry-christmas-2026!', h1)).toBe(true);
    expect(verifyAdminPassword('wrong-password', h1)).toBe(false);
    expect(verifyAdminPassword('', h1)).toBe(false);
    expect(verifyAdminPassword('anything', 'invalid-hash')).toBe(false);
  });
});

describe('domain/csv', () => {
  it('escapes commas, quotes, newlines and includes UTF-8 BOM with v1 header', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');

    const csv = formatExportCsv(
      [
        {
          id: 'o1',
          type: 'star',
          color: 'gold',
          theta: 0.6,
          height: 0.62,
          radius: 0.98,
          anonymous: false,
          name: '圣诞,老人',
          score: 10,
          system: true,
          blessing: '祝"快乐"',
          createdAt: '2026-12-23T00:00:00.000Z',
        },
      ],
      [
        {
          id: 'l1',
          text: '第一行\n第二行',
          anonymous: true,
          name: null,
          createdAt: '2026-12-23T00:00:00.000Z',
        },
      ],
    );

    expect(csv.startsWith('\uFEFFkind,id,type,color,score,anonymous,name,text,createdAt\n')).toBe(
      true,
    );
    expect(csv).toContain('"圣诞,老人"');
    expect(csv).toContain('"祝""快乐"""');
    expect(csv).toContain('"第一行\n第二行"');
  });

  it('neutralizes CSV formula injection payloads (CWE-1236)', () => {
    expect(csvEscape('=CMD()')).toBe("'=CMD()");
    expect(csvEscape('+1+1')).toBe("'+1+1");
    expect(csvEscape('-2+3')).toBe("'-2+3");
    expect(csvEscape('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(csvEscape('\t=1+1')).toBe("'\t=1+1");
    expect(csvEscape('\r=1+1')).toBe('"\'\r=1+1"');
    expect(csvEscape('  =1+1')).toBe("'  =1+1");
    expect(csvEscape('\u200B+cmd')).toBe("'\u200B+cmd");
    expect(csvEscape('\n=1+1')).toBe('"\'\n=1+1"');
    expect(csvEscape('=say "hi", now')).toBe('"\'=say ""hi"", now"');

    const csv = formatExportCsv(
      [
        {
          id: 'o-formula',
          type: 'ball',
          color: 'red',
          theta: 0.1,
          height: 0.3,
          radius: 1.0,
          anonymous: false,
          name: '=HYPERLINK("http://evil.example")',
          score: 8,
          system: false,
          blessing: '+1+1',
          createdAt: '2026-12-23T00:00:00.000Z',
        },
      ],
      [
        {
          id: 'l-formula',
          text: '@SUM(1+1)',
          anonymous: false,
          name: '-cmd',
          createdAt: '2026-12-23T00:00:00.000Z',
        },
      ],
    );

    expect(csv).toContain('"\'=HYPERLINK(""http://evil.example"")"');
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'-cmd");
    expect(csv).toContain("'@SUM(1+1)");
  });
});
