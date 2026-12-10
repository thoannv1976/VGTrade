import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { Invalid } from '../../common/errors.js';

export type CanonicalColumn =
  | 'studentId'
  | 'fullName'
  | 'email'
  | 'group'
  | 'company'
  | 'role'
  | 'classCode'
  | 'university'
  | 'faculty'
  | 'course'
  | 'status';

/** Accepted header spellings (English template from the spec + common Vietnamese variants). */
const HEADER_ALIASES: Record<CanonicalColumn, string[]> = {
  studentId: ['student id', 'studentid', 'ma sv', 'ma sinh vien', 'mssv', 'msv'],
  fullName: ['full name', 'fullname', 'name', 'ho ten', 'ho va ten'],
  email: ['email', 'e-mail', 'email address', 'thu dien tu'],
  group: ['group', 'team', 'nhom'],
  company: ['company', 'cong ty', 'ten cong ty'],
  role: ['role', 'position', 'vai tro', 'chuc danh', 'chuc vu'],
  classCode: ['class id', 'class code', 'class', 'ma lop', 'lop'],
  university: ['university', 'truong'],
  faculty: ['faculty', 'khoa', 'vien'],
  course: ['course', 'mon hoc', 'hoc phan'],
  status: ['status', 'trang thai'],
};

export const REQUIRED_COLUMNS: CanonicalColumn[] = ['studentId', 'fullName', 'email'];

export function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[_\s]+/g, ' ')
    .trim();
}

function mapHeaders(headers: string[]): (CanonicalColumn | null)[] {
  const lookup = new Map<string, CanonicalColumn>();
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as [CanonicalColumn, string[]][]) {
    for (const a of aliases) lookup.set(a, key);
  }
  return headers.map((h) => lookup.get(normalizeHeader(h)) ?? null);
}

export interface RawRow {
  rowNumber: number;
  values: Partial<Record<CanonicalColumn, string>>;
}

export interface ParsedFile {
  columns: CanonicalColumn[];
  rows: RawRow[];
}

function toRows(matrix: string[][], firstDataRowNumber: number): ParsedFile {
  const [header, ...body] = matrix;
  if (!header) throw Invalid('The file is empty');
  const mapped = mapHeaders(header);
  const columns = mapped.filter((c): c is CanonicalColumn => c !== null);
  const missing = REQUIRED_COLUMNS.filter((c) => !columns.includes(c));
  if (missing.length) {
    throw Invalid(`Missing required column(s): ${missing.join(', ')}`, {
      expected: ['Student ID', 'Full name', 'Email'],
    });
  }
  const rows: RawRow[] = [];
  body.forEach((cells, i) => {
    if (cells.every((c) => !String(c ?? '').trim())) return; // skip blank lines
    const values: RawRow['values'] = {};
    mapped.forEach((col, idx) => {
      if (col) values[col] = String(cells[idx] ?? '').trim();
    });
    rows.push({ rowNumber: firstDataRowNumber + i, values });
  });
  return { columns, rows };
}

function parseCsvBuffer(buf: Buffer): string[][] {
  const text = buf.toString('utf8');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  return parseCsv(text, {
    bom: true,
    delimiter,
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
  }) as string[][];
}

async function parseXlsxBuffer(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw Invalid('The file is not a valid .xlsx workbook');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw Invalid('The workbook has no worksheet');
  const matrix: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(row.getCell(c).text ?? '');
    matrix.push(cells);
  });
  return matrix;
}

export async function parseStudentFile(fileName: string, buf: Buffer): Promise<ParsedFile> {
  const matrix = /\.xlsx$/i.test(fileName) ? await parseXlsxBuffer(buf) : parseCsvBuffer(buf);
  return toRows(matrix, 2);
}
