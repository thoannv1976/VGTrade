import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { withId } from '../../common/firestore.js';
import { orderEconomics, type ProductCost } from '../commerce/economics.js';
import { CompanyAccess } from '../companies/company-access.js';
import { CrmService } from '../crm/crm.service.js';
import { type AdCampaignDoc, adMetrics, sumCounters } from '../marketing/ads.service.js';

const DAY = 86_400_000;
const VN_OFFSET = 7 * 3_600_000;
/** Calendar month in Vietnam time, e.g. "2027-03". */
export const vnMonth = (iso: string) =>
  new Date(new Date(iso).getTime() + VN_OFFSET).toISOString().slice(0, 7);

export function lastMonths(n: number, now = new Date()): string[] {
  const vn = new Date(now.getTime() + VN_OFFSET);
  return Array.from({ length: n }, (_, i) =>
    new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - (n - 1 - i), 1))
      .toISOString()
      .slice(0, 7),
  );
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

/**
 * Seller dashboard (spec 17). Sections depend on the viewer's permissions: everybody in the
 * company sees sales and RFQs; cost prices and profit need finance.read; stock, marketing and
 * customer sections need the matching role. All amounts are USD minor units.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly companies: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly crm: CrmService,
  ) {}

  async company(p: AuthenticatedPrincipal, companyId: string, months = 6) {
    const company = await this.companies.company(companyId);
    const scope = this.companies.scope(company, companyId);
    this.authz.assert(p, 'analytics.read', scope);
    const db = this.companies.db;
    const finance = can(p, 'finance.read', scope);
    const marketing = can(p, 'marketing.manage', scope) || finance;
    const inventory = can(p, 'inventory.manage', scope);
    const [orderSnap, matches, quotes, costs, products, ads, crm] = await Promise.all([
      db.collection('orders').where('companyId', '==', companyId).limit(10_000).get(),
      db.collection('rfqMatches').where('companyId', '==', companyId).limit(2000).get(),
      db.collection('quotations').where('companyId', '==', companyId).limit(2000).get(),
      finance ? db.collection('productCosts').where('companyId', '==', companyId).get() : null,
      inventory ? db.collection('products').where('companyId', '==', companyId).get() : null,
      marketing ? db.collection('adCampaigns').where('companyId', '==', companyId).get() : null,
      this.crm.canRead(p, scope) ? this.crm.summary(companyId) : null,
    ]);
    const costOf = new Map(costs?.docs.map((d) => [d.id, d.data() as ProductCost]));
    const now = Date.now();
    const keys = lastMonths(months);
    const byMonth = new Map(keys.map((m) => [m, { revenue: 0, cogs: 0, orders: 0 }]));
    const markets = new Map<string, number>();
    const top = new Map<string, { name: string; quantity: number; orders: number }>();
    const byStatus: Record<string, number> = {};
    const zero = () => ({ revenue: 0, cogs: 0, platformFee: 0, orders: 0, estimated: 0 });
    const cur = zero();
    const prev = zero();
    let needAction = 0;

    for (const d of orderSnap.docs) {
      const o = withId(d.id, d.data());
      byStatus[o.status as string] = (byStatus[o.status as string] ?? 0) + 1;
      if (['CONFIRMED', 'PROCESSING', 'RETURN_REQUESTED'].includes(o.status as string))
        needAction++;
      const e = orderEconomics(o, costOf);
      if (!e) continue;
      const at = String(o.createdAt);
      const month = byMonth.get(vnMonth(at));
      if (month) {
        month.revenue += e.revenue;
        month.cogs += e.cogs;
        month.orders++;
      }
      const age = now - new Date(at).getTime();
      const bucket = age < 30 * DAY ? cur : age < 60 * DAY ? prev : null;
      if (bucket) {
        bucket.revenue += e.revenue;
        bucket.cogs += e.cogs;
        bucket.platformFee += e.platformFee;
        bucket.orders++;
        bucket.estimated += e.estimatedLines;
      }
      const country = (o.shippingAddress as { country: string }).country;
      markets.set(country, (markets.get(country) ?? 0) + e.revenue);
      for (const i of o.items as { sku: string; name: { en: string }; quantity: number }[]) {
        const t = top.get(i.name.en) ?? { name: i.name.en, quantity: 0, orders: 0 };
        t.quantity += i.quantity;
        t.orders++;
        top.set(i.name.en, t);
      }
    }
    const totalRevenue = [...markets.values()].reduce((s, v) => s + v, 0);
    const quoted = new Set(quotes.docs.map((q) => q.get('rfqId') as string));
    const count = (...st: string[]) =>
      quotes.docs.filter((q) => st.includes(q.get('status') as string)).length;

    return {
      currency: 'USD',
      simulated: true,
      asOf: new Date(now).toISOString(),
      sales: {
        revenue30: cur.revenue,
        revenuePrev30: prev.revenue,
        changePct: prev.revenue ? pct(cur.revenue - prev.revenue, prev.revenue) : null,
        orders30: cur.orders,
        needAction,
        byStatus,
        months: keys.map((m) => ({
          month: m,
          revenue: byMonth.get(m)!.revenue,
          orders: byMonth.get(m)!.orders,
        })),
        markets: [...markets.entries()]
          .map(([country, revenue]) => ({
            country,
            revenue,
            sharePct: pct(revenue, totalRevenue) ?? 0,
          }))
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 10),
        topProducts: [...top.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5),
      },
      b2b: {
        rfqs: matches.size,
        rfqsNew: matches.docs.filter((m) => !quoted.has(m.get('rfqId') as string)).length,
        quotationsOpen: count('SENT', 'NEGOTIATING'),
        quotationsAccepted: count('ACCEPTED'),
      },
      finance: finance
        ? {
            grossProfit30: cur.revenue - cur.cogs,
            grossMarginPct: pct(cur.revenue - cur.cogs, cur.revenue),
            cogs30: cur.cogs,
            platformFee30: cur.platformFee,
            estimatedCostLines: cur.estimated,
            months: keys.map((m) => ({
              month: m,
              grossProfit: byMonth.get(m)!.revenue - byMonth.get(m)!.cogs,
            })),
          }
        : null,
      marketing: ads
        ? {
            ...adMetrics(sumCounters(ads.docs.map((d) => d.data() as AdCampaignDoc))),
            campaigns: ads.size,
          }
        : null,
      inventory: products
        ? {
            lowStock: products.docs
              .filter(
                (d) =>
                  d.get('listed') === true &&
                  d.get('preorder') !== true &&
                  (d.get('stockAvailable') as number) <= (d.get('lowStockThreshold') as number),
              )
              .map((d) => ({
                id: d.id,
                name: d.get('name') as { en: string; vi?: string },
                available: d.get('stockAvailable') as number,
              })),
          }
        : null,
      crm: crm
        ? {
            open: crm.total - crm.lost - crm.funnel.at(-1)!.current,
            overdue: crm.overdue,
            forecast: crm.forecastUsdMinor,
            winRatePct: crm.winRatePct,
          }
        : null,
    };
  }
}
