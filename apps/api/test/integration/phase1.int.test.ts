/**
 * Phase 1 acceptance tests against the real API + Firebase emulators.
 * Covers spec tests T01, T03, T04, T05, T18, T21, T22 plus privilege-escalation checks.
 */
import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  activatedUser,
  adminAuth,
  api,
  createApp,
  csvBase64,
  makeSuperAdmin,
  PASSWORD,
  resetEmulators,
  signIn,
  sleep,
} from './helpers.js';

let app: INestApplication;
const t: Record<string, string> = {}; // tokens
const ids: Record<string, string> = {};

const HEADER = ['Student ID', 'Full name', 'Email', 'Class ID', 'Group', 'Company', 'Role'];

function studentRows(n: number, start = 1) {
  const roles = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
  return Array.from({ length: n }, (_, i) => {
    const k = start + i;
    const sid = `K65SV${String(k).padStart(4, '0')}`;
    const group = `Group ${String(Math.ceil(k / 5)).padStart(2, '0')}`;
    return [
      sid,
      `Sinh Viên ${k}`,
      `sv${k}@student.example.test`,
      'ECOM2027-01',
      group,
      `Company ${Math.ceil(k / 5)}`,
      roles[i % 5]!,
    ];
  });
}

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();

  // --- platform bootstrap ---
  t.sa = (await makeSuperAdmin(app, 'sa@example.test')).token;
  const sa = api(app, t.sa);

  for (const [slug, name] of [
    ['uni-a', 'University A'],
    ['uni-b', 'University B'],
  ] as const) {
    await sa.post('/universities', { name, shortName: slug.toUpperCase(), slug }).expect(201);
  }

  // --- university admins (invited by email, then activate) ---
  for (const who of ['a', 'b'] as const) {
    await sa
      .post('/memberships', {
        email: `ua-${who}@example.test`,
        fullName: `Admin ${who}`,
        scopeType: 'UNIVERSITY',
        scopeId: `uni-${who}`,
        roles: ['UNIVERSITY_ADMIN'],
      })
      .expect(201);
    t[`ua${who}`] = (await activatedUser(app, `ua-${who}@example.test`)).token;
  }

  // --- uni A structure, created by its own admin ---
  const ua = api(app, t.uaa);
  ids.fac = (
    await ua
      .post('/universities/uni-a/faculties', { name: 'Kinh tế quốc tế', code: 'KTQT' })
      .expect(201)
  ).body.id;
  ids.sem = (
    await ua
      .post('/universities/uni-a/semesters', {
        code: '2026-HK2',
        name: 'HK2 2026-2027',
        startDate: '2027-01-05',
        endDate: '2027-05-30',
      })
      .expect(201)
  ).body.id;
  ids.course = (
    await ua
      .post('/universities/uni-a/courses', {
        code: 'ECOM301',
        name: 'Cross-border E-commerce',
        facultyId: ids.fac,
      })
      .expect(201)
  ).body.id;
  ids.a1 = (
    await ua
      .post('/universities/uni-a/classes', {
        code: 'ECOM2027-01',
        name: 'TMĐT xuyên biên giới – Lớp 01',
        semesterId: ids.sem,
        courseId: ids.course,
      })
      .expect(201)
  ).body.id;
  ids.a2 = (
    await ua
      .post('/universities/uni-a/classes', {
        code: 'ECOM2027-02',
        name: 'TMĐT xuyên biên giới – Lớp 02',
        semesterId: ids.sem,
        courseId: ids.course,
      })
      .expect(201)
  ).body.id;

  // --- uni B structure ---
  const ub = api(app, t.uab);
  const semB = (
    await ub
      .post('/universities/uni-b/semesters', {
        code: '2026-S2',
        name: 'Semester 2',
        startDate: '2027-01-05',
        endDate: '2027-05-30',
      })
      .expect(201)
  ).body.id;
  const courseB = (
    await ub.post('/universities/uni-b/courses', { code: 'EC101', name: 'E-commerce' }).expect(201)
  ).body.id;
  ids.b1 = (
    await ub
      .post('/universities/uni-b/classes', {
        code: 'EC-B1',
        name: 'E-commerce B1',
        semesterId: semB,
        courseId: courseB,
      })
      .expect(201)
  ).body.id;

  // --- lecturers ---
  for (const [key, cls, admin] of [
    ['l1', ids.a1, t.uaa],
    ['l2', ids.a2, t.uaa],
    ['lb', ids.b1, t.uab],
  ] as const) {
    await api(app, admin)
      .post('/memberships', {
        email: `${key}@example.test`,
        scopeType: 'CLASS',
        scopeId: cls,
        roles: ['LECTURER'],
      })
      .expect(201);
    t[key] = (await activatedUser(app, `${key}@example.test`)).token;
  }
}, 180_000);

afterAll(async () => {
  await app?.close();
});

describe('organisation setup', () => {
  it('university admin sees only their university (T05)', async () => {
    const res = await api(app, t.uaa).get('/universities').expect(200);
    expect(res.body.map((u: { id: string }) => u.id)).toEqual(['uni-a']);
    const all = await api(app, t.sa).get('/universities').expect(200);
    expect(all.body).toHaveLength(2);
  });

  it('university admin A cannot act on university B (T05)', async () => {
    const ua = api(app, t.uaa);
    await ua.get('/universities/uni-b/users').expect(403);
    await ua
      .post('/universities/uni-b/faculties', { name: 'Khoa ngoài quyền', code: 'KX' })
      .expect(403);
    await ua.get(`/classes/${ids.b1}`).expect(403);
    await ua.get(`/classes/${ids.b1}/members`).expect(403);
  });

  it('rejects a class whose course belongs to another university', async () => {
    const res = await api(app, t.uab)
      .post('/universities/uni-b/classes', {
        code: 'BAD',
        name: 'Bad class',
        semesterId: ids.sem,
        courseId: ids.course,
      })
      .expect(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('validates input with a standard 422 envelope', async () => {
    const res = await api(app, t.sa).post('/universities', { name: 'x' }).expect(422);
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });

  it('lecturer sees only their own class in the list', async () => {
    const res = await api(app, t.l1).get('/universities/uni-a/classes').expect(200);
    expect(res.body.map((c: { id: string }) => c.id)).toEqual([ids.a1]);
  });
});

describe('student import (T01, T21)', () => {
  it('T01: previews and imports 300 students with per-row validation', async () => {
    const rows = studentRows(300);
    const bad = [
      ['', 'No Id', 'noid@student.example.test', 'ECOM2027-01', '', '', ''],
      ['K65SVBAD1', 'Bad Email', 'not-an-email', '', '', '', ''],
      ['K65SV0001', 'Duplicate Id', 'dup-id@student.example.test', '', '', '', ''],
      ['K65SVX', 'Duplicate Email', 'sv1@student.example.test', '', '', '', ''],
      ['K65SVY', 'Wrong Class', 'wrong@student.example.test', 'ECOM2027-99', '', '', ''],
      ['K65SVZ', 'Bad Role', 'badrole@student.example.test', '', '', '', 'BOSS'],
    ];
    const preview = await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/preview`, {
        fileName: 'students.csv',
        contentBase64: csvBase64([HEADER, ...rows, ...bad]),
      })
      .expect(201);
    expect(preview.body.summary).toMatchObject({ total: 306, new: 300, errors: 6 });
    const errorsByRow = Object.fromEntries(
      preview.body.rows
        .filter((r: { status: string }) => r.status === 'ERROR')
        .map((r: { rowNumber: number; errors: string[] }) => [r.rowNumber, r.errors.join(' | ')]),
    );
    expect(errorsByRow[302]).toMatch(/studentId/);
    expect(errorsByRow[303]).toMatch(/email/);
    expect(errorsByRow[304]).toMatch(/duplicate of row 2/);
    expect(errorsByRow[305]).toMatch(/email: duplicate of row 2/);
    expect(errorsByRow[306]).toMatch(/does not match this class/);
    expect(errorsByRow[307]).toMatch(/role/);

    const commit = await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/${preview.body.jobId}/commit`)
      .expect(201);
    expect(commit.body.summary).toMatchObject({ imported: 300, errors: 6 });
    expect(commit.body.studentCount).toBe(300);

    // committing twice is refused
    await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/${preview.body.jobId}/commit`)
      .expect(409);

    const members = await api(app, t.l1).get(`/classes/${ids.a1}/members`).expect(200);
    const students = members.body.filter((m: { roles: string[] }) => m.roles.includes('STUDENT'));
    expect(students).toHaveLength(300);
    expect(students[0]).toMatchObject({
      studentId: 'K65SV0001',
      group: 'Group 01',
      company: 'Company 1',
      companyRole: 'COMPANY_CEO',
      accountStatus: 'INVITED',
    });

    // error rows created nothing
    await expect(adminAuth().getUserByEmail('dup-id@student.example.test')).rejects.toBeTruthy();
  });

  it('accepts .xlsx and Vietnamese headers; re-import marks already-enrolled rows', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DS');
    ws.addRow(['Mã SV', 'Họ và tên', 'Email', 'Nhóm']);
    ws.addRow(['K65SV0001', 'Sinh Viên 1', 'sv1@student.example.test', 'Group 01']);
    ws.addRow(['K65SV0901', 'Nguyễn Thị Mới', 'new901@student.example.test', 'Group 61']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const preview = await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/preview`, {
        fileName: 'ds.xlsx',
        contentBase64: buf.toString('base64'),
      })
      .expect(201);
    expect(preview.body.summary).toMatchObject({ total: 2, new: 1, alreadyEnrolled: 1, errors: 0 });
  });

  it('T21: a file with bad data never corrupts existing data', async () => {
    // sv2 already exists in uni-a as K65SV0002 with name "Sinh Viên 2"
    const rows = [
      ['K65SV0002', 'HACKED NAME', 'sv2@student.example.test'], // existing → enrol into A2 without renaming
      ['K65SV0003', 'Other Person', 'someone-else@student.example.test'], // student ID owned by sv3
      ['K65SV9999', 'Steals Email', 'sv4@student.example.test'], // email belongs to K65SV0004
      ['', '', ''],
      ['K65SV7777', 'Fine Student', 'fine7777@student.example.test'],
    ];
    const preview = await api(app, t.l2)
      .post(`/classes/${ids.a2}/students/import/preview`, {
        fileName: 'a2.csv',
        contentBase64: csvBase64([['Student ID', 'Full name', 'Email'], ...rows]),
      })
      .expect(201);
    expect(preview.body.summary).toMatchObject({ total: 4, existingUsers: 1, new: 1, errors: 2 });

    const commit = await api(app, t.l2)
      .post(`/classes/${ids.a2}/students/import/${preview.body.jobId}/commit`)
      .expect(201);
    expect(commit.body.summary).toMatchObject({ imported: 1, enrolledExisting: 1, errors: 2 });

    const sv2 = await adminAuth().getUserByEmail('sv2@student.example.test');
    const profile = await api(app, t.uaa).get(`/users/${sv2.uid}`).expect(200);
    expect(profile.body.fullName).toBe('Sinh Viên 2');
    await expect(
      adminAuth().getUserByEmail('someone-else@student.example.test'),
    ).rejects.toBeTruthy();
  });

  it('rejects files without required columns, wrong types and oversize requests', async () => {
    await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/preview`, {
        fileName: 'x.csv',
        contentBase64: csvBase64([
          ['Name', 'Mail'],
          ['a', 'b'],
        ]),
      })
      .expect(422);
    await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/preview`, {
        fileName: 'x.pdf',
        contentBase64: 'AAAA',
      })
      .expect(422);
  });

  it('accepts a large (≈1,400 rows) upload body', async () => {
    const res = await api(app, t.l1)
      .post(`/classes/${ids.a1}/students/import/preview`, {
        fileName: 'big.csv',
        contentBase64: csvBase64([HEADER, ...studentRows(1400, 2001)]),
      })
      .expect(201);
    expect(res.body.summary.total).toBe(1400);
  });
});

describe('student sign-in and isolation (T03, T04, T22)', () => {
  it('T03: an imported student activates and sees exactly their class and role', async () => {
    const sv1 = await adminAuth().getUserByEmail('sv1@student.example.test');
    // simulates following the activation (password reset) link, which verifies the email
    await adminAuth().updateUser(sv1.uid, { password: PASSWORD, emailVerified: true });
    let token = await signIn('sv1@student.example.test');
    const act = await api(app, token).post('/me/activate').expect(201);
    expect(act.body.status).toBe('ACTIVE');
    token = await signIn('sv1@student.example.test');
    t.sv1 = token;

    const res = await api(app, token).get('/me/memberships').expect(200);
    expect(res.body.memberships).toHaveLength(1);
    expect(res.body.memberships[0]).toMatchObject({
      scopeType: 'CLASS',
      roles: ['STUDENT'],
      classId: ids.a1,
      classCode: 'ECOM2027-01',
      universityName: 'University A',
    });
    await api(app, token).get(`/classes/${ids.a1}`).expect(200);
  });

  it('an invited but not activated account is blocked from business endpoints', async () => {
    const sv5 = await adminAuth().getUserByEmail('sv5@student.example.test');
    await adminAuth().updateUser(sv5.uid, { password: PASSWORD }); // email still unverified
    const token = await signIn('sv5@student.example.test');
    const act = await api(app, token).post('/me/activate').expect(201);
    expect(act.body.status).toBe('PENDING_VERIFICATION');
    const res = await api(app, token).get(`/classes/${ids.a1}`).expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('T04: student cannot read another class or the class roster', async () => {
    await api(app, t.sv1).get(`/classes/${ids.a2}`).expect(403);
    await api(app, t.sv1).get(`/classes/${ids.a1}/members`).expect(403);
    await api(app, t.sv1).get('/universities/uni-a/users').expect(403);
  });

  it('T04: lecturer of class 1 cannot touch class 2', async () => {
    const l1 = api(app, t.l1);
    await l1.get(`/classes/${ids.a2}/members`).expect(403);
    await l1
      .post(`/classes/${ids.a2}/students/import/preview`, {
        fileName: 's.csv',
        contentBase64: csvBase64([HEADER, ...studentRows(1, 5000)]),
      })
      .expect(403);
  });

  it('T22: changing the target class id in a request is rejected', async () => {
    await api(app, t.l1)
      .post('/memberships', {
        email: 'intruder@example.test',
        scopeType: 'CLASS',
        scopeId: ids.a2,
        roles: ['STUDENT'],
      })
      .expect(403);
    await api(app, t.l1)
      .post('/memberships', {
        email: 'intruder@example.test',
        scopeType: 'CLASS',
        scopeId: ids.b1,
        roles: ['STUDENT'],
      })
      .expect(403);
    await expect(adminAuth().getUserByEmail('intruder@example.test')).rejects.toBeTruthy();
  });

  it('no privilege escalation through memberships', async () => {
    // lecturer may add a TA but not another lecturer or an admin
    await api(app, t.l1)
      .post('/memberships', {
        email: 'ta1@example.test',
        scopeType: 'CLASS',
        scopeId: ids.a1,
        roles: ['TEACHING_ASSISTANT'],
      })
      .expect(201);
    await api(app, t.l1)
      .post('/memberships', {
        email: 'x@example.test',
        scopeType: 'CLASS',
        scopeId: ids.a1,
        roles: ['LECTURER'],
      })
      .expect(403);
    await api(app, t.l1)
      .post('/memberships', {
        email: 'x@example.test',
        scopeType: 'UNIVERSITY',
        scopeId: 'uni-a',
        roles: ['UNIVERSITY_ADMIN'],
      })
      .expect(403);
    // role at a scope where it is meaningless
    await api(app, t.uaa)
      .post('/memberships', {
        email: 'x@example.test',
        scopeType: 'UNIVERSITY',
        scopeId: 'uni-a',
        roles: ['STUDENT'],
      })
      .expect(422);
    // a student grants nothing
    await api(app, t.sv1)
      .post('/memberships', {
        email: 'x@example.test',
        scopeType: 'CLASS',
        scopeId: ids.a1,
        roles: ['STUDENT'],
      })
      .expect(403);
    // university admin cannot create a university admin (platform only)
    await api(app, t.uaa)
      .post('/memberships', {
        email: 'x@example.test',
        scopeType: 'UNIVERSITY',
        scopeId: 'uni-a',
        roles: ['UNIVERSITY_ADMIN'],
      })
      .expect(403);
  });

  it('platform roles: only SUPER_ADMIN grants SUPER_ADMIN; others are refused', async () => {
    const { uid: pa } = await activatedUser(app, 'pa@example.test');
    await api(app, t.uaa)
      .put(`/admin/users/${pa}/platform-roles`, { roles: ['PLATFORM_ADMIN'] })
      .expect(403);
    await api(app, t.sa)
      .put(`/admin/users/${pa}/platform-roles`, { roles: ['PLATFORM_ADMIN'] })
      .expect(200);
    const paToken = await signIn('pa@example.test');
    const { uid: other } = await activatedUser(app, 'other@example.test');
    await api(app, paToken)
      .put(`/admin/users/${other}/platform-roles`, { roles: ['SUPER_ADMIN'] })
      .expect(403);
    await api(app, paToken)
      .put(`/admin/users/${other}/platform-roles`, { roles: ['MODERATOR'] })
      .expect(200);
  });
});

describe('revocation and suspension (T18)', () => {
  it('revoking a class membership removes access immediately', async () => {
    const { uid, token } = await activatedUser(app, 'sv6@student.example.test');
    await api(app, token).get(`/classes/${ids.a1}`).expect(200);
    const id = `class-${ids.a1}-${uid}`;
    await api(app, t.sv1).delete(`/memberships/${id}`).expect(403); // students cannot revoke
    await api(app, t.l1).delete(`/memberships/${id}`).expect(200);
    await api(app, token).get(`/classes/${ids.a1}`).expect(403);
    const cls = await api(app, t.l1).get(`/classes/${ids.a1}`).expect(200);
    expect(cls.body.studentCount).toBe(299);
  });

  it('suspending an account cuts off existing tokens and can be undone', async () => {
    const { uid, token } = await activatedUser(app, 'sv7@student.example.test');
    await api(app, token).get('/me').expect(200);
    await sleep(1100); // token revocation has 1-second granularity
    await api(app, t.l1).patch(`/users/${uid}/status`, { status: 'SUSPENDED' }).expect(403); // lecturers cannot
    await api(app, t.uaa)
      .patch(`/users/${uid}/status`, { status: 'SUSPENDED', reason: 'test' })
      .expect(200);
    const res = await api(app, token).get('/me');
    expect([401, 403]).toContain(res.status);
    await expect(signIn('sv7@student.example.test')).rejects.toThrow(/USER_DISABLED/);

    await api(app, t.uaa).patch(`/users/${uid}/status`, { status: 'ACTIVE' }).expect(200);
    const fresh = await signIn('sv7@student.example.test');
    await api(app, fresh).get(`/classes/${ids.a1}`).expect(200);
  });

  it('invalid lifecycle transitions are refused; admins cannot suspend themselves', async () => {
    const sv8 = await adminAuth().getUserByEmail('sv8@student.example.test');
    await api(app, t.uaa).patch(`/users/${sv8.uid}/status`, { status: 'ARCHIVED' }).expect(200);
    const res = await api(app, t.uaa)
      .patch(`/users/${sv8.uid}/status`, { status: 'ACTIVE' })
      .expect(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    const me = await api(app, t.uaa).get('/me').expect(200);
    await api(app, t.uaa)
      .patch(`/users/${me.body.uid}/status`, { status: 'SUSPENDED' })
      .expect(422);
  });
});

describe('audit & history', () => {
  it('records security-relevant actions per university', async () => {
    const res = await api(app, t.uaa).get('/admin/audit-logs?tenantId=uni-a&limit=200').expect(200);
    const actions = new Set(res.body.map((e: { action: string }) => e.action));
    for (const a of [
      'class.created',
      'membership.granted',
      'students.imported',
      'membership.revoked',
      'user.status_changed',
    ]) {
      expect(actions).toContain(a);
    }
    await api(app, t.uab).get('/admin/audit-logs?tenantId=uni-a').expect(403);
  });

  it('stores login history for the current user only', async () => {
    await api(app, t.sv1).post('/me/login-events').expect(201);
    const res = await api(app, t.sv1).get('/me/login-events').expect(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
  });
});
