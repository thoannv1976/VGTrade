import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Permission } from '@vgtrade/permissions';
import type { VoucherInput } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import type { PricedLine } from '../commerce/cart.service.js';
import { PaymentsService } from '../commerce/payments.service.js';
import { CompanyAccess } from '../companies/company-access.js';
import {
  type VoucherDoc,
  voucherDiscount,
  type VoucherIssue,
  voucherState,
} from './voucher-rules.js';

export interface AppliedVoucher {
  id: string;
  code: string;
  discountMinor: number;
  discountUsdMinor: number;
}

/**
 * Company vouchers (spec 28). The buyer only sends codes: eligibility and every discount are
 * computed on the server, and uses are counted in a transaction when the order is placed.
 */
@Injectable()
export class VouchersService implements OnModuleInit {
  constructor(
    private readonly companies: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.payments.onSettled(async (e) => {
      if (e.outcome === 'FAILED') await this.release(e.groupId);
    });
  }

  private get db() {
    return this.companies.db;
  }

  private async company(p: AuthenticatedPrincipal, companyId: string, permission: Permission) {
    const company = await this.companies.company(companyId);
    const scope = this.companies.scope(company, companyId);
    this.authz.assert(p, permission, scope);
    return { company, scope };
  }

  async list(p: AuthenticatedPrincipal, companyId: string) {
    await this.company(p, companyId, 'analytics.read');
    const snap = await this.db.collection('vouchers').where('companyId', '==', companyId).get();
    return snap.docs
      .map((d) => withId(d.id, d.data() as VoucherDoc))
      .map((v) => ({ ...v, issue: voucherState(v, 0) }))
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  }

  async create(p: AuthenticatedPrincipal, companyId: string, input: VoucherInput) {
    const { company, scope } = await this.company(p, companyId, 'marketing.manage');
    await this.companies.writableClass(company.classId);
    if (input.productIds.length) {
      const snaps = await this.db.getAll(
        ...input.productIds.map((id) => this.db.collection('products').doc(id)),
      );
      if (snaps.some((s) => s.get('companyId') !== companyId))
        throw Invalid('A voucher can only cover products of this company');
    }
    const id = `${companyId}-${input.code}`;
    const doc: VoucherDoc = {
      companyId,
      tenantId: company.tenantId,
      classId: company.classId,
      code: input.code,
      type: input.type,
      percent: input.type === 'PERCENT' ? (input.percent ?? null) : null,
      amountMinor: input.type === 'FIXED' ? (input.amountMinor ?? null) : null,
      currency: input.currency,
      minOrderMinor: input.minOrderMinor,
      maxDiscountMinor: input.maxDiscountMinor ?? null,
      usageLimit: input.usageLimit,
      perBuyerLimit: input.perBuyerLimit,
      productIds: input.productIds,
      startsAt: new Date(input.startsAt).toISOString(),
      endsAt: new Date(input.endsAt).toISOString(),
      status: 'ACTIVE',
      usedCount: 0,
    };
    const ref = this.db.collection('vouchers').doc(id);
    await this.db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) throw Conflict(`Voucher ${input.code} already exists`);
      tx.create(ref, { ...doc, simulated: true, createdBy: p.uid, createdAt: serverNow() });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'voucher.created',
      targetType: 'voucher',
      targetId: id,
      scope,
      details: { code: input.code, type: input.type },
    });
    return withId(id, doc);
  }

  async setStatus(p: AuthenticatedPrincipal, id: string, status: 'ACTIVE' | 'PAUSED') {
    const ref = this.db.collection('vouchers').doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw NotFound('Voucher');
    const v = snap.data() as VoucherDoc;
    const { company, scope } = await this.company(p, v.companyId, 'marketing.manage');
    await this.companies.writableClass(company.classId);
    await ref.update({ status, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: `voucher.${status === 'ACTIVE' ? 'resumed' : 'paused'}`,
      targetType: 'voucher',
      targetId: id,
      scope,
    });
    return withId(id, { ...v, status });
  }

  /** Best voucher per seller for the given codes, plus the reason each unused code was refused. */
  async apply(
    uid: string,
    codes: string[],
    sellers: Map<string, PricedLine[]>,
    conv: (minor: number, from: string, to: string) => number,
    currency: string,
  ) {
    const applied = new Map<string, AppliedVoucher>();
    const issues: { code: string; reason: VoucherIssue }[] = [];
    const valid = [...new Set(codes)].filter((c) => {
      if (/^[A-Z0-9]{4,20}$/.test(c)) return true;
      issues.push({ code: c, reason: 'NOT_FOUND' });
      return false;
    });
    const refs = valid.flatMap((code) => [...sellers.keys()].map((c) => ({ code, companyId: c })));
    if (!refs.length) return { applied, issues };
    const ids = refs.map((r) => `${r.companyId}-${r.code}`);
    const [vouchers, usage] = await Promise.all([
      this.db.getAll(...ids.map((id) => this.db.collection('vouchers').doc(id))),
      this.db.getAll(...ids.map((id) => this.db.collection('voucherUsage').doc(`${id}-${uid}`))),
    ]);
    for (const code of valid) {
      let best: VoucherIssue | null = 'NOT_FOUND';
      for (const [i, r] of refs.entries()) {
        if (r.code !== code || !vouchers[i]!.exists) continue;
        const v = vouchers[i]!.data() as VoucherDoc;
        const state = voucherState(v, (usage[i]!.get('count') as number | undefined) ?? 0);
        if (state) {
          best = state;
          continue;
        }
        const lines = sellers.get(r.companyId)!;
        const d = voucherDiscount(v, lines, conv, currency);
        const usd = voucherDiscount(v, lines, conv, 'USD');
        if ('issue' in d || 'issue' in usd) {
          best = 'issue' in d ? d.issue : 'NOT_ELIGIBLE';
          continue;
        }
        const prev = applied.get(r.companyId);
        const next: AppliedVoucher = {
          id: ids[i]!,
          code,
          discountMinor: d.discountMinor,
          discountUsdMinor: usd.discountMinor,
        };
        if (prev) {
          // one voucher per seller: keep the larger discount and report the other code
          const keepNew = next.discountMinor > prev.discountMinor;
          issues.push({ code: keepNew ? prev.code : code, reason: 'NOT_COMBINABLE' });
          if (keepNew) applied.set(r.companyId, next);
        } else applied.set(r.companyId, next);
        best = null;
      }
      if (best) issues.push({ code, reason: best });
    }
    return { applied, issues };
  }

  /** Count one use per applied voucher, re-checking every limit inside the transaction. */
  async redeem(uid: string, groupId: string, applied: Map<string, AppliedVoucher>) {
    if (!applied.size) return;
    await this.db.runTransaction(async (tx) => {
      const rows = [...applied.entries()];
      const snaps = await Promise.all(
        rows.map(async ([companyId, a]) => {
          const vRef = this.db.collection('vouchers').doc(a.id);
          const uRef = this.db.collection('voucherUsage').doc(`${a.id}-${uid}`);
          const [v, u] = await Promise.all([tx.get(vRef), tx.get(uRef)]);
          return { companyId, a, vRef, uRef, v, u };
        }),
      );
      for (const s of snaps) {
        const state = s.v.exists
          ? voucherState(s.v.data() as VoucherDoc, (s.u.get('count') as number | undefined) ?? 0)
          : 'NOT_FOUND';
        if (state)
          throw Conflict(`Voucher ${s.a.code} can no longer be used`, {
            voucherIssues: [{ code: s.a.code, reason: state }],
          });
      }
      for (const s of snaps) {
        tx.update(s.vRef, { usedCount: FieldValue.increment(1) });
        tx.set(
          s.uRef,
          { voucherId: s.a.id, buyerUid: uid, count: FieldValue.increment(1) },
          { merge: true },
        );
        tx.create(this.db.collection('voucherRedemptions').doc(`${groupId}-${s.companyId}`), {
          groupId,
          companyId: s.companyId,
          voucherId: s.a.id,
          buyerUid: uid,
          discountUsdMinor: s.a.discountUsdMinor,
          status: 'USED',
          at: serverNow(),
        });
      }
    });
  }

  /** Give the uses of an unpaid checkout back (cancelled or failed payment). Safe to repeat. */
  async release(groupId: string) {
    const found = await this.db
      .collection('voucherRedemptions')
      .where('groupId', '==', groupId)
      .get();
    for (const d of found.docs) {
      await this.db.runTransaction(async (tx) => {
        const r = await tx.get(d.ref);
        if (r.get('status') !== 'USED') return;
        const voucherId = r.get('voucherId') as string;
        tx.update(d.ref, { status: 'RELEASED', releasedAt: serverNow() });
        tx.update(this.db.collection('vouchers').doc(voucherId), {
          usedCount: FieldValue.increment(-1),
        });
        tx.update(
          this.db.collection('voucherUsage').doc(`${voucherId}-${r.get('buyerUid') as string}`),
          { count: FieldValue.increment(-1) },
        );
      });
    }
  }
}
