import { describe, expect, it } from 'vitest';
import { LocalizedTextSchema, MoneySchema, StudentImportRowSchema } from './index';

describe('StudentImportRowSchema', () => {
  it('accepts a valid row and normalises email/role', () => {
    const row = StudentImportRowSchema.parse({
      studentId: 'K65SV001',
      fullName: 'Nguyễn Văn A',
      email: ' Student@Example.edu.vn ',
      group: 'Group 01',
      company: 'Vietnam Global Coffee',
      role: 'ceo',
    });
    expect(row.email).toBe('student@example.edu.vn');
    expect(row.role).toBe('CEO');
  });

  it('rejects invalid email and unknown role', () => {
    const r = StudentImportRowSchema.safeParse({
      studentId: 'K65SV002',
      fullName: 'B',
      email: 'not-an-email',
      role: 'BOSS',
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0]).sort()).toEqual(['email', 'role']);
  });
});

describe('money & text', () => {
  it('rejects float amounts', () => {
    expect(MoneySchema.safeParse({ amountMinor: 12.5, currency: 'USD' }).success).toBe(false);
    expect(MoneySchema.safeParse({ amountMinor: 1250, currency: 'USD' }).success).toBe(true);
  });

  it('requires English text', () => {
    expect(LocalizedTextSchema.safeParse({ vi: 'Cà phê' }).success).toBe(false);
    expect(LocalizedTextSchema.safeParse({ en: 'Coffee', vi: 'Cà phê' }).success).toBe(true);
  });
});
