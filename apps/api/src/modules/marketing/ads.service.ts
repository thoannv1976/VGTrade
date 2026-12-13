import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Permission } from '@vgtrade/permissions';
import { convertViaBase, searchTokens } from '@vgtrade/shared-utils';
import { AD_ATTRIBUTION_DAYS } from '@vgtrade/types';
import type { AdCampaignInput } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { chunk, newId, serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { prorate } from '../commerce/economics.js';
import { PaymentsService } from '../commerce/payments.service.js';
import { CompanyAccess } from '../companies/company-access.js';
import { MarketplaceService } from '../marketplace/marketplace.service.js';
import type { ProductDoc } from '../products/products.service.js';

export interface AdCampaignDoc extends AdCampaignInput {
  companyId: string;
  tenantId: string;
  classId: string;
  keywordTokens: string[];
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  impressions: number;
  clicks: number;
  spentMinor: number;
  conversions: number;
  attributedRevenueMinor: number;
}

const SLOTS = 3;
const DAY = 86_400_000;

/** Budget a campaign still occupies: its full budget while open, only real spend once finished. */
export const committedMinor = (
  c: Pick<AdCampaignDoc, 'status' | 'endsAt' | 'budgetMinor' | 'spentMinor'>,
  now = Date.now(),
) =>
  c.status === 'ENDED' || new Date(c.endsAt).getTime() <= now
    ? c.spentMinor
    : Math.max(c.budgetMinor, c.spentMinor);

const canServe = (c: AdCampaignDoc, now = Date.now()) =>
  c.status === 'ACTIVE' &&
  new Date(c.startsAt).getTime() <= now &&
  new Date(c.endsAt).getTime() > now &&
  c.spentMinor + c.bidMinor <= c.budgetMinor;

type Counters = Pick<
  AdCampaignDoc,
  'impressions' | 'clicks' | 'spentMinor' | 'conversions' | 'attributedRevenueMinor'
>;

/** CTR / ROAS etc. – null when the denominator is zero, never a made-up figure. */
export function adMetrics(c: Counters) {
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    impressions: c.impressions,
    clicks: c.clicks,
    spentMinor: c.spentMinor,
    conversions: c.conversions,
    attributedRevenueMinor: c.attributedRevenueMinor,
    ctrPct: c.impressions ? r((c.clicks / c.impressions) * 100) : null,
    avgCpcMinor: c.clicks ? Math.round(c.spentMinor / c.clicks) : null,
    roas: c.spentMinor ? r(c.attributedRevenueMinor / c.spentMinor) : null,
  };
}

export function sumCounters(rows: Counters[]): Counters {
  const sum = (k: keyof Counters) => rows.reduce((s, c) => s + c[k], 0);
  return {
    impressions: sum('impressions'),
    clicks: sum('clicks'),
    spentMinor: sum('spentMinor'),
    conversions: sum('conversions'),
    attributedRevenueMinor: sum('attributedRevenueMinor'),
  };
}

/**
 * Sponsored products (spec 28.1) paid with the VIRTUAL ad budget the lecturer allocated.
 * Cost per click; one charged click per viewer, campaign and day; own-company staff never see
 * (or pay for) their own ads. Revenue is attributed to the last click within 7 days.
 */
@Injectable()
export class AdsService implements OnModuleInit {
  constructor(
    private readonly companies: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly marketplace: MarketplaceService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.payments.onSettled(async (e) => {
      if (e.outcome === 'PAID') for (const id of e.orderIds) await this.attribute(id);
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

  /** Virtual ad budget of a company: allocated by the class simulation settings. */
  private async allocated(companyId: string, classId: string): Promise<number | null> {
    const [fin, cls] = await this.db.getAll(
      this.db.collection('companyFinance').doc(companyId),
      this.db.collection('classSimulations').doc(classId),
    );
    return (
      (fin!.get('adBudgetMinor') as number | undefined) ??
      (cls!.get('adBudgetMinor') as number | undefined) ??
      null
    );
  }

  // ------------------------------------------------------------------ seller side
  async list(p: AuthenticatedPrincipal, companyId: string) {
    const { company } = await this.company(p, companyId, 'analytics.read');
    const [snap, budget] = await Promise.all([
      this.db.collection('adCampaigns').where('companyId', '==', companyId).get(),
      this.allocated(companyId, company.classId),
    ]);
    const rows = snap.docs.map((d) => withId(d.id, d.data() as AdCampaignDoc));
    const committed = rows.reduce((s, c) => s + committedMinor(c), 0);
    return {
      budget: {
        currency: 'USD',
        allocatedMinor: budget,
        committedMinor: committed,
        availableMinor: budget === null ? 0 : Math.max(0, budget - committed),
        virtual: true,
      },
      totals: adMetrics(sumCounters(rows)),
      attributionDays: AD_ATTRIBUTION_DAYS,
      items: rows
        .map((c) => ({ ...c, serving: canServe(c), metrics: adMetrics(c) }))
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    };
  }

  async create(p: AuthenticatedPrincipal, companyId: string, input: AdCampaignInput) {
    const { company, scope } = await this.company(p, companyId, 'marketing.manage');
    await this.companies.writableClass(company.classId);
    if (company.status !== 'ACTIVE') throw Conflict('Only active companies can advertise');
    const products = await this.db.getAll(
      ...[...new Set(input.productIds)].map((id) => this.db.collection('products').doc(id)),
    );
    if (products.some((x) => x.get('companyId') !== companyId || x.get('listed') !== true))
      throw Invalid('Only your own products that are live on the marketplace can be advertised');
    const budget = await this.allocated(companyId, company.classId);
    if (budget === null)
      throw Conflict('The lecturer has not allocated an advertising budget to this class yet');
    const id = newId('ad');
    const doc: AdCampaignDoc = {
      ...input,
      productIds: products.map((x) => x.id),
      startsAt: new Date(input.startsAt).toISOString(),
      endsAt: new Date(input.endsAt).toISOString(),
      companyId,
      tenantId: company.tenantId,
      classId: company.classId,
      keywordTokens: [...new Set(input.keywords.flatMap((k) => searchTokens(k)))].slice(0, 60),
      status: 'ACTIVE',
      impressions: 0,
      clicks: 0,
      spentMinor: 0,
      conversions: 0,
      attributedRevenueMinor: 0,
    };
    await this.db.runTransaction(async (tx) => {
      const others = await tx.get(
        this.db.collection('adCampaigns').where('companyId', '==', companyId),
      );
      const committed = others.docs.reduce(
        (s, d) => s + committedMinor(d.data() as AdCampaignDoc),
        0,
      );
      if (committed + input.budgetMinor > budget)
        throw Conflict('The campaign exceeds the remaining virtual advertising budget', {
          availableMinor: Math.max(0, budget - committed),
        });
      tx.create(this.db.collection('adCampaigns').doc(id), {
        ...doc,
        simulated: true,
        createdBy: p.uid,
        createdAt: serverNow(),
      });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'ad_campaign.created',
      targetType: 'adCampaign',
      targetId: id,
      scope,
      details: { budgetMinor: input.budgetMinor, bidMinor: input.bidMinor },
    });
    return withId(id, doc);
  }

  /** Pause / resume / end. An ended campaign releases its unspent budget and cannot restart. */
  async setStatus(p: AuthenticatedPrincipal, id: string, status: AdCampaignDoc['status']) {
    const ref = this.db.collection('adCampaigns').doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw NotFound('Campaign');
    const c = snap.data() as AdCampaignDoc;
    const { company, scope } = await this.company(p, c.companyId, 'marketing.manage');
    await this.companies.writableClass(company.classId);
    await this.db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).get('status') === 'ENDED') throw Conflict('This campaign has ended');
      tx.update(ref, { status, updatedAt: serverNow() });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: `ad_campaign.${status.toLowerCase()}`,
      targetType: 'adCampaign',
      targetId: id,
      scope,
    });
    return withId(id, { ...c, status });
  }

  // ------------------------------------------------------------------ marketplace side
  /** Sponsored cards for a search, category or the home page – always labelled, never ranked in. */
  async serve(
    p: AuthenticatedPrincipal,
    q: { q?: string; category?: string; market?: string; currency: string },
  ) {
    const own = new Set(p.memberships.map((m) => m.companyId).filter(Boolean));
    const snap = await this.db
      .collection('adCampaigns')
      .where('status', '==', 'ACTIVE')
      .limit(500)
      .get();
    const now = Date.now();
    const live = snap.docs
      .map((d) => withId(d.id, d.data() as AdCampaignDoc))
      .filter((c) => canServe(c, now) && !own.has(c.companyId))
      .filter((c) => !q.market || !c.markets.length || c.markets.includes(q.market));
    if (!live.length) return { items: [] };
    const products = new Map<string, ProductDoc>();
    for (const part of chunk([...new Set(live.flatMap((c) => c.productIds))], 100))
      for (const d of await this.db.getAll(
        ...part.map((id) => this.db.collection('products').doc(id)),
      ))
        if (d.get('listed') === true) products.set(d.id, d.data() as ProductDoc);
    const tokens = q.q ? searchTokens(q.q) : [];
    const relevant = (c: AdCampaignDoc, x: ProductDoc) => {
      if (q.category && !x.categoryPath.includes(q.category)) return false;
      if (q.market && !(x.allowedMarkets as string[]).includes(q.market)) return false;
      if (!tokens.length) return true;
      const words = new Set([...c.keywordTokens, ...x.keywords]);
      return tokens.some((t) => words.has(t));
    };
    const picked: { campaign: AdCampaignDoc & { id: string }; productId: string }[] = [];
    const companies = new Set<string>();
    live.sort((a, b) => b.bidMinor - a.bidMinor || a.spentMinor - b.spentMinor);
    for (const c of live) {
      if (companies.has(c.companyId)) continue;
      const fit = c.productIds.filter((id) => products.has(id) && relevant(c, products.get(id)!));
      if (!fit.length) continue;
      companies.add(c.companyId);
      picked.push({ campaign: c, productId: fit[c.impressions % fit.length]! });
      if (picked.length >= SLOTS) break;
    }
    if (!picked.length) return { items: [] };
    const cards = await this.marketplace.cards(
      picked.map((x) => x.productId),
      q.currency,
    );
    const batch = this.db.batch();
    const items = picked.flatMap((x) => {
      const card = cards.get(x.productId);
      if (!card) return [];
      const token = newId('ade');
      batch.set(this.db.collection('adEvents').doc(token), {
        campaignId: x.campaign.id,
        companyId: x.campaign.companyId,
        productId: x.productId,
        viewerUid: p.uid,
        bidMinor: x.campaign.bidMinor,
        servedAt: new Date(now).toISOString(),
        expireAt: new Date(now + 3 * DAY), // Firestore TTL policy removes old tokens
      });
      batch.update(this.db.collection('adCampaigns').doc(x.campaign.id), {
        impressions: FieldValue.increment(1),
      });
      return [{ token, sponsored: true, product: card }];
    });
    await batch.commit();
    return { items };
  }

  /** A viewer opened a sponsored product: charge at most one click per campaign and day. */
  async click(p: AuthenticatedPrincipal, token: string) {
    const ref = this.db.collection('adEvents').doc(token);
    return this.db.runTransaction(async (tx) => {
      const ev = await tx.get(ref);
      if (!ev.exists || ev.get('viewerUid') !== p.uid) throw NotFound('Ad');
      const productId = ev.get('productId') as string;
      const now = new Date();
      if (now.getTime() - new Date(ev.get('servedAt') as string).getTime() > DAY)
        return { productId };
      const campaignId = ev.get('campaignId') as string;
      const cRef = this.db.collection('adCampaigns').doc(campaignId);
      const dayRef = this.db
        .collection('adClicks')
        .doc(`${campaignId}-${p.uid}-${now.toISOString().slice(0, 10)}`);
      const [cSnap, day] = await Promise.all([tx.get(cRef), tx.get(dayRef)]);
      const c = cSnap.data() as AdCampaignDoc;
      const price = Math.min(ev.get('bidMinor') as number, c.bidMinor);
      if (day.exists || !canServe(c, now.getTime())) return { productId };
      tx.create(dayRef, {
        campaignId,
        companyId: c.companyId,
        classId: c.classId,
        viewerUid: p.uid,
        productId,
        chargedMinor: price,
        at: now.toISOString(),
        simulated: true,
      });
      tx.update(cRef, { clicks: FieldValue.increment(1), spentMinor: FieldValue.increment(price) });
      tx.set(this.db.collection('adAttributions').doc(`${p.uid}-${productId}`), {
        campaignId,
        companyId: c.companyId,
        at: now.toISOString(),
      });
      return { productId };
    });
  }

  /** Credit paid order lines to the buyer's last ad click on that product (7 days, once). */
  private async attribute(orderId: string) {
    const snap = await this.db.collection('orders').doc(orderId).get();
    const o = snap.data();
    if (!o) return;
    const st = o.settlement as { subtotalMinor: number; grossSubtotalMinor?: number };
    const rates = (o.fx as { rates: Record<string, number> }).rates;
    const gross = st.grossSubtotalMinor ?? st.subtotalMinor;
    const byProduct = new Map<string, number>();
    for (const i of o.items as {
      productId: string | null;
      lineTotalMinor: number;
      quoteCurrency: string;
    }[]) {
      if (!i.productId) continue;
      const usd = convertViaBase(i.lineTotalMinor, i.quoteCurrency, 'USD', rates) ?? 0;
      byProduct.set(i.productId, (byProduct.get(i.productId) ?? 0) + usd);
    }
    for (const [productId, usd] of byProduct) {
      const at = await this.db
        .collection('adAttributions')
        .doc(`${o.buyerUid as string}-${productId}`)
        .get();
      if (!at.exists) continue;
      if (Date.now() - new Date(at.get('at') as string).getTime() > AD_ATTRIBUTION_DAYS * DAY)
        continue;
      const campaignId = at.get('campaignId') as string;
      const net = prorate(usd, st.subtotalMinor, gross); // after the voucher
      const convRef = this.db.collection('adConversions').doc(`${orderId}-${productId}`);
      await this.db.runTransaction(async (tx) => {
        if ((await tx.get(convRef)).exists) return;
        tx.create(convRef, {
          campaignId,
          orderId,
          productId,
          companyId: o.companyId as string,
          revenueUsdMinor: net,
          at: serverNow(),
        });
        tx.update(this.db.collection('adCampaigns').doc(campaignId), {
          conversions: FieldValue.increment(1),
          attributedRevenueMinor: FieldValue.increment(net),
        });
      });
    }
  }
}
