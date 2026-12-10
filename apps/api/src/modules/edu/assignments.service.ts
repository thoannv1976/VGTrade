import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { WEEKLY_PLAN } from '@vgtrade/types';
import type { AssignmentInput } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EduAccess } from './edu-access.js';

export interface AssignmentDoc extends AssignmentInput {
  classId: string;
  tenantId: string;
  status: 'DRAFT' | 'PUBLISHED';
  templateWeek: number | null;
  createdBy: string;
}

export interface SubmissionFile {
  name: string;
  path: string;
  contentType: string;
  size: number;
}

export interface SubmissionDoc {
  assignmentId: string;
  classId: string;
  tenantId: string;
  subjectType: 'TEAM' | 'INDIVIDUAL';
  subjectId: string;
  companyId: string | null;
  text: string;
  links: string[];
  files: SubmissionFile[];
  status: 'DRAFT' | 'SUBMITTED' | 'GRADED';
  version: number;
  late: boolean;
  submittedAt: string | null;
  submittedBy: string | null;
  contributorUids: string[];
  evidence: Record<string, unknown> | null;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Detect evidence file types from magic bytes (SEC10) – never trust the name or client MIME. */
export function sniffEvidence(
  buf: Buffer,
  fileName: string,
): { ext: string; contentType: string } | null {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-')
    return { ext: 'pdf', contentType: 'application/pdf' };
  if (
    buf.length > 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return { ext: 'png', contentType: 'image/png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { ext: 'jpg', contentType: 'image/jpeg' };
  if (
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return { ext: 'webp', contentType: 'image/webp' };
  const office: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  if (buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && office[ext])
    return { ext, contentType: office[ext] };
  return null;
}

/** Weekly assignments (EDU11, spec 32) and student submissions with evidence (spec 35). */
@Injectable()
export class AssignmentsService {
  constructor(
    private readonly edu: EduAccess,
    private readonly firebase: FirebaseService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.edu.db;
  }

  async load(id: string) {
    const snap = await this.db.collection('assignments').doc(id).get();
    if (!snap.exists) throw NotFound('Assignment');
    return withId(snap.id, snap.data() as AssignmentDoc);
  }

  // ---------------------------------------------------------------- lecturer
  async list(p: AuthenticatedPrincipal, classId: string) {
    const { scope } = await this.edu.assert(p, 'class.read', classId);
    const manage = this.edu.can(p, 'assignments.manage', scope);
    const snap = await this.db.collection('assignments').where('classId', '==', classId).get();
    let items = snap.docs.map((d) => withId(d.id, d.data() as AssignmentDoc));
    if (!manage) items = items.filter((a) => a.status === 'PUBLISHED');
    items.sort((a, b) => a.week - b.week || a.dueAt.localeCompare(b.dueAt));
    if (manage) return { canManage: true, items };
    // students: attach their own submission status
    const mine = this.edu.studentCompanyId(p, classId);
    const ids = items.map((a) => `${a.id}-${a.type === 'TEAM' ? mine : p.uid}`);
    const subs = ids.length
      ? await this.db.getAll(...ids.map((i) => this.db.collection('submissions').doc(i)))
      : [];
    return {
      canManage: false,
      companyId: mine,
      items: items.map((a, i) => ({
        ...a,
        submission: subs[i]?.exists
          ? {
              id: subs[i]!.id,
              status: subs[i]!.get('status'),
              version: subs[i]!.get('version'),
              late: subs[i]!.get('late'),
            }
          : null,
      })),
    };
  }

  async create(p: AuthenticatedPrincipal, classId: string, input: AssignmentInput) {
    const { cls, scope } = await this.edu.assert(p, 'assignments.manage', classId);
    this.edu.writable(cls);
    const id = newId('asg');
    const doc: AssignmentDoc = {
      ...input,
      classId,
      tenantId: cls.tenantId,
      status: 'DRAFT',
      templateWeek: null,
      createdBy: p.uid,
    };
    await this.db
      .collection('assignments')
      .doc(id)
      .set({ ...doc, createdAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'assignment.created',
      targetType: 'assignment',
      targetId: id,
      scope,
    });
    return withId(id, doc);
  }

  /** Create the 15-week plan as draft assignments (weekly deadlines, Sunday 23:59 Vietnam time). */
  async applyPlan(p: AuthenticatedPrincipal, classId: string, startDate: string) {
    const { cls, scope } = await this.edu.assert(p, 'assignments.manage', classId);
    this.edu.writable(cls);
    const existing = await this.db.collection('assignments').where('classId', '==', classId).get();
    const have = new Set(
      existing.docs.map((d) => d.get('templateWeek') as number | null).filter((x) => x !== null),
    );
    const start = new Date(`${startDate}T00:00:00+07:00`).getTime();
    const batch = this.db.batch();
    let created = 0;
    for (const w of WEEKLY_PLAN) {
      if (have.has(w.week)) continue;
      const due = new Date(
        start + (w.week * 7 - 1) * 86_400_000 + (23 * 60 + 59) * 60_000,
      ).toISOString();
      batch.set(this.db.collection('assignments').doc(newId('asg')), {
        classId,
        tenantId: cls.tenantId,
        week: w.week,
        title: w.title,
        description: `${w.deliverable.vi} / ${w.deliverable.en}`,
        deliverable: w.deliverable.en,
        type: w.type,
        dueAt: due,
        criteria: w.criteria,
        maxFiles: 3,
        status: 'DRAFT',
        templateWeek: w.week,
        createdBy: p.uid,
        createdAt: serverNow(),
      } satisfies AssignmentDoc & Record<string, unknown>);
      created++;
    }
    await batch.commit();
    await this.audit.log({
      actorUid: p.uid,
      action: 'assignment.plan_applied',
      targetType: 'class',
      targetId: classId,
      scope,
      details: { created, startDate },
    });
    return { created, skipped: WEEKLY_PLAN.length - created };
  }

  async update(p: AuthenticatedPrincipal, id: string, input: AssignmentInput) {
    const a = await this.load(id);
    const { cls } = await this.edu.assert(p, 'assignments.manage', a.classId);
    this.edu.writable(cls);
    const subs = await this.db
      .collection('submissions')
      .where('assignmentId', '==', id)
      .where('status', 'in', ['SUBMITTED', 'GRADED'])
      .limit(1)
      .get();
    if (!subs.empty && input.type !== a.type)
      throw Conflict('The assignment type cannot change after students have submitted');
    await this.db
      .collection('assignments')
      .doc(id)
      .update({ ...input, updatedAt: serverNow() });
    return { ...a, ...input };
  }

  async setStatus(p: AuthenticatedPrincipal, id: string, status: 'DRAFT' | 'PUBLISHED') {
    const a = await this.load(id);
    const { cls, scope } = await this.edu.assert(p, 'assignments.manage', a.classId);
    this.edu.writable(cls);
    await this.db.collection('assignments').doc(id).update({ status, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: `assignment.${status === 'PUBLISHED' ? 'published' : 'unpublished'}`,
      targetType: 'assignment',
      targetId: id,
      scope,
    });
    return { ...a, status };
  }

  async remove(p: AuthenticatedPrincipal, id: string) {
    const a = await this.load(id);
    await this.edu.assert(p, 'assignments.manage', a.classId);
    const subs = await this.db
      .collection('submissions')
      .where('assignmentId', '==', id)
      .limit(1)
      .get();
    if (!subs.empty)
      throw Conflict('Assignments with submissions cannot be deleted – unpublish it instead');
    await this.db.collection('assignments').doc(id).delete();
    return { ok: true };
  }

  // ---------------------------------------------------------------- submissions
  /** Subject of a submission: the student's company (team work) or the student (individual work). */
  private async subject(p: AuthenticatedPrincipal, a: AssignmentDoc & { id: string }) {
    const { cls } = await this.edu.cls(a.classId);
    this.edu.assertStudent(p, a.classId);
    if (a.status !== 'PUBLISHED') throw NotFound('Assignment');
    const companyId = this.edu.studentCompanyId(p, a.classId);
    if (a.type === 'TEAM' && !companyId)
      throw Conflict('Join a team (company) before submitting team work');
    const subjectId = a.type === 'TEAM' ? companyId! : p.uid;
    return { cls, subjectId, companyId, id: `${a.id}-${subjectId}` };
  }

  private async lockedByGrade(submissionId: string) {
    const g = await this.db.collection('grades').doc(submissionId).get();
    if (g.exists && g.get('published') === true)
      throw Conflict('This work has been graded and published; it can no longer be changed');
  }

  private empty(
    a: AssignmentDoc & { id: string },
    s: { subjectId: string; companyId: string | null },
  ): SubmissionDoc {
    return {
      assignmentId: a.id,
      classId: a.classId,
      tenantId: a.tenantId,
      subjectType: a.type,
      subjectId: s.subjectId,
      companyId: s.companyId,
      text: '',
      links: [],
      files: [],
      status: 'DRAFT',
      version: 0,
      late: false,
      submittedAt: null,
      submittedBy: null,
      contributorUids: [],
      evidence: null,
    };
  }

  async mine(p: AuthenticatedPrincipal, assignmentId: string) {
    const a = await this.load(assignmentId);
    const s = await this.subject(p, a);
    const snap = await this.db.collection('submissions').doc(s.id).get();
    const grade = await this.db.collection('grades').doc(s.id).get();
    return {
      assignment: a,
      submission: snap.exists
        ? withId(snap.id, snap.data() as SubmissionDoc)
        : withId(s.id, this.empty(a, s)),
      // a student only ever sees their own contribution line, never their teammates'
      grade:
        grade.exists && grade.get('published') === true
          ? withId(grade.id, {
              ...grade.data()!,
              members: ((grade.get('members') as { uid: string }[] | undefined) ?? []).filter(
                (m) => m.uid === p.uid,
              ),
            })
          : null,
    };
  }

  async addFile(
    p: AuthenticatedPrincipal,
    assignmentId: string,
    fileName: string,
    contentBase64: string,
  ) {
    const a = await this.load(assignmentId);
    const s = await this.subject(p, a);
    this.edu.writable(s.cls);
    await this.lockedByGrade(s.id);
    const buf = Buffer.from(contentBase64, 'base64');
    if (!buf.byteLength || buf.byteLength > MAX_FILE_BYTES)
      throw Invalid('Files must be between 1 byte and 5 MB');
    const type = sniffEvidence(buf, fileName);
    if (!type) throw Invalid('Allowed files: PDF, PNG, JPEG, WebP, DOCX, XLSX, PPTX');
    const ref = this.db.collection('submissions').doc(s.id);
    const cur = await ref.get();
    const files = (cur.get('files') as SubmissionFile[] | undefined) ?? [];
    if (files.length >= a.maxFiles) throw Conflict(`At most ${a.maxFiles} files can be attached`);
    const path = `private/submissions/${a.classId}/${a.id}/${s.subjectId}/${randomBytes(8).toString('hex')}.${type.ext}`;
    await this.firebase.bucket
      .file(path)
      .save(buf, { contentType: type.contentType, resumable: false });
    const file: SubmissionFile = {
      name: fileName.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120),
      path,
      contentType: type.contentType,
      size: buf.byteLength,
    };
    if (cur.exists) await ref.update({ files: [...files, file], updatedAt: serverNow() });
    else await ref.set({ ...this.empty(a, s), files: [file], createdAt: serverNow() });
    return this.mine(p, assignmentId);
  }

  async removeFile(p: AuthenticatedPrincipal, assignmentId: string, index: number) {
    const a = await this.load(assignmentId);
    const s = await this.subject(p, a);
    this.edu.writable(s.cls);
    await this.lockedByGrade(s.id);
    const ref = this.db.collection('submissions').doc(s.id);
    const files = ((await ref.get()).get('files') as SubmissionFile[] | undefined) ?? [];
    if (!files[index]) throw NotFound('File');
    // the object stays in storage while older submitted versions reference it
    await ref.update({ files: files.filter((_, i) => i !== index), updatedAt: serverNow() });
    return this.mine(p, assignmentId);
  }

  /** Submit (or resubmit) – freezes a new version with an evidence snapshot of the company's work. */
  async submit(
    p: AuthenticatedPrincipal,
    assignmentId: string,
    input: { text: string; links: string[] },
  ) {
    const a = await this.load(assignmentId);
    const s = await this.subject(p, a);
    this.edu.writable(s.cls);
    await this.lockedByGrade(s.id);
    const ref = this.db.collection('submissions').doc(s.id);
    const cur = await ref.get();
    const base = cur.exists ? (cur.data() as SubmissionDoc) : this.empty(a, s);
    if (!input.text && !input.links.length && !base.files.length)
      throw Invalid('Add text, a link or a file before submitting');
    const now = new Date().toISOString();
    const evidence = await this.evidence(a.classId, s.companyId, p.uid);
    const next: SubmissionDoc = {
      ...base,
      text: input.text,
      links: input.links,
      status: 'SUBMITTED',
      version: base.version + 1,
      late: now > a.dueAt,
      submittedAt: now,
      submittedBy: p.uid,
      contributorUids: [...new Set([...base.contributorUids, p.uid])],
      evidence,
    };
    const batch = this.db.batch();
    batch.set(ref, { ...next, updatedAt: serverNow() });
    batch.set(this.db.collection('submissionVersions').doc(`${s.id}-v${next.version}`), {
      submissionId: s.id,
      ...next,
    });
    await batch.commit();
    await this.audit.log({
      actorUid: p.uid,
      action: 'submission.submitted',
      targetType: 'submission',
      targetId: s.id,
      scope: { tenantId: a.tenantId, classId: a.classId, companyId: s.companyId ?? undefined },
      details: { version: next.version, late: next.late, files: next.files.length },
    });
    return this.mine(p, assignmentId);
  }

  /** What the company had actually produced on the platform at submission time (spec 35). */
  private async evidence(classId: string, companyId: string | null, uid: string) {
    const db = this.db;
    const out: Record<string, unknown> = { capturedAt: new Date().toISOString() };
    if (companyId) {
      const [products, quotes, orders, store, plan] = await Promise.all([
        db.collection('products').where('companyId', '==', companyId).limit(100).get(),
        db.collection('quotations').where('companyId', '==', companyId).limit(100).get(),
        db.collection('orders').where('companyId', '==', companyId).limit(500).get(),
        db.collection('stores').doc(companyId).get(),
        db.collection('companyPlans').doc(companyId).get(),
      ]);
      out.company = {
        storeStatus: store.get('status') ?? null,
        planStatus: plan.get('status') ?? null,
        products: products.docs.map((d) => ({
          id: d.id,
          sku: d.get('sku'),
          name: (d.get('name') as { en: string }).en,
          status: d.get('status'),
        })),
        quotations: quotes.docs.map((d) => ({
          id: d.id,
          number: d.get('number'),
          status: d.get('status'),
          version: d.get('currentVersion'),
        })),
        paidOrders: orders.docs
          .filter((d) => ['PAID', 'PARTIALLY_REFUNDED'].includes(d.get('paymentStatus') as string))
          .map((d) => d.get('number')),
      };
    }
    // the student's own recorded actions in this class (context, not a grading basis on its own)
    const logs = await db
      .collection('auditLogs')
      .where('classId', '==', classId)
      .where('actorUid', '==', uid)
      .limit(1000)
      .get();
    const byAction: Record<string, number> = {};
    for (const d of logs.docs)
      byAction[d.get('action') as string] = (byAction[d.get('action') as string] ?? 0) + 1;
    out.studentActions = byAction;
    return out;
  }

  /** Lecturer view of one assignment: every expected subject with its submission. */
  async submissions(p: AuthenticatedPrincipal, assignmentId: string) {
    const a = await this.load(assignmentId);
    await this.edu.assert(p, 'grades.read', a.classId);
    const [subs, grades, roster, companies] = await Promise.all([
      this.db.collection('submissions').where('assignmentId', '==', assignmentId).get(),
      this.db.collection('grades').where('assignmentId', '==', assignmentId).get(),
      this.edu.roster(a.classId),
      this.edu.companies(a.classId),
    ]);
    const subBy = new Map(
      subs.docs.map((d) => [d.get('subjectId') as string, withId(d.id, d.data() as SubmissionDoc)]),
    );
    const gradeBy = new Map(
      grades.docs.map((d) => [
        d.get('subjectId') as string,
        { total: d.get('total'), published: d.get('published') },
      ]),
    );
    const subjects =
      a.type === 'TEAM'
        ? companies.map((c) => ({
            subjectId: c.id,
            name: c.name,
            members: roster
              .filter((r) => r.companyId === c.id)
              .map((r) => ({ uid: r.uid, fullName: r.fullName, studentId: r.studentId })),
          }))
        : roster.map((r) => ({
            subjectId: r.uid,
            name: `${r.studentId ?? ''} ${r.fullName}`.trim(),
            members: [{ uid: r.uid, fullName: r.fullName, studentId: r.studentId }],
          }));
    return {
      assignment: a,
      rows: subjects.map((s) => ({
        ...s,
        submission: subBy.get(s.subjectId) ?? null,
        grade: gradeBy.get(s.subjectId) ?? null,
      })),
    };
  }

  async getSubmission(p: AuthenticatedPrincipal, submissionId: string) {
    const snap = await this.db.collection('submissions').doc(submissionId).get();
    if (!snap.exists) throw NotFound('Submission');
    const s = withId(snap.id, snap.data() as SubmissionDoc);
    const { scope } = await this.edu.cls(s.classId);
    const own =
      s.subjectType === 'TEAM'
        ? this.edu.studentCompanyId(p, s.classId) === s.subjectId
        : s.subjectId === p.uid;
    if (!own && !this.edu.can(p, 'grades.read', scope)) throw NotFound('Submission');
    const versions = await this.db
      .collection('submissionVersions')
      .where('submissionId', '==', submissionId)
      .get();
    return {
      submission: s,
      versions: versions.docs
        .map((d) => d.data() as SubmissionDoc)
        .sort((x, y) => x.version - y.version),
      own,
    };
  }

  async file(p: AuthenticatedPrincipal, submissionId: string, path: string) {
    const { submission, versions } = await this.getSubmission(p, submissionId);
    const f = [...submission.files, ...versions.flatMap((v) => v.files)].find(
      (x) => x.path === path,
    );
    if (!f) throw NotFound('File');
    const [buf] = await this.firebase.bucket.file(f.path).download();
    return { buf, file: f };
  }
}
