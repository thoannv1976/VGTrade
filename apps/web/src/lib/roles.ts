import type { Me, MembershipView } from './auth-context';

const ADMIN_ROLES = ['UNIVERSITY_ADMIN', 'FACULTY_ADMIN'];

export function isPlatformStaff(me: Me): boolean {
  return me.platformRoles.some((r) => r === 'SUPER_ADMIN' || r === 'PLATFORM_ADMIN');
}

/** UI hint only – the API enforces every permission. */
export function isAdmin(me: Me, memberships: MembershipView[]): boolean {
  return (
    isPlatformStaff(me) || memberships.some((m) => m.roles.some((r) => ADMIN_ROLES.includes(r)))
  );
}

export function adminTenants(memberships: MembershipView[]): { id: string; name: string }[] {
  const map = new Map<string, string>();
  for (const m of memberships) {
    if (m.tenantId && m.roles.some((r) => ADMIN_ROLES.includes(r)))
      map.set(m.tenantId, m.universityName ?? m.tenantId);
  }
  return [...map].map(([id, name]) => ({ id, name }));
}
