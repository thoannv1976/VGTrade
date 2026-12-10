import { describe, expect, it } from 'vitest';
import {
  can,
  companyIdsWith,
  membershipPermissions,
  type MembershipLike,
  type Principal,
} from './index';

const T = 'TRAINING' as const;

const companyA: MembershipLike = {
  scopeType: 'COMPANY',
  tenantId: 'uni_a',
  classId: 'class_1',
  companyId: 'co_a',
  roles: ['STUDENT', 'COMPANY_CEO'],
  mode: T,
  status: 'ACTIVE',
};

const studentClass: MembershipLike = {
  scopeType: 'CLASS',
  tenantId: 'uni_a',
  classId: 'class_1',
  roles: ['STUDENT'],
  mode: T,
  status: 'ACTIVE',
};

function principal(memberships: MembershipLike[], extra: Partial<Principal> = {}): Principal {
  return { uid: 'u1', status: 'ACTIVE', memberships, ...extra };
}

const resA = { tenantId: 'uni_a', classId: 'class_1', companyId: 'co_a', mode: T };
const resB = { tenantId: 'uni_a', classId: 'class_1', companyId: 'co_b', mode: T };

describe('company isolation (T04, T22)', () => {
  const ceo = principal([companyA, studentClass]);

  it('CEO can manage own company', () => {
    expect(can(ceo, 'company.read', resA)).toBe(true);
    expect(can(ceo, 'products.create', resA)).toBe(true);
    expect(can(ceo, 'finance.read', resA)).toBe(true);
  });

  it('CEO cannot read another company in the same class', () => {
    expect(can(ceo, 'company.read', resB)).toBe(false);
    expect(can(ceo, 'products.read', resB)).toBe(false);
    expect(can(ceo, 'orders.read', resB)).toBe(false);
  });

  it('class-level STUDENT role does not leak company data', () => {
    const onlyClass = principal([studentClass]);
    expect(can(onlyClass, 'class.read', { tenantId: 'uni_a', classId: 'class_1', mode: T })).toBe(
      true,
    );
    expect(can(onlyClass, 'company.read', resA)).toBe(false);
  });

  it('missing ids never match (undefined !== undefined)', () => {
    const broken: MembershipLike = { ...companyA, companyId: undefined };
    expect(can(principal([broken]), 'company.read', { tenantId: 'uni_a', mode: T })).toBe(false);
  });
});

describe('company permission matrix', () => {
  const as = (role: MembershipLike['roles'][number]) =>
    principal([{ ...companyA, roles: ['STUDENT', role] }]);

  it('CTO designs the store but cannot create products or see finance', () => {
    expect(can(as('COMPANY_CTO'), 'store.design', resA)).toBe(true);
    expect(can(as('COMPANY_CTO'), 'products.create', resA)).toBe(false);
    expect(can(as('COMPANY_CTO'), 'finance.read', resA)).toBe(false);
  });

  it('only CEO manages members', () => {
    expect(can(as('COMPANY_CEO'), 'company.members.manage', resA)).toBe(true);
    for (const r of ['COMPANY_CMO', 'COMPANY_CSO', 'COMPANY_COO', 'COMPANY_CFO'] as const) {
      expect(can(as(r), 'company.members.manage', resA)).toBe(false);
    }
  });

  it('CSO handles quotations, CMO handles marketing', () => {
    expect(can(as('COMPANY_CSO'), 'quotations.manage', resA)).toBe(true);
    expect(can(as('COMPANY_CMO'), 'quotations.manage', resA)).toBe(false);
    expect(can(as('COMPANY_CMO'), 'marketing.manage', resA)).toBe(true);
  });

  it('every position can read analytics', () => {
    expect(can(as('COMPANY_CTO'), 'analytics.read', resA)).toBe(true);
  });

  it('lecturer can revoke and grant fine-grained permissions', () => {
    const custom = principal([
      {
        ...companyA,
        roles: ['COMPANY_CTO'],
        grantedPermissions: ['products.create'],
        revokedPermissions: ['store.design'],
      },
    ]);
    expect(can(custom, 'products.create', resA)).toBe(true);
    expect(can(custom, 'store.design', resA)).toBe(false);
  });

  it('a company position held at class scope grants nothing', () => {
    const wrongScope = principal([{ ...studentClass, roles: ['COMPANY_CEO'] }]);
    expect(can(wrongScope, 'company.read', resA)).toBe(false);
  });
});

describe('lecturer and university scope (T05)', () => {
  const lecturer = principal([
    {
      scopeType: 'CLASS',
      tenantId: 'uni_a',
      classId: 'class_1',
      roles: ['LECTURER'],
      mode: T,
      status: 'ACTIVE',
    },
  ]);

  it('lecturer approves products only in own class', () => {
    expect(can(lecturer, 'products.approve', resA)).toBe(true);
    expect(
      can(lecturer, 'products.approve', {
        tenantId: 'uni_a',
        classId: 'class_2',
        companyId: 'co_x',
        mode: T,
      }),
    ).toBe(false);
  });

  it('university admin A cannot touch university B', () => {
    const uniAdmin = principal([
      {
        scopeType: 'UNIVERSITY',
        tenantId: 'uni_a',
        roles: ['UNIVERSITY_ADMIN'],
        mode: T,
        status: 'ACTIVE',
      },
    ]);
    expect(can(uniAdmin, 'classes.manage', { tenantId: 'uni_a', mode: T })).toBe(true);
    expect(can(uniAdmin, 'classes.manage', { tenantId: 'uni_b', mode: T })).toBe(false);
    expect(can(uniAdmin, 'company.read', { ...resA, tenantId: 'uni_b' })).toBe(false);
  });
});

describe('account and membership status (T18)', () => {
  it('suspended user is denied everything', () => {
    expect(can(principal([companyA], { status: 'SUSPENDED' }), 'company.read', resA)).toBe(false);
  });

  it('revoked membership is denied', () => {
    expect(can(principal([{ ...companyA, status: 'REVOKED' }]), 'company.read', resA)).toBe(false);
    expect(companyIdsWith(principal([{ ...companyA, status: 'REVOKED' }]), 'company.read')).toEqual(
      [],
    );
  });
});

describe('TRAINING / LIVE separation (SEC05)', () => {
  it('training membership cannot act on live resources', () => {
    expect(can(principal([companyA]), 'company.read', { ...resA, mode: 'LIVE' })).toBe(false);
  });

  it('sensitive permissions are not derived from job titles in LIVE', () => {
    const live: MembershipLike = { ...companyA, roles: ['COMPANY_CEO'], mode: 'LIVE' };
    const liveRes = { ...resA, mode: 'LIVE' as const };
    expect(membershipPermissions(live).has('payments.refund')).toBe(false);
    expect(can(principal([live]), 'payments.refund', liveRes)).toBe(false);
    const granted = { ...live, grantedPermissions: ['payments.refund' as const] };
    expect(can(principal([granted]), 'payments.refund', liveRes)).toBe(true);
  });
});

describe('platform roles', () => {
  it('super admin via custom claims can do anything', () => {
    const sa = principal([], { platformRoles: ['SUPER_ADMIN'] });
    expect(can(sa, 'tenants.manage', {})).toBe(true);
    expect(can(sa, 'finance.read', resB)).toBe(true);
  });

  it('moderator cannot manage tenants', () => {
    const mod = principal([], { platformRoles: ['MODERATOR'] });
    expect(can(mod, 'products.moderate', resA)).toBe(true);
    expect(can(mod, 'tenants.manage', {})).toBe(false);
  });

  it('companyIdsWith lists only companies granting the permission', () => {
    const p = principal([companyA, { ...companyA, companyId: 'co_c', roles: ['COMPANY_CTO'] }]);
    expect(companyIdsWith(p, 'products.create')).toEqual(['co_a']);
    expect(companyIdsWith(p, 'store.design').sort()).toEqual(['co_a', 'co_c']);
  });
});
