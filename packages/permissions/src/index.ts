/**
 * @vgtrade/permissions – the single source of truth for authorization.
 *
 * Model: RBAC + scope. A user holds memberships; each membership has a scope (platform, university,
 * faculty, class or company), a set of roles, optional explicit grants/revocations and a mode.
 * A permission is granted for a resource only if an ACTIVE membership whose scope COVERS the
 * resource yields that permission. Everything else is denied (deny by default).
 */
import type {
  AccountStatus,
  AppMode,
  CompanyPosition,
  MembershipStatus,
  PlatformRole,
  ResourceScope,
  Role,
  ScopeType,
} from '@vgtrade/types';
import { COMPANY_POSITIONS, PLATFORM_ROLES } from '@vgtrade/types';

// ---------------------------------------------------------------------------------------------
// Permission catalogue
// ---------------------------------------------------------------------------------------------
export const PERMISSIONS = [
  // platform
  'platform.manage',
  'tenants.manage',
  'users.read',
  'users.manage',
  'roles.manage',
  'catalog.manage',
  'products.moderate',
  'audit.read',
  'finance.platform',
  'support.tickets',
  // university / faculty
  'university.read',
  'university.manage',
  'faculties.manage',
  'semesters.manage',
  'courses.manage',
  'classes.manage',
  // class (education)
  'class.read',
  'class.manage',
  'students.read',
  'students.import',
  'teams.manage',
  'companies.create',
  'companies.approve',
  'products.approve',
  'assignments.manage',
  'assignments.submit',
  'grades.read',
  'grades.manage',
  'grades.publish',
  'simulation.manage',
  'leaderboard.read',
  // company
  'company.read',
  'company.update',
  'company.members.manage',
  'strategy.manage',
  'store.design',
  'products.read',
  'products.create',
  'products.update',
  'products.submit',
  'pricing.manage',
  'inventory.manage',
  'orders.read',
  'orders.manage',
  'quotations.manage',
  'customers.manage',
  'marketing.manage',
  'logistics.manage',
  'finance.read',
  'analytics.read',
  'ai.use',
  // sensitive – in LIVE mode only via explicit grant, never from a job title
  'payments.refund',
  'contracts.commit',
  'payout.manage',
  // buyer (self-service)
  'cart.manage',
  'orders.place',
  'rfq.create',
  'reviews.create',
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type PermissionOrWildcard = Permission | '*';

/** Never derived from roles in LIVE mode (spec 9.1: must be granted to an authorised person). */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = [
  'payments.refund',
  'contracts.commit',
  'payout.manage',
];

const COMPANY_BASE: Permission[] = [
  'company.read',
  'products.read',
  'orders.read',
  'analytics.read',
  'ai.use',
];

const PRODUCT_WRITE: Permission[] = ['products.create', 'products.update', 'products.submit'];

/**
 * Default company permission matrix (spec 9.1). Lecturers may adjust per membership with
 * grantedPermissions / revokedPermissions.
 */
export const COMPANY_POSITION_PERMISSIONS: Readonly<
  Record<CompanyPosition, readonly Permission[]>
> = {
  COMPANY_CEO: [
    ...COMPANY_BASE,
    'company.update',
    'company.members.manage',
    'strategy.manage',
    ...PRODUCT_WRITE,
    'pricing.manage',
    'marketing.manage',
    'customers.manage',
    'quotations.manage',
    'orders.manage',
    'inventory.manage',
    'logistics.manage',
    'finance.read',
    'store.design',
    'payments.refund',
    'contracts.commit',
  ],
  COMPANY_CMO: [
    ...COMPANY_BASE,
    'strategy.manage',
    'marketing.manage',
    'customers.manage',
    'store.design',
  ],
  COMPANY_CSO: [
    ...COMPANY_BASE,
    'strategy.manage',
    'pricing.manage',
    'customers.manage',
    'quotations.manage',
    'orders.manage',
  ],
  COMPANY_COO: [
    ...COMPANY_BASE,
    ...PRODUCT_WRITE,
    'orders.manage',
    'inventory.manage',
    'logistics.manage',
  ],
  COMPANY_CFO: [
    ...COMPANY_BASE,
    'strategy.manage',
    'pricing.manage',
    'finance.read',
    'payments.refund',
  ],
  COMPANY_CPO: [...COMPANY_BASE, ...PRODUCT_WRITE, 'pricing.manage', 'store.design'],
  COMPANY_CTO: [...COMPANY_BASE, 'store.design'],
};

const COMPANY_ALL: Permission[] = Array.from(
  new Set(Object.values(COMPANY_POSITION_PERMISSIONS).flat()),
);

const COMPANY_OVERSIGHT: Permission[] = [
  'company.read',
  'products.read',
  'orders.read',
  'analytics.read',
];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly PermissionOrWildcard[]>> = {
  ...COMPANY_POSITION_PERMISSIONS,
  SUPER_ADMIN: ['*'],
  PLATFORM_ADMIN: [
    'platform.manage',
    'tenants.manage',
    'users.read',
    'users.manage',
    'roles.manage',
    'catalog.manage',
    'products.moderate',
    'audit.read',
    'university.read',
    'class.read',
    ...COMPANY_OVERSIGHT,
  ],
  MODERATOR: ['products.moderate', 'products.read', 'company.read'],
  PLATFORM_FINANCE: ['finance.platform', 'finance.read', 'orders.read', 'company.read'],
  SUPPORT_AGENT: ['support.tickets', 'users.read', 'orders.read', 'company.read'],
  UNIVERSITY_ADMIN: [
    'university.read',
    'university.manage',
    'faculties.manage',
    'semesters.manage',
    'courses.manage',
    'classes.manage',
    'users.read',
    'users.manage',
    'audit.read',
    'class.read',
    'class.manage',
    'students.read',
    'students.import',
    'teams.manage',
    'leaderboard.read',
    'grades.read',
    ...COMPANY_OVERSIGHT,
  ],
  FACULTY_ADMIN: [
    'university.read',
    'semesters.manage',
    'courses.manage',
    'classes.manage',
    'users.read',
    'class.read',
    'class.manage',
    'students.read',
    'students.import',
    'teams.manage',
    'leaderboard.read',
    'grades.read',
    ...COMPANY_OVERSIGHT,
  ],
  LECTURER: [
    'university.read',
    'class.read',
    'class.manage',
    'students.read',
    'students.import',
    'teams.manage',
    'companies.create',
    'companies.approve',
    'company.members.manage',
    'products.approve',
    'assignments.manage',
    'grades.read',
    'grades.manage',
    'grades.publish',
    'simulation.manage',
    'leaderboard.read',
    'finance.read',
    ...COMPANY_OVERSIGHT,
  ],
  TEACHING_ASSISTANT: [
    'class.read',
    'students.read',
    'grades.read',
    'leaderboard.read',
    ...COMPANY_OVERSIGHT,
  ],
  STUDENT: ['class.read', 'assignments.submit', 'leaderboard.read'],
  COMPANY_OWNER: [...COMPANY_ALL, 'payout.manage'],
  COMPANY_STAFF: [...COMPANY_BASE],
  B2C_BUYER: ['cart.manage', 'orders.place', 'reviews.create'],
  B2B_BUYER: ['cart.manage', 'orders.place', 'rfq.create', 'reviews.create'],
  LOGISTICS_PARTNER: [],
  AFFILIATE: [],
  GUEST: [],
};

/** Scopes at which each role may be held. Roles held at another scope grant nothing. */
export function allowedScopesForRole(role: Role): readonly ScopeType[] {
  if ((PLATFORM_ROLES as readonly string[]).includes(role)) return ['PLATFORM'];
  if ((COMPANY_POSITIONS as readonly string[]).includes(role)) return ['COMPANY'];
  switch (role) {
    case 'UNIVERSITY_ADMIN':
      return ['UNIVERSITY'];
    case 'FACULTY_ADMIN':
      return ['FACULTY'];
    case 'LECTURER':
    case 'TEACHING_ASSISTANT':
      return ['CLASS'];
    case 'STUDENT':
      return ['CLASS', 'COMPANY'];
    case 'COMPANY_OWNER':
    case 'COMPANY_STAFF':
      return ['COMPANY'];
    default:
      // buyers, partners, guests: self-service roles held at platform scope
      return ['PLATFORM'];
  }
}

// ---------------------------------------------------------------------------------------------
// Principal & evaluation
// ---------------------------------------------------------------------------------------------
export interface MembershipLike {
  id?: string;
  scopeType: ScopeType;
  tenantId?: string;
  facultyId?: string;
  classId?: string;
  companyId?: string;
  roles: readonly Role[];
  grantedPermissions?: readonly Permission[];
  revokedPermissions?: readonly Permission[];
  /** undefined only for implicit platform memberships derived from custom claims */
  mode?: AppMode;
  status: MembershipStatus;
}

export interface Principal {
  uid: string;
  status: AccountStatus;
  /** From Firebase custom claims – kept small and stable. */
  platformRoles?: readonly PlatformRole[];
  memberships: readonly MembershipLike[];
}

function same(a: string | undefined, b: string | undefined): boolean {
  // undefined never matches undefined: missing ids must not grant access.
  return typeof a === 'string' && a.length > 0 && a === b;
}

/** Does this membership's scope contain the resource? */
export function scopeCovers(m: MembershipLike, r: ResourceScope): boolean {
  if (m.mode && r.mode && m.mode !== r.mode) return false;
  switch (m.scopeType) {
    case 'PLATFORM':
      return true;
    case 'UNIVERSITY':
      return same(m.tenantId, r.tenantId);
    case 'FACULTY':
      return same(m.tenantId, r.tenantId) && same(m.facultyId, r.facultyId);
    case 'CLASS':
      return same(m.tenantId, r.tenantId) && same(m.classId, r.classId);
    case 'COMPANY':
      return same(m.tenantId, r.tenantId) && same(m.companyId, r.companyId);
    default:
      return false;
  }
}

/** Effective permissions of one membership, independent of any resource. */
export function membershipPermissions(m: MembershipLike): Set<PermissionOrWildcard> {
  const result = new Set<PermissionOrWildcard>();
  if (m.status !== 'ACTIVE') return result;
  for (const role of m.roles) {
    if (!allowedScopesForRole(role).includes(m.scopeType)) continue;
    for (const p of ROLE_PERMISSIONS[role] ?? []) result.add(p);
  }
  if (m.mode === 'LIVE') {
    for (const p of SENSITIVE_PERMISSIONS) result.delete(p);
  }
  for (const p of m.grantedPermissions ?? []) result.add(p);
  for (const p of m.revokedPermissions ?? []) result.delete(p);
  return result;
}

function implicitPlatformMemberships(principal: Principal): MembershipLike[] {
  const roles = principal.platformRoles ?? [];
  return roles.length > 0 ? [{ scopeType: 'PLATFORM', roles, status: 'ACTIVE' }] : [];
}

/** Central authorization check. Deny by default. */
export function can(
  principal: Principal,
  permission: Permission,
  resource: ResourceScope,
): boolean {
  if (principal.status !== 'ACTIVE') return false;
  const memberships = [...implicitPlatformMemberships(principal), ...principal.memberships];
  for (const m of memberships) {
    if (!scopeCovers(m, resource)) continue;
    const perms = membershipPermissions(m);
    if (m.scopeType === 'PLATFORM' && perms.has('*')) return true;
    if (perms.has(permission)) return true;
  }
  return false;
}

/** All company ids the principal may act on with the given permission (for list filtering). */
export function companyIdsWith(principal: Principal, permission: Permission): string[] {
  if (principal.status !== 'ACTIVE') return [];
  return principal.memberships
    .filter((m) => m.scopeType === 'COMPANY' && m.companyId)
    .filter((m) => membershipPermissions(m).has(permission))
    .map((m) => m.companyId as string);
}

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
