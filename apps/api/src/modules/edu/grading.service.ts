import { Injectable } from '@nestjs/common';
import { DEFAULT_RUBRIC } from '@vgtrade/types';
import type { GradeInput, RubricInput } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../b2b/notifications.service.js';
import {
  type AssignmentDoc,
  AssignmentsService,
  type SubmissionDoc,
} from './assignments.service.js';
import { EduAccess } from './edu-access.js';

export interface Rubric extends RubricInput {
  version: number;
}

interface GradeDoc {
  assignmentId: string;
  classId: string;
  tenantId: string;
  week: number;
  subjectType: 'TEAM' | 'INDIVIDUAL';
  subjectId: string;
  submissionId: string;
  submissionVersion: number;
  rubric: {
    version: number;
    name: string;
    criteria: {
      key: string;
      name: { en: string; vi?: string };
      weightBps: number;
      clo: string[];
      plo: string[];
    }[];
  };
  scores: Record<string, number>;
  total: number;
  feedback: string;
  members: { uid: string; contributionPct: number; individualTotal: number; comment?: string }[];
  evidence: Record<string, unknown> | null;
  published: boolean;
  gradedBy: string;
  gradedAt: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Rubrics by CLO/PLO (EDU17), team + individual grading (EDU19), publication and export (EDU20). */
@Injectable()
export class GradingService {
  constructor(
    private readonly edu: EduAccess,
    private readonly assignments: AssignmentsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.edu.db;
  }

  // ---------------------------------------------------------------- rubric
  async rubricOf(classId: string): Promise<Rubric> {
    const snap = await this.db.collection('rubrics').doc(classId).get();
    if (snap.exists) return snap.data() as Rubric;
    return {
      name: 'VGTrade competency rubric (spec 35)',
      version: 0,
      criteria: DEFAULT_RUBRIC.map((c) => ({ ...c, clo: [...c.clo], plo: [...c.plo] })),
    };
  }

  async getRubric(p: AuthenticatedPrincipal, classId: string) {
    const { scope } = await this.edu.assert(p, 'class.read', classId);
    return {
      rubric: await this.rubricOf(classId),
      canManage: this.edu.can(p, 'grades.manage', scope),
    };
  }

  /** Save a new rubric version. Grades already given keep the rubric snapshot they were made with. */
  async saveRubric(p: AuthenticatedPrincipal, classId: string, input: RubricInput) {
    const { cls, scope } = await this.edu.assert(p, 'grades.manage', classId);
    this.edu.writable(cls);
    const cur = await this.rubricOf(classId);
    const next: Rubric = { ...input, version: cur.version + 1 };
    const batch = this.db.batch();
    batch.set(this.db.collection('rubrics').doc(classId), {
      ...next,
      classId,
      tenantId: cls.tenantId,
      updatedBy: p.uid,
      updatedAt: serverNow(),
    });
    batch.set(this.db.collection('rubricVersions').doc(`${classId}-v${next.version}`), {
      ...next,
      classId,
      tenantId: cls.tenantId,
      createdBy: p.uid,
      createdAt: serverNow(),
    });
    await batch.commit();
    await this.audit.log({
      actorUid: p.uid,
      action: 'rubric.saved',
      targetType: 'class',
      targetId: classId,
      scope,
      details: { version: next.version },
    });
    return { rubric: next, canManage: true };
  }

  // ---------------------------------------------------------------- grading (T17)
  /**
   * Grade one submission against the class rubric (restricted to the assignment's criteria).
   * Stores a frozen copy of the rubric, the submission version and its evidence with the grade.
   */
  async grade(p: AuthenticatedPrincipal, submissionId: string, input: GradeInput) {
    const snap = await this.db.collection('submissions').doc(submissionId).get();
    if (!snap.exists) throw NotFound('Submission');
    const sub = snap.data() as SubmissionDoc;
    const { cls, scope } = await this.edu.assert(p, 'grades.manage', sub.classId);
    this.edu.writable(cls);
    if (sub.status === 'DRAFT') throw Conflict('This work has not been submitted yet');
    const a = await this.assignments.load(sub.assignmentId);
    const rubric = await this.rubricOf(sub.classId);
    const applicable = a.criteria.length
      ? rubric.criteria.filter((c) => a.criteria.includes(c.key))
      : rubric.criteria;
    if (!applicable.length)
      throw Conflict('None of the assignment criteria exist in the class rubric');
    const unknown = Object.keys(input.scores).filter((k) => !applicable.some((c) => c.key === k));
    if (unknown.length)
      throw Invalid(`Criteria not in the rubric for this assignment: ${unknown.join(', ')}`);
    const missing = applicable.filter((c) => input.scores[c.key] === undefined).map((c) => c.key);
    if (missing.length) throw Invalid(`Missing scores for: ${missing.join(', ')}`);
    const wsum = applicable.reduce((s, c) => s + c.weightBps, 0) || 1;
    const total = round1(
      applicable.reduce((s, c) => s + input.scores[c.key]! * 10 * c.weightBps, 0) / wsum,
    );

    let members: GradeDoc['members'] = [];
    if (sub.subjectType === 'TEAM') {
      const uids = await this.edu.companyMemberUids(sub.subjectId);
      const bad = input.members.filter((m) => !uids.includes(m.uid)).map((m) => m.uid);
      if (bad.length)
        throw Invalid('Contribution given for students outside this team', { uids: bad });
      members = uids.map((uid) => {
        const m = input.members.find((x) => x.uid === uid);
        const pct = m?.contributionPct ?? 100;
        return {
          uid,
          contributionPct: pct,
          individualTotal: round1(Math.min(100, (total * pct) / 100)),
          ...(m?.comment ? { comment: m.comment } : {}),
        };
      });
    }
    const ref = this.db.collection('grades').doc(submissionId);
    const prev = await ref.get();
    const doc: GradeDoc = {
      assignmentId: a.id,
      classId: a.classId,
      tenantId: a.tenantId,
      week: a.week,
      subjectType: sub.subjectType,
      subjectId: sub.subjectId,
      submissionId,
      submissionVersion: sub.version,
      rubric: { version: rubric.version, name: rubric.name, criteria: applicable },
      scores: input.scores,
      total,
      feedback: input.feedback,
      members,
      evidence: sub.evidence,
      published: prev.exists ? prev.get('published') === true : false,
      gradedBy: p.uid,
      gradedAt: new Date().toISOString(),
    };
    const version = ((prev.get('revision') as number | undefined) ?? 0) + 1;
    const batch = this.db.batch();
    batch.set(ref, { ...doc, revision: version, updatedAt: serverNow() });
    batch.set(this.db.collection('gradeHistory').doc(`${submissionId}-r${version}`), {
      ...doc,
      revision: version,
    });
    batch.update(snap.ref, { status: 'GRADED' });
    await batch.commit();
    await this.audit.log({
      actorUid: p.uid,
      action: 'grade.saved',
      targetType: 'submission',
      targetId: submissionId,
      scope,
      details: { total, rubricVersion: rubric.version, revision: version },
    });
    return withId(submissionId, { ...doc, revision: version });
  }

  async getGrade(p: AuthenticatedPrincipal, submissionId: string) {
    const snap = await this.db.collection('grades').doc(submissionId).get();
    if (!snap.exists) throw NotFound('Grade');
    const g = snap.data() as GradeDoc;
    const { scope } = await this.edu.cls(g.classId);
    if (this.edu.can(p, 'grades.read', scope)) return withId(snap.id, g);
    const own =
      g.subjectType === 'TEAM'
        ? this.edu.studentCompanyId(p, g.classId) === g.subjectId
        : g.subjectId === p.uid;
    if (!own || !g.published) throw NotFound('Grade');
    return withId(snap.id, { ...g, members: g.members.filter((m) => m.uid === p.uid) });
  }

  async publish(p: AuthenticatedPrincipal, assignmentId: string) {
    const a = await this.assignments.load(assignmentId);
    const { cls, scope } = await this.edu.assert(p, 'grades.publish', a.classId);
    this.edu.writable(cls);
    const snap = await this.db.collection('grades').where('assignmentId', '==', assignmentId).get();
    const pending = snap.docs.filter((d) => d.get('published') !== true);
    const batch = this.db.batch();
    for (const d of pending) batch.update(d.ref, { published: true, publishedAt: serverNow() });
    await batch.commit();
    for (const d of pending) {
      const g = d.data() as GradeDoc;
      const title = `${(a.title as { vi?: string; en: string }).vi || a.title.en}: ${g.total}/100`;
      if (g.subjectType === 'TEAM')
        await this.notifications.notify({
          companyId: g.subjectId,
          type: 'GRADE',
          title,
          link: `/edu/classes/${a.classId}?tab=assignments`,
        });
      else
        await this.notifications.notify({
          uid: g.subjectId,
          type: 'GRADE',
          title,
          link: `/edu/classes/${a.classId}?tab=assignments`,
        });
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'grades.published',
      targetType: 'assignment',
      targetId: assignmentId,
      scope,
      details: { count: pending.length },
    });
    return { published: pending.length };
  }

  /** A student's published grades in a class (their individual share for team work). */
  async mine(p: AuthenticatedPrincipal, classId: string) {
    await this.edu.assert(p, 'class.read', classId);
    const companyId = this.edu.studentCompanyId(p, classId);
    const subjects = [p.uid, ...(companyId ? [companyId] : [])];
    const snap = await this.db
      .collection('grades')
      .where('classId', '==', classId)
      .where('subjectId', 'in', subjects)
      .get();
    return snap.docs
      .map((d) => d.data() as GradeDoc)
      .filter((g) => g.published)
      .map((g) => ({
        assignmentId: g.assignmentId,
        week: g.week,
        subjectType: g.subjectType,
        total: g.total,
        individualTotal:
          g.subjectType === 'TEAM'
            ? (g.members.find((m) => m.uid === p.uid)?.individualTotal ?? null)
            : g.total,
        feedback: g.feedback,
        scores: g.scores,
        rubric: g.rubric,
      }))
      .sort((a, b) => a.week - b.week);
  }

  /** Grade book matrix: one row per student, one column per assignment (individual score). */
  async gradebook(p: AuthenticatedPrincipal, classId: string) {
    await this.edu.assert(p, 'grades.read', classId);
    const [roster, asg, grades] = await Promise.all([
      this.edu.roster(classId),
      this.db.collection('assignments').where('classId', '==', classId).get(),
      this.db.collection('grades').where('classId', '==', classId).get(),
    ]);
    const assignments = asg.docs
      .map((d) => withId(d.id, d.data() as AssignmentDoc))
      .sort((a, b) => a.week - b.week);
    const byKey = new Map<string, GradeDoc>();
    for (const d of grades.docs)
      byKey.set(
        `${d.get('assignmentId') as string}|${d.get('subjectId') as string}`,
        d.data() as GradeDoc,
      );
    const rows = roster.map((r) => {
      const cells = assignments.map((a) => {
        const g = byKey.get(`${a.id}|${a.type === 'TEAM' ? r.companyId : r.uid}`);
        if (!g) return null;
        return {
          score:
            a.type === 'TEAM'
              ? (g.members.find((m) => m.uid === r.uid)?.individualTotal ?? null)
              : g.total,
          published: g.published,
        };
      });
      const vals = cells
        .filter((c) => c?.score !== null && c?.score !== undefined)
        .map((c) => c!.score!);
      return {
        ...r,
        cells,
        average: vals.length ? round1(vals.reduce((s, v) => s + v, 0) / vals.length) : null,
      };
    });
    return {
      assignments: assignments.map((a) => ({
        id: a.id,
        week: a.week,
        title: a.title,
        type: a.type,
      })),
      rows,
    };
  }

  /** CSV export for the LMS gradebook (EDU20). UTF-8 with BOM so Excel shows Vietnamese correctly. */
  async exportCsv(p: AuthenticatedPrincipal, classId: string) {
    const { cls } = await this.edu.assert(p, 'grades.publish', classId);
    const book = await this.gradebook(p, classId);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // neutralise spreadsheet formulas
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const header = [
      'Student ID',
      'Full name',
      'Email',
      'Company',
      ...book.assignments.map((a) => `W${a.week} ${a.title.en}`),
      'Average',
    ];
    const lines = [
      header,
      ...book.rows.map((r) => [
        r.studentId,
        r.fullName,
        r.email,
        r.companyName,
        ...r.cells.map((c) => c?.score ?? ''),
        r.average ?? '',
      ]),
    ].map((row) => row.map(esc).join(','));
    return { csv: `\uFEFF${lines.join('\r\n')}\r\n`, filename: `grades-${cls.code}.csv` };
  }
}
