import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_TRANSITIONS,
  PRODUCT_TRANSITIONS,
  SYSTEM_ROLES,
  INCOTERMS_2020,
  canTransition,
} from './index';

describe('domain constants', () => {
  it('has the 17 system roles and 11 Incoterms', () => {
    expect(SYSTEM_ROLES).toHaveLength(17);
    expect(INCOTERMS_2020).toHaveLength(11);
  });

  it('account lifecycle', () => {
    expect(canTransition(ACCOUNT_TRANSITIONS, 'INVITED', 'PENDING_VERIFICATION')).toBe(true);
    expect(canTransition(ACCOUNT_TRANSITIONS, 'ACTIVE', 'SUSPENDED')).toBe(true);
    expect(canTransition(ACCOUNT_TRANSITIONS, 'ARCHIVED', 'ACTIVE')).toBe(false);
  });

  it('product approval flow cannot skip review', () => {
    expect(canTransition(PRODUCT_TRANSITIONS, 'DRAFT', 'PUBLISHED')).toBe(false);
    expect(canTransition(PRODUCT_TRANSITIONS, 'UNDER_REVIEW', 'APPROVED')).toBe(true);
    expect(canTransition(PRODUCT_TRANSITIONS, 'APPROVED', 'PUBLISHED')).toBe(true);
  });
});
