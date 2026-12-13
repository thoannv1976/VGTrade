import { Inject, Injectable, Logger } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { convertViaBase, formatMoney, lineTotal } from '@vgtrade/shared-utils';
import { INCOTERM_GUIDE, type Incoterm } from '@vgtrade/types';
import type { QuotationDraft } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { nextNumber } from '../../common/counters.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { PaymentsService } from '../commerce/payments.service.js';
import { shippingQuote } from '../commerce/shipping.js';
import { FxService } from '../marketplace/fx.service.js';
import { NotificationsService } from './notifications.service.js';
import { PAYMENT_TERM_LABELS, renderTradePdf } from './trade-pdf.js';
import { type RfqDoc, RfqsService } from './rfqs.service.js';

export interface QuotationVersion extends QuotationDraft {
  version: number;
  subtotalMinor: number;
  totalMinor: number;
  warnings: string[];
  incotermsVersion: '2020';
  sentAt: string;
  sentBy: string;
}

interface QuotationDoc {
  number: string;
  rfqId: string;
  rfqNumber: string;
  companyId: string;
  companyName: string;
  tenantId: string;
  classId: string;
  mode: 'TRAINING' | 'LIVE';
  buyerUid: string;
  status: string;
  currentVersion: number;
  draft: QuotationDraft | null;
  latest: QuotationVersion | null;
  negotiation: {
    at: string;
    by: 'BUYER' | 'SELLER';
    message: string;
    targetUnitPriceMinor?: number;
  }[];
  [key: string]: unknown;
}

/** Incoterms 2020 guidance as non-binding warnings on a quotation (spec 26). */
export function incotermWarnings(
  d: Pick<QuotationDraft, 'incoterm' | 'freightMinor' | 'insuranceMinor'>,
): string[] {
  const g = INCOTERM_GUIDE[d.incoterm as Incoterm];
  const w: string[] = [];
  if (g.mainCarriage === 'BUYER' && d.freightMinor > 0)
    w.push(
      `${d.incoterm}: main carriage is normally paid by the buyer – check whether freight should be quoted.`,
    );
  if (g.mainCarriage === 'SELLER' && d.freightMinor === 0)
    w.push(`${d.incoterm}: the seller normally pays main carriage – freight is 0.`);
  if (g.insurance === 'SELLER_REQUIRED' && d.insuranceMinor === 0)
    w.push(`${d.incoterm}: the seller must insure the goods – insurance is 0.`);
  if (g.importClearance === 'SELLER')
    w.push(`${d.incoterm}: the seller pays import duties and clears customs at destination.`);
  return w;
}

function totals(d: QuotationDraft) {
  const subtotal = d.items.reduce((s, i) => s + lineTotal(i.unitPriceMinor, i.quantity), 0);
  return {
    subtotalMinor: subtotal,
    totalMinor: subtotal + d.freightMinor + d.insuranceMinor + d.developmentCostMinor,
  };
}

/**
 * Quotations (spec 22.2, 22.3): one negotiation thread per (RFQ, supplier) with immutable sent
 * versions, buyer counter-offers, side-by-side comparison, acceptance → proforma invoice + B2B order.
 */
@Injectable()
export class QuotationsService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly rfqs: RfqsService,
    private readonly payments: PaymentsService,
    private readonly fx: FxService,
    private readonly notifications: NotificationsService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  private scope(q: {
    tenantId: string;
    classId: string;
    companyId: string;
    mode: 'TRAINING' | 'LIVE';
  }) {
    return { tenantId: q.tenantId, classId: q.classId, companyId: q.companyId, mode: q.mode };
  }

  private async load(id: string) {
    const snap = await this.db.collection('quotations').doc(id).get();
    if (!snap.exists) throw NotFound('Quotation');
    return withId(snap.id, snap.data() as QuotationDoc);
  }

  /** Buyer of the RFQ or a member of the quoting company (company.read). */
  private async loadVisible(p: AuthenticatedPrincipal, id: string) {
    const q = await this.load(id);
    const isBuyer = q.buyerUid === p.uid;
    if (!isBuyer && !can(p, 'company.read', this.scope(q))) throw NotFound('Quotation');
    return { q, isBuyer };
  }

  // ------------------------------------------------------------------ supplier side
  async saveDraft(
    p: AuthenticatedPrincipal,
    rfqId: string,
    companyId: string,
    draft: QuotationDraft,
  ) {
    const company = await this.db.collection('companies').doc(companyId).get();
    if (!company.exists) throw NotFound('Company');
    const scope = {
      tenantId: company.get('tenantId'),
      classId: company.get('classId'),
      companyId,
      mode: company.get('mode') ?? 'TRAINING',
    };
    this.authz.assert(p, 'quotations.manage', scope);
    if (company.get('status') !== 'ACTIVE')
      throw Conflict('Only active companies can send quotations');
    const rfq = await this.rfqs.load(rfqId);
    if (rfq.status !== 'OPEN') throw Conflict(`RFQ is ${rfq.status}`);
    if (!this.rfqs.ownCompanies(p).has(companyId))
      throw Forbidden('Only members of the quoting company can prepare its quotation');
    if (rfq.buyerUid === p.uid || (rfq.buyerCompanyIds ?? []).includes(companyId))
      throw Conflict('A company cannot quote on its own request');
    if (rfq.visibility === 'INVITED' && rfq.invitedCompanyId !== companyId)
      throw Forbidden('This RFQ was sent to another supplier');
    if (draft.validUntil < new Date().toISOString().slice(0, 10))
      throw Invalid('validUntil is in the past');
    const id = `${rfqId}-${companyId}`;
    const ref = this.db.collection('quotations').doc(id);
    const existing = await ref.get();
    if (
      existing.exists &&
      ['ACCEPTED', 'NOT_SELECTED', 'WITHDRAWN', 'REJECTED'].includes(
        existing.get('status') as string,
      )
    ) {
      throw Conflict(`Quotation is ${existing.get('status') as string}`);
    }
    if (!existing.exists) {
      await ref.set({
        number: await nextNumber(this.db, 'quotations', 'Q'),
        rfqId,
        rfqNumber: rfq.number,
        companyName: company.get('name'),
        ...scope,
        buyerUid: rfq.buyerUid,
        status: 'DRAFT',
        currentVersion: 0,
        draft,
        latest: null,
        negotiation: [],
        simulated: true,
        createdAt: serverNow(),
      });
      // a supplier that found the RFQ on the public board becomes a match
      const matchRef = this.db.collection('rfqMatches').doc(`${rfqId}-${companyId}`);
      if (!(await matchRef.get()).exists)
        await matchRef.set({
          rfqId,
          companyId,
          score: 0,
          reasons: ['SELF_SELECTED'],
          createdAt: serverNow(),
        });
    } else {
      await ref.update({ draft, updatedAt: serverNow() });
    }
    return this.get(p, id);
  }

  /** Freeze the draft as the next version (T13) and notify the buyer. */
  async send(p: AuthenticatedPrincipal, id: string) {
    const q = await this.load(id);
    this.authz.assert(p, 'quotations.manage', this.scope(q));
    if (!q.draft) throw Conflict('Nothing to send – save a draft first');
    if (!['DRAFT', 'SENT', 'NEGOTIATING'].includes(q.status))
      throw Conflict(`Quotation is ${q.status}`);
    const rfq = await this.rfqs.load(q.rfqId);
    if (rfq.status !== 'OPEN') throw Conflict(`RFQ is ${rfq.status}`);
    const version: QuotationVersion = {
      ...q.draft,
      ...totals(q.draft),
      version: q.currentVersion + 1,
      warnings: incotermWarnings(q.draft),
      incotermsVersion: '2020',
      sentAt: new Date().toISOString(),
      sentBy: p.uid,
    };
    const batch = this.db.batch();
    batch.set(this.db.collection('quotationVersions').doc(`${id}-v${version.version}`), {
      quotationId: id,
      companyId: q.companyId,
      buyerUid: q.buyerUid,
      ...version,
    });
    batch.update(this.db.collection('quotations').doc(id), {
      status: 'SENT',
      currentVersion: version.version,
      latest: version,
      draft: null,
      updatedAt: serverNow(),
    });
    await batch.commit();
    await this.notifications.notify({
      uid: q.buyerUid,
      type: 'QUOTATION_RECEIVED',
      title: `${q.companyName}: ${q.number} v${version.version} for ${q.rfqNumber}`,
      link: `/buyer/rfqs/${q.rfqId}`,
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'quotation.sent',
      targetType: 'quotation',
      targetId: id,
      scope: this.scope(q),
      details: { version: version.version, total: version.totalMinor, currency: version.currency },
    });
    await this.changed(id);
    for (const hook of this.sentHooks) {
      // e.g. a simulated AI buyer answering – must never make the supplier's send fail
      await hook(id).catch((err: unknown) =>
        this.logger.error(`quotation hook failed for ${id}`, err as Error),
      );
    }
    return this.get(p, id);
  }

  private readonly logger = new Logger(QuotationsService.name);
  private readonly sentHooks: ((quotationId: string) => Promise<void>)[] = [];
  /** Register a callback run after a new version is sent (used by AI buyers). */
  onSent(hook: (quotationId: string) => Promise<void>) {
    this.sentHooks.push(hook);
  }

  private readonly changeHooks: ((quotationId: string) => Promise<void>)[] = [];
  /** Register a callback run after every status change (CRM pipeline). */
  onChanged(hook: (quotationId: string) => Promise<void>) {
    this.changeHooks.push(hook);
  }
  private async changed(id: string) {
    for (const hook of this.changeHooks)
      await hook(id).catch((err: unknown) =>
        this.logger.error(`quotation change hook failed for ${id}`, err as Error),
      );
  }

  /** The buyer declines the quotation (status REJECTED) with a message. */
  async decline(p: AuthenticatedPrincipal, id: string, message: string) {
    const q = await this.load(id);
    if (q.buyerUid !== p.uid) throw NotFound('Quotation');
    if (!['SENT', 'NEGOTIATING'].includes(q.status)) throw Conflict(`Quotation is ${q.status}`);
    await this.db
      .collection('quotations')
      .doc(id)
      .update({
        status: 'REJECTED',
        negotiation: FieldValue.arrayUnion({ at: new Date().toISOString(), by: 'BUYER', message }),
        updatedAt: serverNow(),
      });
    await this.notifications.notify({
      companyId: q.companyId,
      type: 'QUOTATION_DECLINED',
      title: `${q.number}: declined by the buyer`,
      link: `/seller/rfqs/${q.rfqId}?company=${q.companyId}`,
    });
    await this.changed(id);
  }

  async withdraw(p: AuthenticatedPrincipal, id: string) {
    const q = await this.load(id);
    this.authz.assert(p, 'quotations.manage', this.scope(q));
    if (['ACCEPTED', 'NOT_SELECTED'].includes(q.status)) throw Conflict(`Quotation is ${q.status}`);
    await this.db
      .collection('quotations')
      .doc(id)
      .update({ status: 'WITHDRAWN', updatedAt: serverNow() });
    await this.changed(id);
    return this.get(p, id);
  }

  // ------------------------------------------------------------------ read
  async get(p: AuthenticatedPrincipal, id: string) {
    const { q, isBuyer } = await this.loadVisible(p, id);
    const versions = await this.db
      .collection('quotationVersions')
      .where('quotationId', '==', id)
      .get();
    const list = versions.docs
      .map((d) => d.data() as QuotationVersion)
      .sort((a, b) => a.version - b.version);
    const expired = q.latest ? q.latest.validUntil < new Date().toISOString().slice(0, 10) : false;
    return {
      quotation: { ...q, draft: isBuyer ? null : q.draft },
      versions: list,
      isBuyer,
      expired,
      canManage: can(p, 'quotations.manage', this.scope(q)),
    };
  }

  /** Buyer comparison of the latest sent versions in one currency. */
  async forRfq(p: AuthenticatedPrincipal, rfqId: string, currency = 'USD') {
    const rfq = await this.rfqs.load(rfqId);
    if (rfq.buyerUid !== p.uid) throw NotFound('RFQ');
    const snap = await this.db.collection('quotations').where('rfqId', '==', rfqId).limit(50).get();
    const fx = await this.fx.current();
    const today = new Date().toISOString().slice(0, 10);
    const conv = (m: number, c: string) => convertViaBase(m, c, currency, fx.rates);
    return snap.docs
      .map((d) => withId(d.id, d.data() as QuotationDoc))
      .filter((q) => q.latest)
      .map((q) => {
        const v = q.latest!;
        const qty = v.items.reduce((s, i) => s + i.quantity, 0);
        return {
          id: q.id,
          number: q.number,
          companyId: q.companyId,
          companyName: q.companyName,
          status: q.status,
          version: v.version,
          currency: v.currency,
          totalMinor: v.totalMinor,
          incoterm: v.incoterm,
          namedPlace: v.namedPlace,
          paymentTerms: v.paymentTerms,
          leadTimeDays: v.leadTimeDays,
          validUntil: v.validUntil,
          expired: v.validUntil < today,
          sample: v.sample,
          warnings: v.warnings,
          compare: {
            currency,
            totalMinor: conv(v.totalMinor, v.currency),
            avgUnitPriceMinor: qty ? conv(Math.round(v.subtotalMinor / qty), v.currency) : null,
          },
        };
      })
      .sort((a, b) => (a.compare.totalMinor ?? 0) - (b.compare.totalMinor ?? 0));
  }

  async mineForCompany(p: AuthenticatedPrincipal, companyId: string) {
    const company = await this.db.collection('companies').doc(companyId).get();
    if (!company.exists) throw NotFound('Company');
    this.authz.assert(p, 'company.read', {
      tenantId: company.get('tenantId'),
      classId: company.get('classId'),
      companyId,
      mode: company.get('mode'),
    });
    const snap = await this.db
      .collection('quotations')
      .where('companyId', '==', companyId)
      .limit(200)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  // ------------------------------------------------------------------ buyer side
  async counter(
    p: AuthenticatedPrincipal,
    id: string,
    input: { message: string; targetUnitPriceMinor?: number },
  ) {
    const q = await this.load(id);
    if (q.buyerUid !== p.uid) throw NotFound('Quotation');
    if (!['SENT', 'NEGOTIATING'].includes(q.status)) throw Conflict(`Quotation is ${q.status}`);
    await this.db
      .collection('quotations')
      .doc(id)
      .update({
        status: 'NEGOTIATING',
        negotiation: FieldValue.arrayUnion({ at: new Date().toISOString(), by: 'BUYER', ...input }),
        updatedAt: serverNow(),
      });
    await this.notifications.notify({
      companyId: q.companyId,
      type: 'QUOTATION_COUNTER',
      title: `${q.number}: buyer counter-offer`,
      link: `/seller/rfqs/${q.rfqId}?company=${q.companyId}`,
    });
    await this.changed(id);
    return this.get(p, id);
  }

  /**
   * Accept one version: quotation ACCEPTED, RFQ AWARDED, other quotations NOT_SELECTED, then a
   * proforma invoice and a B2B order with a (simulated) T/T payment are created.
   */
  async accept(p: AuthenticatedPrincipal, id: string, version: number) {
    const q = await this.load(id);
    if (q.buyerUid !== p.uid) throw NotFound('Quotation');
    if (!q.latest || version !== q.currentVersion)
      throw Conflict('Only the latest sent version can be accepted');
    if (q.latest.validUntil < new Date().toISOString().slice(0, 10))
      throw Conflict('This quotation has expired – ask the supplier for a new version');
    const rfqRef = this.db.collection('rfqs').doc(q.rfqId);
    await this.db.runTransaction(async (tx) => {
      const [rfq, cur, others] = await Promise.all([
        tx.get(rfqRef),
        tx.get(this.db.collection('quotations').doc(id)),
        tx.get(this.db.collection('quotations').where('rfqId', '==', q.rfqId)),
      ]);
      if (rfq.get('status') !== 'OPEN') throw Conflict(`RFQ is ${rfq.get('status') as string}`);
      if (!['SENT', 'NEGOTIATING'].includes(cur.get('status') as string))
        throw Conflict(`Quotation is ${cur.get('status') as string}`);
      tx.update(rfqRef, { status: 'AWARDED', awardedQuotationId: id, awardedAt: serverNow() });
      tx.update(cur.ref, { status: 'ACCEPTED', acceptedVersion: version, acceptedAt: serverNow() });
      for (const o of others.docs)
        if (o.id !== id && !['WITHDRAWN', 'REJECTED'].includes(o.get('status') as string))
          tx.update(o.ref, { status: 'NOT_SELECTED' });
    });
    const rfq = await this.rfqs.load(q.rfqId);
    const v = q.latest;
    const result = await this.createB2bOrder(p, q, rfq, {
      kind: 'CONTRACT',
      items: v.items,
      currency: v.currency,
      subtotalMinor: v.subtotalMinor,
      extrasMinor: v.freightMinor + v.insuranceMinor + v.developmentCostMinor,
      version: v,
    });
    await this.notifications.notify({
      companyId: q.companyId,
      type: 'QUOTATION_ACCEPTED',
      title: `${q.number} v${version} accepted – ${result.order.number}`,
      link: `/seller/orders/${result.order.id}`,
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'quotation.accepted',
      targetType: 'quotation',
      targetId: id,
      scope: this.scope(q),
      details: { version, orderId: result.order.id },
    });
    await this.changed(id);
    return { ...(await this.get(p, id)), ...result };
  }

  /** Buyer orders a sample at the quoted sample price (express freight added). */
  async sampleOrder(p: AuthenticatedPrincipal, id: string) {
    const q = await this.load(id);
    if (q.buyerUid !== p.uid) throw NotFound('Quotation');
    const v = q.latest;
    if (!v?.sample.available || v.sample.priceMinor === undefined)
      throw Conflict('This quotation does not offer samples');
    const rfq = await this.rfqs.load(q.rfqId);
    const fx = await this.fx.current();
    const freightUsd = shippingQuote('EXPRESS', rfq.destinationCountry, 1000).usdMinor;
    const qty = v.sample.quantity ?? 1;
    return this.createB2bOrder(p, q, rfq, {
      kind: 'SAMPLE',
      items: [
        {
          description: `Sample – ${v.items[0]!.description}`,
          quantity: qty,
          unit: v.items[0]!.unit,
          unitPriceMinor: v.sample.priceMinor,
        },
      ],
      currency: v.currency,
      subtotalMinor: lineTotal(v.sample.priceMinor, qty),
      extrasMinor: convertViaBase(freightUsd, 'USD', v.currency, fx.rates) ?? 0,
      version: v,
    });
  }

  private async createB2bOrder(
    p: AuthenticatedPrincipal,
    q: QuotationDoc & { id: string },
    rfq: RfqDoc & { id: string },
    o: {
      kind: 'CONTRACT' | 'SAMPLE';
      items: QuotationDraft['items'];
      currency: string;
      subtotalMinor: number;
      extrasMinor: number;
      version: QuotationVersion;
    },
  ) {
    const fx = await this.fx.current();
    const total = o.subtotalMinor + o.extrasMinor;
    const usd = (m: number) => convertViaBase(m, o.currency, 'USD', fx.rates) ?? 0;
    const groupId = newId('chk');
    const orderId = newId('ord');
    const docId = newId('doc');
    const number = await nextNumber(this.db, 'orders', 'VG');
    const piNumber = await nextNumber(this.db, 'proforma', 'PI');
    const buyer = await this.db.collection('users').doc(p.uid).get();
    const payment = await this.payments.create({
      groupId,
      buyerUid: p.uid,
      method: 'SIMULATED_BANK_TRANSFER',
      amountMinor: total,
      currency: o.currency,
      orderIds: [orderId],
    });
    const order = {
      number,
      groupId,
      type: o.kind === 'SAMPLE' ? 'B2B_SAMPLE' : 'B2B',
      rfqId: rfq.id,
      quotationId: q.id,
      quotationVersion: o.version.version,
      proformaInvoiceId: docId,
      paymentId: payment.id,
      buyerUid: p.uid,
      buyerName: (buyer.get('fullName') as string | undefined) ?? null,
      companyId: q.companyId,
      companyName: q.companyName,
      tenantId: q.tenantId,
      classId: q.classId,
      mode: q.mode,
      simulated: true,
      items: o.items.map((i) => ({
        productId: i.productId ?? null,
        sku: i.productId ? 'QUOTED' : 'CUSTOM',
        name: { en: i.description },
        variant: null,
        image: null,
        unit: i.unit,
        quantity: i.quantity,
        quoteCurrency: o.currency,
        unitPriceMinor: i.unitPriceMinor,
        lineTotalMinor: lineTotal(i.unitPriceMinor, i.quantity),
      })),
      paymentCurrency: o.currency,
      subtotalMinor: o.subtotalMinor,
      shippingMinor: o.extrasMinor,
      dutiesMinor: 0,
      totalMinor: total,
      refundedMinor: 0,
      settlement: {
        currency: 'USD',
        subtotalMinor: usd(o.subtotalMinor),
        shippingMinor: usd(o.extrasMinor),
        totalMinor: usd(total),
        platformFeeMinor: Math.round((usd(o.subtotalMinor) * this.env.PLATFORM_FEE_BPS) / 10_000),
      },
      fx: {
        rates: fx.rates,
        updatedAt: fx.updatedAt,
        source: fx.source,
        simulated: fx.simulated,
        capturedAt: new Date().toISOString(),
      },
      shippingAddress: {
        fullName: (buyer.get('fullName') as string | undefined) ?? 'Buyer',
        line1: rfq.destinationPort ?? o.version.namedPlace,
        city: o.version.namedPlace,
        postalCode: '',
        country: rfq.destinationCountry,
        phone: '',
        email: '',
      },
      shippingMethod: o.kind === 'SAMPLE' ? 'EXPRESS' : 'STANDARD',
      incoterm: o.version.incoterm,
      namedPlace: o.version.namedPlace,
      paymentTerms: o.version.paymentTerms,
      carrier: o.kind === 'SAMPLE' ? 'DHL' : 'SEA_FREIGHT',
      estimatedTransitDays: o.kind === 'SAMPLE' ? 5 : o.version.leadTimeDays,
      status: 'PENDING',
      paymentStatus: 'UNPAID',
      shippingStatus: 'NOT_READY',
      reservationIds: [],
      timeline: [
        {
          at: new Date().toISOString(),
          event: o.kind === 'SAMPLE' ? 'SAMPLE_ORDERED' : 'QUOTATION_ACCEPTED',
          by: p.uid,
        },
      ],
      createdAt: serverNow(),
    };
    const pi = {
      type: 'PROFORMA_INVOICE',
      number: piNumber,
      orderId,
      quotationId: q.id,
      quotationNumber: q.number,
      quotationVersion: o.version.version,
      rfqNumber: rfq.number,
      companyId: q.companyId,
      companyName: q.companyName,
      tenantId: q.tenantId,
      classId: q.classId,
      buyerUid: p.uid,
      buyerName: order.buyerName,
      currency: o.currency,
      items: order.items,
      subtotalMinor: o.subtotalMinor,
      extrasMinor: o.extrasMinor,
      totalMinor: total,
      incoterm: o.version.incoterm,
      namedPlace: o.version.namedPlace,
      paymentTerms: o.version.paymentTerms,
      leadTimeDays: o.version.leadTimeDays,
      kind: o.kind,
      simulated: true,
      issuedAt: new Date().toISOString(),
      createdAt: serverNow(),
    };
    const batch = this.db.batch();
    batch.set(this.db.collection('orders').doc(orderId), order);
    batch.set(this.db.collection('tradeDocuments').doc(docId), pi);
    batch.set(this.db.collection('orderGroups').doc(groupId), {
      buyerUid: p.uid,
      orderIds: [orderId],
      paymentId: payment.id,
      currency: o.currency,
      totalMinor: total,
      status: 'AWAITING_PAYMENT',
      createdAt: serverNow(),
    });
    await batch.commit();
    return {
      order: { id: orderId, number },
      proformaInvoice: { id: docId, number: piNumber },
      payment: { id: payment.id },
    };
  }

  // ------------------------------------------------------------------ documents
  async versionPdf(p: AuthenticatedPrincipal, id: string, version: number) {
    const { q } = await this.loadVisible(p, id);
    const snap = await this.db.collection('quotationVersions').doc(`${id}-v${version}`).get();
    if (!snap.exists) throw NotFound('Quotation version');
    const v = snap.data() as QuotationVersion;
    const rfq = await this.rfqs.load(q.rfqId);
    const pdf = await renderTradePdf({
      title: 'QUOTATION',
      number: `${q.number} v${v.version}`,
      issuedAt: v.sentAt,
      seller: { name: q.companyName },
      buyer: { name: rfq.buyerDisplay, country: rfq.destinationCountry },
      reference: q.rfqNumber,
      currency: v.currency,
      items: v.items,
      extras: [
        { label: 'Freight', amountMinor: v.freightMinor },
        { label: 'Insurance', amountMinor: v.insuranceMinor },
        { label: 'Development / tooling', amountMinor: v.developmentCostMinor },
      ],
      totalMinor: v.totalMinor,
      terms: [
        ['Incoterms® 2020', `${v.incoterm} ${v.namedPlace}`],
        ['Payment', PAYMENT_TERM_LABELS[v.paymentTerms] ?? v.paymentTerms],
        ['Lead time', `${v.leadTimeDays} days`],
        ['Valid until', v.validUntil],
        [
          'Sample',
          v.sample.available
            ? `available${v.sample.priceMinor !== undefined ? ` – ${v.sample.quantity ?? 1} × ${formatMoney(v.sample.priceMinor, v.currency, 'en-US')}` : ''}`
            : 'not offered',
        ],
      ],
      notes: v.terms,
      warnings: v.warnings,
    });
    return { pdf, filename: `${q.number}-v${v.version}.pdf` };
  }

  async proformaPdf(p: AuthenticatedPrincipal, docId: string) {
    const snap = await this.db.collection('tradeDocuments').doc(docId).get();
    if (!snap.exists) throw NotFound('Document');
    const d = snap.data()!;
    const scope = {
      tenantId: d.tenantId as string,
      classId: d.classId as string,
      companyId: d.companyId as string,
      mode: 'TRAINING' as const,
    };
    if (d.buyerUid !== p.uid && !can(p, 'orders.read', scope)) throw NotFound('Document');
    const items = (
      d.items as { name: { en: string }; quantity: number; unit: string; unitPriceMinor: number }[]
    ).map((i) => ({
      description: i.name.en,
      quantity: i.quantity,
      unit: i.unit,
      unitPriceMinor: i.unitPriceMinor,
    }));
    const pdf = await renderTradePdf({
      title: 'PROFORMA INVOICE',
      number: d.number as string,
      issuedAt: d.issuedAt as string,
      seller: { name: d.companyName as string },
      buyer: { name: (d.buyerName as string | null) ?? 'Buyer' },
      reference: `${d.quotationNumber as string} v${d.quotationVersion as number}`,
      currency: d.currency as string,
      items,
      extras: [
        {
          label: d.kind === 'SAMPLE' ? 'Express freight' : 'Freight, insurance & other',
          amountMinor: d.extrasMinor as number,
        },
      ],
      totalMinor: d.totalMinor as number,
      terms: [
        ['Incoterms® 2020', `${d.incoterm as string} ${d.namedPlace as string}`],
        [
          'Payment',
          PAYMENT_TERM_LABELS[d.kind === 'SAMPLE' ? 'TT_ADVANCE' : (d.paymentTerms as string)] ??
            (d.paymentTerms as string),
        ],
        ['Lead time', `${d.leadTimeDays as number} days`],
      ],
      notes: 'Bank details are not shown: payment is made through the VGTrade simulated gateway.',
    });
    return { pdf, filename: `${d.number as string}.pdf` };
  }
}
