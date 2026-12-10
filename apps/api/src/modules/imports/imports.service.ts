import { Injectable } from '@nestjs/common';
import {
  COMPANY_POSITION_ALIASES,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  StudentImportRowSchema,
  type StudentImportRow,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { chunk, mapLimit, newId, serverNow } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { membershipId, MembershipsService } from '../memberships/memberships.service.js';
import { type ClassDoc, TenancyService } from '../tenancy/tenancy.service.js';
import { UsersService } from '../users/users.service.js';
import { parseStudentFile, type RawRow } from './student-file.parser.js';

export type RowStatus = 'NEW' | 'EXISTING_USER' | 'ALREADY_ENROLLED' | 'ERROR';
export type CommitStatus = 'IMPORTED' | 'ENROLLED_EXISTING' | 'SKIPPED' | 'ERROR';

export interface PreviewRow {
  rowNumber: number;
  values: RawRow['values'];
  data?: StudentImportRow;
  status: RowStatus;
  errors: string[];
}

const JOB_TTL_MS = 24 * 60 * 60 * 1000;

export function studentKeyId(tenantId: string, studentId: string): string {
  return `${tenantId}:${studentId.toUpperCase()}`;
}

/**
 * Student import (spec 10.1, T01, T21): preview with per-row errors and duplicate detection,
 * then commit. Existing accounts are never modified beyond adding the class membership.
 */
@Injectable()
export class ImportsService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly authz: AuthorizationService,
    private readonly tenancy: TenancyService,
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
  ) {}

  private async loadClassForImport(p: AuthenticatedPrincipal, classId: string) {
    const cls = await this.tenancy.getClass(classId);
    const scope = this.tenancy.classScope(cls);
    this.authz.assert(p, 'students.import', scope);
    if (cls.status !== 'ACTIVE') throw Conflict(`Class is ${cls.status}; imports are disabled`);
    return { cls, scope };
  }

  async preview(
    p: AuthenticatedPrincipal,
    classId: string,
    fileName: string,
    contentBase64: string,
  ) {
    const { cls } = await this.loadClassForImport(p, classId);
    const buf = Buffer.from(contentBase64, 'base64');
    if (buf.byteLength === 0) throw Invalid('The file is empty');
    if (buf.byteLength > IMPORT_MAX_BYTES) throw Invalid('File is larger than 2 MB');
    const parsed = await parseStudentFile(fileName, buf);
    if (parsed.rows.length === 0) throw Invalid('The file has no data rows');
    if (parsed.rows.length > IMPORT_MAX_ROWS)
      throw Invalid(`At most ${IMPORT_MAX_ROWS} rows per import`);

    const rows = await this.evaluate(cls, parsed.rows);
    const summary = summarize(rows);
    const ref = this.firebase.firestore.collection('importJobs').doc(newId('imp'));
    await ref.set({
      type: 'STUDENTS',
      classId,
      tenantId: cls.tenantId,
      fileName,
      status: 'PREVIEWED',
      rawRows: parsed.rows,
      summary,
      createdBy: p.uid,
      createdAt: serverNow(),
      expiresAt: new Date(Date.now() + JOB_TTL_MS),
    });
    return { jobId: ref.id, classId, fileName, columns: parsed.columns, summary, rows };
  }

  /** Validate rows against the schema, the file itself and the current database state. */
  async evaluate(cls: ClassDoc & { id: string }, raw: RawRow[]): Promise<PreviewRow[]> {
    const rows: PreviewRow[] = raw.map((r) => {
      const errors: string[] = [];
      const res = StudentImportRowSchema.safeParse({
        studentId: r.values.studentId ?? '',
        fullName: r.values.fullName ?? '',
        email: r.values.email ?? '',
        group: r.values.group || undefined,
        company: r.values.company || undefined,
        role: r.values.role || undefined,
      });
      if (!res.success) {
        for (const issue of res.error.issues)
          errors.push(`${String(issue.path[0] ?? 'row')}: ${issue.message}`);
      }
      if (r.values.classCode && r.values.classCode.toUpperCase() !== cls.code.toUpperCase()) {
        errors.push(`classCode: "${r.values.classCode}" does not match this class (${cls.code})`);
      }
      return {
        rowNumber: r.rowNumber,
        values: r.values,
        data: res.success ? res.data : undefined,
        status: errors.length ? 'ERROR' : 'NEW',
        errors,
      };
    });

    // duplicates inside the file
    const seenEmail = new Map<string, number>();
    const seenId = new Map<string, number>();
    for (const row of rows) {
      if (!row.data) continue;
      const e = row.data.email;
      const s = row.data.studentId.toUpperCase();
      if (seenEmail.has(e)) row.errors.push(`email: duplicate of row ${seenEmail.get(e)}`);
      else seenEmail.set(e, row.rowNumber);
      if (seenId.has(s)) row.errors.push(`studentId: duplicate of row ${seenId.get(s)}`);
      else seenId.set(s, row.rowNumber);
    }

    // database state
    const valid = rows.filter((r) => r.data && r.errors.length === 0);
    const db = this.firebase.firestore;
    const uidByEmail = new Map<string, string>();
    for (const part of chunk(
      valid.map((r) => r.data!.email),
      100,
    )) {
      const res = await this.firebase.auth.getUsers(part.map((email) => ({ email })));
      for (const u of res.users) if (u.email) uidByEmail.set(u.email.toLowerCase(), u.uid);
    }
    const userDocs = new Map<string, FirebaseFirestore.DocumentData>();
    const uids = [...new Set(uidByEmail.values())];
    for (const part of chunk(uids, 100)) {
      for (const s of await db.getAll(...part.map((u) => db.collection('users').doc(u))))
        if (s.exists) userDocs.set(s.id, s.data()!);
    }
    const keyOwner = new Map<string, string>();
    for (const part of chunk(
      valid.map((r) => studentKeyId(cls.tenantId, r.data!.studentId)),
      100,
    )) {
      for (const s of await db.getAll(...part.map((k) => db.collection('studentIdKeys').doc(k))))
        if (s.exists) keyOwner.set(s.id, s.get('uid') as string);
    }
    const enrolled = new Set<string>();
    for (const part of chunk(uids, 100)) {
      const snaps = await db.getAll(
        ...part.map((u) => db.collection('memberships').doc(membershipId('CLASS', cls.id, u))),
      );
      for (const s of snaps)
        if (
          s.exists &&
          s.get('status') === 'ACTIVE' &&
          (s.get('roles') as string[]).includes('STUDENT')
        )
          enrolled.add(s.get('userId') as string);
    }

    for (const row of valid) {
      const d = row.data!;
      const uid = uidByEmail.get(d.email);
      const owner = keyOwner.get(studentKeyId(cls.tenantId, d.studentId));
      if (owner && owner !== uid) {
        row.errors.push('studentId: already used by another account in this university');
        continue;
      }
      if (!uid) continue; // NEW
      const u = userDocs.get(uid);
      const existingSid = (u?.studentIds as Record<string, string> | undefined)?.[cls.tenantId];
      if (existingSid && existingSid.toUpperCase() !== d.studentId.toUpperCase()) {
        row.errors.push(`email: belongs to student ID ${existingSid} in this university`);
        continue;
      }
      if (u?.status === 'SUSPENDED' || u?.status === 'ARCHIVED') {
        row.errors.push(`email: account is ${u.status}`);
        continue;
      }
      row.status = enrolled.has(uid) ? 'ALREADY_ENROLLED' : 'EXISTING_USER';
    }
    for (const row of rows) if (row.errors.length) row.status = 'ERROR';
    return rows;
  }

  async commit(p: AuthenticatedPrincipal, classId: string, jobId: string) {
    const { cls, scope } = await this.loadClassForImport(p, classId);
    const jobRef = this.firebase.firestore.collection('importJobs').doc(jobId);
    const job = await jobRef.get();
    if (!job.exists || job.get('classId') !== classId) throw NotFound('Import job');
    if (job.get('status') !== 'PREVIEWED') throw Conflict('This import has already been committed');
    const expiresAt = (job.get('expiresAt') as FirebaseFirestore.Timestamp).toDate();
    if (expiresAt.getTime() < Date.now())
      throw Conflict('Import preview expired; upload the file again');
    // claim the job so a double click cannot import twice
    await this.firebase.firestore.runTransaction(async (tx) => {
      const fresh = await tx.get(jobRef);
      if (fresh.get('status') !== 'PREVIEWED')
        throw Conflict('This import is already being committed');
      tx.update(jobRef, { status: 'COMMITTING', committedBy: p.uid });
    });

    // re-validate against the current state – it may have changed since the preview
    const rows = await this.evaluate(cls, job.get('rawRows') as RawRow[]);
    const results = await mapLimit(rows, 8, async (row) => {
      if (row.status === 'ERROR')
        return { rowNumber: row.rowNumber, status: 'ERROR' as CommitStatus, errors: row.errors };
      if (row.status === 'ALREADY_ENROLLED')
        return { rowNumber: row.rowNumber, status: 'SKIPPED' as CommitStatus, errors: [] };
      const d = row.data!;
      try {
        const user = await this.users.ensureInvitedUser({
          email: d.email,
          fullName: d.fullName,
          tenantId: cls.tenantId,
          studentId: d.studentId,
        });
        await this.claimStudentId(cls.tenantId, d.studentId, user.uid, d.email);
        await this.memberships.upsert(p.uid, user.uid, 'CLASS', cls.id, scope, ['STUDENT']);
        await this.firebase.firestore
          .collection('enrollments')
          .doc(`${cls.id}-${user.uid}`)
          .set(
            {
              classId: cls.id,
              tenantId: cls.tenantId,
              userId: user.uid,
              studentId: d.studentId,
              group: d.group ?? null,
              company: d.company ?? null,
              role: d.role ? COMPANY_POSITION_ALIASES[d.role] : null,
              importJobId: jobId,
              updatedAt: serverNow(),
            },
            { merge: true },
          );
        return {
          rowNumber: row.rowNumber,
          status: (user.created ? 'IMPORTED' : 'ENROLLED_EXISTING') as CommitStatus,
          errors: [],
        };
      } catch (err) {
        return {
          rowNumber: row.rowNumber,
          status: 'ERROR' as CommitStatus,
          errors: [(err as Error).message],
        };
      }
    });

    const summary = {
      total: results.length,
      imported: results.filter((r) => r.status === 'IMPORTED').length,
      enrolledExisting: results.filter((r) => r.status === 'ENROLLED_EXISTING').length,
      skipped: results.filter((r) => r.status === 'SKIPPED').length,
      errors: results.filter((r) => r.status === 'ERROR').length,
    };
    const studentCount = await this.tenancy.refreshStudentCount(cls.id);
    await jobRef.update({
      status: 'COMMITTED',
      results,
      commitSummary: summary,
      committedAt: serverNow(),
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'students.imported',
      targetType: 'class',
      targetId: cls.id,
      scope,
      details: { jobId, ...summary },
    });
    return { jobId, summary, studentCount, results };
  }

  /** Unique (university, student ID) → account. Fails if another account already owns it. */
  private async claimStudentId(tenantId: string, studentId: string, uid: string, email: string) {
    const ref = this.firebase.firestore
      .collection('studentIdKeys')
      .doc(studentKeyId(tenantId, studentId));
    await this.firebase.firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.get('uid') !== uid)
        throw new Error('studentId: already used by another account');
      if (!snap.exists) tx.set(ref, { tenantId, studentId, uid, email, createdAt: serverNow() });
    });
  }
}

function summarize(rows: PreviewRow[]) {
  const count = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  return {
    total: rows.length,
    new: count('NEW'),
    existingUsers: count('EXISTING_USER'),
    alreadyEnrolled: count('ALREADY_ENROLLED'),
    errors: count('ERROR'),
  };
}
