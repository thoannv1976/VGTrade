import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import type { ResourceScope } from '@vgtrade/types';
import type { z } from 'zod';
import type {
  CreateClassSchema,
  CreateCourseSchema,
  CreateFacultySchema,
  CreateSemesterSchema,
  CreateUniversitySchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';

export interface ClassDoc {
  tenantId: string;
  facultyId: string | null;
  semesterId: string;
  courseId: string;
  code: string;
  name: string;
  status: 'ACTIVE' | 'LOCKED' | 'ARCHIVED';
  mode: 'TRAINING';
  settings: { teamSizeMin: number; teamSizeMax: number };
  studentCount: number;
}

const MODE = 'TRAINING' as const;

@Injectable()
export class TenancyService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private col(name: string) {
    return this.firebase.firestore.collection(name);
  }

  // ---------- scope resolution (server-side truth, never from the request body) ----------
  async universityScope(tenantId: string): Promise<ResourceScope> {
    const snap = await this.col('universities').doc(tenantId).get();
    if (!snap.exists) throw NotFound('University');
    return { tenantId, mode: MODE };
  }

  async facultyScope(facultyId: string): Promise<ResourceScope & { tenantId: string }> {
    const snap = await this.col('faculties').doc(facultyId).get();
    if (!snap.exists) throw NotFound('Faculty');
    return { tenantId: snap.get('tenantId') as string, facultyId, mode: MODE };
  }

  async getClass(classId: string): Promise<ClassDoc & { id: string }> {
    const snap = await this.col('classes').doc(classId).get();
    if (!snap.exists) throw NotFound('Class');
    return withId(snap.id, snap.data() as ClassDoc);
  }

  classScope(c: ClassDoc & { id: string }): ResourceScope & { tenantId: string; classId: string } {
    return {
      tenantId: c.tenantId,
      facultyId: c.facultyId ?? undefined,
      classId: c.id,
      mode: c.mode,
    };
  }

  // ---------- universities ----------
  async createUniversity(
    p: AuthenticatedPrincipal,
    input: z.output<typeof CreateUniversitySchema>,
  ) {
    this.authz.assert(p, 'tenants.manage', {});
    const ref = this.col('universities').doc(input.slug);
    try {
      await ref.create({
        ...input,
        status: 'ACTIVE',
        mode: MODE,
        createdBy: p.uid,
        createdAt: serverNow(),
      });
    } catch {
      throw Conflict(`University slug "${input.slug}" already exists`);
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'university.created',
      targetType: 'university',
      targetId: ref.id,
      scope: { tenantId: ref.id },
    });
    return withId(ref.id, (await ref.get()).data());
  }

  async listUniversities(p: AuthenticatedPrincipal) {
    if (can(p, 'university.read', {}) || can(p, 'tenants.manage', {})) {
      const snap = await this.col('universities').orderBy('name').limit(500).get();
      return snap.docs.map((d) => withId(d.id, d.data()));
    }
    const ids = [
      ...new Set(p.memberships.map((m) => m.tenantId).filter((t): t is string => Boolean(t))),
    ];
    const refs = ids.map((id) => this.col('universities').doc(id));
    const snaps = refs.length ? await this.firebase.firestore.getAll(...refs) : [];
    return snaps.filter((s) => s.exists).map((s) => withId(s.id, s.data()));
  }

  async getUniversity(p: AuthenticatedPrincipal, tenantId: string) {
    const scope = await this.universityScope(tenantId);
    if (!this.canSeeTenant(p, tenantId)) this.authz.assert(p, 'university.read', scope);
    const snap = await this.col('universities').doc(tenantId).get();
    return withId(snap.id, snap.data());
  }

  /** Anyone holding a membership inside the tenant may see its basic profile. */
  private canSeeTenant(p: AuthenticatedPrincipal, tenantId: string): boolean {
    return p.status === 'ACTIVE' && p.memberships.some((m) => m.tenantId === tenantId);
  }

  // ---------- faculties / semesters / courses ----------
  async createFaculty(
    p: AuthenticatedPrincipal,
    tenantId: string,
    input: z.output<typeof CreateFacultySchema>,
  ) {
    const scope = await this.universityScope(tenantId);
    this.authz.assert(p, 'faculties.manage', scope);
    return this.createChild(
      p,
      'faculties',
      'fac',
      { ...input, tenantId },
      scope,
      'faculty.created',
    );
  }

  async createSemester(
    p: AuthenticatedPrincipal,
    tenantId: string,
    input: z.output<typeof CreateSemesterSchema>,
  ) {
    const scope = await this.universityScope(tenantId);
    this.authz.assert(p, 'semesters.manage', scope);
    return this.createChild(
      p,
      'semesters',
      'sem',
      { ...input, tenantId, status: 'ACTIVE' },
      scope,
      'semester.created',
    );
  }

  async createCourse(
    p: AuthenticatedPrincipal,
    tenantId: string,
    input: z.output<typeof CreateCourseSchema>,
  ) {
    const scope = await this.universityScope(tenantId);
    let target: ResourceScope = scope;
    if (input.facultyId) {
      const fac = await this.facultyScope(input.facultyId);
      if (fac.tenantId !== tenantId) throw Invalid('Faculty belongs to another university');
      target = fac;
    }
    this.authz.assert(p, 'courses.manage', target);
    return this.createChild(
      p,
      'courses',
      'crs',
      { ...input, facultyId: input.facultyId ?? null, tenantId },
      target,
      'course.created',
    );
  }

  async listChildren(
    p: AuthenticatedPrincipal,
    collection: 'faculties' | 'semesters' | 'courses',
    tenantId: string,
  ) {
    const scope = await this.universityScope(tenantId);
    if (!this.canSeeTenant(p, tenantId)) this.authz.assert(p, 'university.read', scope);
    const snap = await this.col(collection).where('tenantId', '==', tenantId).limit(500).get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  private async createChild(
    p: AuthenticatedPrincipal,
    collection: string,
    prefix: string,
    data: Record<string, unknown>,
    scope: ResourceScope,
    action: string,
  ) {
    const ref = this.col(collection).doc(newId(prefix));
    await ref.set({ ...data, createdBy: p.uid, createdAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action,
      targetType: collection,
      targetId: ref.id,
      scope,
    });
    return withId(ref.id, (await ref.get()).data());
  }

  // ---------- classes ----------
  async createClass(
    p: AuthenticatedPrincipal,
    tenantId: string,
    input: z.output<typeof CreateClassSchema>,
  ) {
    await this.universityScope(tenantId);
    if (input.teamSizeMax < input.teamSizeMin) throw Invalid('teamSizeMax must be ≥ teamSizeMin');
    const [sem, course] = await this.firebase.firestore.getAll(
      this.col('semesters').doc(input.semesterId),
      this.col('courses').doc(input.courseId),
    );
    if (!sem?.exists || sem.get('tenantId') !== tenantId)
      throw Invalid('Semester not found in this university');
    if (!course?.exists || course.get('tenantId') !== tenantId)
      throw Invalid('Course not found in this university');
    const facultyId = (course.get('facultyId') as string | null) ?? null;
    this.authz.assert(p, 'classes.manage', {
      tenantId,
      facultyId: facultyId ?? undefined,
      mode: MODE,
    });

    const dup = await this.col('classes')
      .where('tenantId', '==', tenantId)
      .where('code', '==', input.code)
      .limit(1)
      .get();
    if (!dup.empty) throw Conflict(`Class code "${input.code}" already exists`);

    const ref = this.col('classes').doc(newId('cls'));
    const doc: ClassDoc = {
      tenantId,
      facultyId,
      semesterId: input.semesterId,
      courseId: input.courseId,
      code: input.code,
      name: input.name,
      status: 'ACTIVE',
      mode: MODE,
      settings: { teamSizeMin: input.teamSizeMin, teamSizeMax: input.teamSizeMax },
      studentCount: 0,
    };
    await ref.set({ ...doc, createdBy: p.uid, createdAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'class.created',
      targetType: 'class',
      targetId: ref.id,
      scope: { tenantId, classId: ref.id },
    });
    return withId(ref.id, (await ref.get()).data());
  }

  /** Admins see every class of the university; lecturers/TAs/students only their own. */
  async listClasses(p: AuthenticatedPrincipal, tenantId: string) {
    const scope = await this.universityScope(tenantId);
    if (can(p, 'classes.manage', scope) || can(p, 'class.read', scope)) {
      const snap = await this.col('classes').where('tenantId', '==', tenantId).limit(500).get();
      return snap.docs.map((d) => withId(d.id, d.data()));
    }
    const ids = [
      ...new Set(
        p.memberships
          .filter((m) => m.tenantId === tenantId && m.classId)
          .map((m) => m.classId as string),
      ),
    ];
    const snaps = ids.length
      ? await this.firebase.firestore.getAll(...ids.map((id) => this.col('classes').doc(id)))
      : [];
    return snaps.filter((s) => s.exists).map((s) => withId(s.id, s.data()));
  }

  async getClassFor(p: AuthenticatedPrincipal, classId: string) {
    const c = await this.getClass(classId);
    this.authz.assert(p, 'class.read', this.classScope(c));
    return c;
  }

  async updateClassStatus(p: AuthenticatedPrincipal, classId: string, status: ClassDoc['status']) {
    const c = await this.getClass(classId);
    this.authz.assert(p, 'class.manage', this.classScope(c));
    await this.col('classes').doc(classId).update({ status, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'class.status_changed',
      targetType: 'class',
      targetId: classId,
      scope: this.classScope(c),
      details: { from: c.status, to: status },
    });
    return this.getClass(classId);
  }

  async refreshStudentCount(classId: string): Promise<number> {
    const agg = await this.col('memberships')
      .where('classId', '==', classId)
      .where('scopeType', '==', 'CLASS')
      .where('roles', 'array-contains', 'STUDENT')
      .where('status', '==', 'ACTIVE')
      .count()
      .get();
    const count = agg.data().count;
    await this.col('classes').doc(classId).update({ studentCount: count });
    return count;
  }
}
