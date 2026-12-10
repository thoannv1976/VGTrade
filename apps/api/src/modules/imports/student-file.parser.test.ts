import { describe, expect, it } from 'vitest';
import { normalizeHeader, parseStudentFile } from './student-file.parser.js';

describe('student file parser', () => {
  it('normalises Vietnamese headers', () => {
    expect(normalizeHeader('  Mã SV ')).toBe('ma sv');
    expect(normalizeHeader('Họ_và_tên')).toBe('ho va ten');
    expect(normalizeHeader('Đơn vị')).toBe('don vi');
  });

  it('parses semicolon CSV with BOM, skips blank lines and keeps row numbers', async () => {
    const csv = '﻿Mã SV;Họ tên;Email;Vai trò\nK1;An;a@x.test;ceo\n;;;\nK2;Bình;b@x.test;\n';
    const out = await parseStudentFile('ds.csv', Buffer.from(csv));
    expect(out.columns).toEqual(['studentId', 'fullName', 'email', 'role']);
    expect(out.rows).toEqual([
      { rowNumber: 2, values: { studentId: 'K1', fullName: 'An', email: 'a@x.test', role: 'ceo' } },
      { rowNumber: 4, values: { studentId: 'K2', fullName: 'Bình', email: 'b@x.test', role: '' } },
    ]);
  });

  it('reports missing required columns', async () => {
    await expect(parseStudentFile('x.csv', Buffer.from('Name,Mail\na,b'))).rejects.toThrow(
      /Missing required column/,
    );
  });

  it('rejects a corrupt xlsx', async () => {
    await expect(parseStudentFile('x.xlsx', Buffer.from('not a zip'))).rejects.toThrow(/xlsx/);
  });
});
