import { describe, expect, it } from 'vitest';
import { csvEscape, formatExportCsv } from '../src/domain/csv.js';
import { hashAdminPassword, verifyAdminPassword } from '../src/domain/password.js';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '../src/domain/recovery.js';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpCodeForStep,
  generateTotpSecret,
  totpStepForTime,
  verifyTotpCode,
} from '../src/domain/totp.js';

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

describe('domain/totp (RFC 6238)', () => {
  it('round-trips Base32 and matches RFC 6238 SHA-1 test vector', () => {
    const rfcSecretAscii = '12345678901234567890';
    const rfcSecretB32 = base32Encode(new TextEncoder().encode(rfcSecretAscii));
    expect(new TextDecoder().decode(base32Decode(rfcSecretB32))).toBe(rfcSecretAscii);

    // RFC 6238 Table 1 SHA-1 vector: T = 59s -> step = 1 -> 8-digit 94287082 -> 6-digit 287082
    expect(generateTotpCodeForStep(rfcSecretB32, totpStepForTime(59 * 1000))).toBe('287082');
    // T = 1111111109s -> 8-digit 07081804 -> 6-digit 081804
    expect(generateTotpCodeForStep(rfcSecretB32, totpStepForTime(1_111_111_109 * 1000))).toBe(
      '081804',
    );
  });

  it('builds otpauth URI and verifies +/-1 window while blocking same-step replay', () => {
    const secret = generateTotpSecret();
    const uri = buildOtpAuthUri({ secret, issuer: "Anson's Tree", accountName: 'admin' });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(`secret=${secret}`);

    const t0 = 1_766_476_800_000;
    const step = totpStepForTime(t0);
    const codeNow = generateTotpCode(secret, t0);
    const codePrev = generateTotpCodeForStep(secret, step - 1);
    const codeTooOld = generateTotpCodeForStep(secret, step - 2);

    expect(verifyTotpCode(secret, codeNow, { nowMs: t0, window: 1 })).toEqual({
      valid: true,
      step,
    });
    expect(verifyTotpCode(secret, codePrev, { nowMs: t0, window: 1 })).toEqual({
      valid: true,
      step: step - 1,
    });
    expect(verifyTotpCode(secret, codeTooOld, { nowMs: t0, window: 1 })).toEqual({
      valid: false,
    });
    // Anti-replay: rejecting step <= lastUsedStep
    expect(verifyTotpCode(secret, codeNow, { nowMs: t0, window: 1, lastUsedStep: step })).toEqual({
      valid: false,
    });
    expect(verifyTotpCode(secret, codePrev, { nowMs: t0, window: 1, lastUsedStep: step })).toEqual({
      valid: false,
    });
    expect(
      verifyTotpCode(secret, generateTotpCodeForStep(secret, step + 1), {
        nowMs: t0,
        window: 1,
        lastUsedStep: step,
      }),
    ).toEqual({ valid: true, step: step + 1 });
  });
});

describe('domain/recovery', () => {
  it('generates 8 unique readable recovery codes and normalizes hashes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) {
      expect(code).toMatch(/^[A-HJ-KM-NP-Z2-9]{4}-[A-HJ-KM-NP-Z2-9]{4}$/);
    }
    const sample = codes[0] ?? '';
    expect(normalizeRecoveryCode(`  ${sample.toLowerCase()}  `)).toBe(sample.replace('-', ''));
    expect(hashRecoveryCode(sample.toLowerCase().replace('-', ' '))).toBe(hashRecoveryCode(sample));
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
