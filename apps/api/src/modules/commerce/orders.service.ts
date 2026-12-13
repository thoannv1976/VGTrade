import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { can, type Permission } from '@vgtrade/permissions';
import { convertViaBase } from '@vgtrade/shared-utils';
import type { CheckoutInput } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { nextNumber } from '../../common/counters.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { FxService } from '../marketplace/fx.service.js';
import { CartService, type PricedLine } from './cart.service.js';
import { type OrderDoc, PaymentsService, timeline } from './payments.service.js';
import { SimulationService } from '../edu/simulation.service.js';
import { VouchersService } from '../marketing/vouchers.service.js';
import { shippingQuote } from './shipping.js';

const SHIPMENT_FLOW = ['IN_TRANSIT', 'CUSTOMS_CLEARANCE', 'DELIVERED'] as const;
const STAGE_LOCATION: Record<string, string> = {
  IN_TRANSIT: 'Departed Ho Chi Minh City (SGN) export hub',
  CUSTOMS_CLEARANCE: 'Import customs clearance at destination',
  DELIVERED: 'Delivered to consignee',
};

/**
 * B2C order lifecycle (spec 21, 23). Order, payment and shipping statuses are independent.
 * Each checkout is split into one order per seller, prices are recomputed on the server and the
 * exchange rate used is stored with every order.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly cart: CartService,
    private readonly payments: PaymentsService,
    private readonly inventory: InventoryService,
    private readonly fx: FxService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly simulation: SimulationService,
    private readonly vouchers: VouchersService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  scope(o: OrderDoc) {
    return { tenantId: o.tenantId, classId: o.classId, companyId: o.companyId, mode: o.mode };
  }

  private async load(id: string) {
    const snap = await this.db.collection('orders').doc(id).get();
    if (!snap.exists) throw NotFound('Order');
    return withId(snap.id, snap.data() as OrderDoc);
  }

  // ------------------------------------------------------------------ checkout
  async quote(
    p: AuthenticatedPrincipal,
    country: string,
    method: 'EXPRESS' | 'STANDARD',
    currency: string,
    voucherCodes: string[] = [],
  ) {
    const lines = await this.cart.price(p, await this.cart.rawItems(p.uid), country);
    const { vouchers: _v, ...plan } = await this.build(
      p.uid,
      lines,
      country,
      method,
      currency,
      voucherCodes,
    );
    return plan;
  }

  private async build(
    uid: string,
    lines: PricedLine[],
    country: string,
    method: 'EXPRESS' | 'STANDARD',
    currency: string,
    voucherCodes: string[],
  ) {
    const fx = await this.fx.current();
    const conv = (m: number, from: string, to: string) => {
      const v = convertViaBase(m, from, to, fx.rates);
      if (v === null) throw Invalid(`No exchange rate for ${from}→${to}`);
      return v;
    };
    const groups = new Map<string, PricedLine[]>();
    for (const l of lines) groups.set(l.companyId, [...(groups.get(l.companyId) ?? []), l]);
    // class scenarios (e.g. "freight costs increase") apply only to sellers of that class (T16)
    const effects = await this.simulation.effectsFor([...groups.keys()]);
    const { applied, issues: voucherIssues } = await this.vouchers.apply(
      uid,
      voucherCodes,
      groups,
      conv,
      currency,
    );
    const sellers = [...groups.entries()].map(([companyId, ls]) => {
      const base = shippingQuote(
        method,
        country,
        ls.reduce((s, l) => s + l.weightGrams, 0),
      );
      const surchargePct = effects.get(companyId)?.logisticsCostPct ?? 0;
      const ship = {
        ...base,
        usdMinor: Math.max(0, Math.round((base.usdMinor * (100 + surchargePct)) / 100)),
        scenarioSurchargePct: surchargePct,
      };
      const subtotal = ls.reduce(
        (s, l) => s + conv(l.lineTotalMinor, l.quoteCurrency, currency),
        0,
      );
      const shipping = conv(ship.usdMinor, 'USD', currency);
      const settlementSubtotal = ls.reduce(
        (s, l) => s + conv(l.lineTotalMinor, l.quoteCurrency, 'USD'),
        0,
      );
      const voucher = applied.get(companyId) ?? null;
      const discount = voucher?.discountMinor ?? 0;
      const netSettlement = settlementSubtotal - (voucher?.discountUsdMinor ?? 0);
      return {
        companyId,
        lines: ls,
        shipping: ship,
        subtotalMinor: subtotal,
        voucher: voucher ? { code: voucher.code, discountMinor: discount } : null,
        discountMinor: discount,
        shippingMinor: shipping,
        dutiesMinor: 0,
        totalMinor: subtotal - discount + shipping,
        // settlement.subtotalMinor is what the seller really earns on goods (after the voucher)
        settlement: {
          currency: 'USD',
          grossSubtotalMinor: settlementSubtotal,
          discountMinor: voucher?.discountUsdMinor ?? 0,
          subtotalMinor: netSettlement,
          shippingMinor: ship.usdMinor,
          totalMinor: netSettlement + ship.usdMinor,
          platformFeeMinor: Math.round((netSettlement * this.env.PLATFORM_FEE_BPS) / 10_000),
        },
      };
    });
    return {
      currency,
      sellers,
      vouchers: applied,
      voucherIssues,
      totalMinor: sellers.reduce((s, x) => s + x.totalMinor, 0),
      issues: lines
        .filter((l) => l.issues.length)
        .map((l) => ({ productId: l.productId, sku: l.sku, issues: l.issues })),
      fx: { rates: fx.rates, updatedAt: fx.updatedAt, source: fx.source, simulated: fx.simulated },
      dutiesNote:
        'Import duties and taxes are not simulated in the MVP (DAP terms: paid by the buyer on delivery).',
    };
  }

  async checkout(
    p: AuthenticatedPrincipal,
    input: CheckoutInput,
    idempotencyKey: string | undefined,
  ) {
    this.payments.assertMethodAllowed(input.paymentMethod); // T23 before anything else
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey))
      throw Invalid('Header Idempotency-Key is required');
    const keyRef = this.db.collection('idempotencyKeys').doc(`checkout:${p.uid}:${idempotencyKey}`);
    const prior = await keyRef.get();
    if (prior.exists)
      return { replayed: true, ...(await this.group(p, prior.get('groupId') as string)) };

    const items = await this.cart.rawItems(p.uid);
    if (!items.length) throw Invalid('Your cart is empty');
    const lines = await this.cart.price(p, items, input.address.country);
    const plan = await this.build(
      p.uid,
      lines,
      input.address.country,
      input.shippingMethod,
      input.paymentCurrency,
      input.voucherCodes,
    );
    if (plan.issues.length)
      throw Invalid('Some cart lines cannot be ordered', { issues: plan.issues });
    // never charge a different total than the buyer expects because a code silently stopped working
    if (plan.voucherIssues.length)
      throw Invalid('A voucher cannot be applied', { voucherIssues: plan.voucherIssues });

    const groupId = newId('chk');
    // hold stock line by line; undo everything if one line fails (no overselling – T09)
    const holds: { companyId: string; reservationId: string }[] = [];
    try {
      for (const s of plan.sellers) {
        for (const l of s.lines) {
          holds.push({
            companyId: s.companyId,
            reservationId: await this.inventory.holdForOrder(
              s.companyId,
              { sku: l.sku, quantity: l.quantity, reference: `checkout:${groupId}` },
              p.uid,
            ),
          });
        }
      }
      await this.vouchers.redeem(p.uid, groupId, plan.vouchers);
    } catch (err) {
      for (const h of holds) await this.inventory.releaseHold(h.reservationId, p.uid);
      throw err;
    }

    const companies = await this.db.getAll(
      ...plan.sellers.map((s) => this.db.collection('companies').doc(s.companyId)),
    );
    const buyer = await this.db.collection('users').doc(p.uid).get();
    const orderIds: string[] = [];
    const batch = this.db.batch();
    for (const [i, s] of plan.sellers.entries()) {
      const c = companies[i]!;
      const id = newId('ord');
      orderIds.push(id);
      batch.set(this.db.collection('orders').doc(id), {
        number: await nextNumber(this.db, 'orders', 'VG'),
        groupId,
        type: 'B2C',
        buyerUid: p.uid,
        buyerName: (buyer.get('fullName') as string | undefined) ?? p.email ?? null,
        companyId: s.companyId,
        companyName: c.get('name'),
        tenantId: c.get('tenantId'),
        classId: c.get('classId'),
        mode: c.get('mode') ?? 'TRAINING',
        simulated: true,
        items: s.lines.map((l) => ({
          productId: l.productId,
          sku: l.sku,
          name: l.name,
          variant: l.variant,
          image: l.image,
          unit: l.unit,
          quantity: l.quantity,
          quoteCurrency: l.quoteCurrency,
          unitPriceMinor: l.unitPriceMinor,
          lineTotalMinor: l.lineTotalMinor,
        })),
        paymentCurrency: input.paymentCurrency,
        subtotalMinor: s.subtotalMinor,
        voucher: s.voucher,
        discountMinor: s.discountMinor,
        shippingMinor: s.shippingMinor,
        dutiesMinor: s.dutiesMinor,
        totalMinor: s.totalMinor,
        refundedMinor: 0,
        settlement: s.settlement,
        fx: {
          rates: plan.fx.rates,
          updatedAt: plan.fx.updatedAt,
          source: plan.fx.source,
          simulated: plan.fx.simulated,
          capturedAt: new Date().toISOString(),
        },
        shippingAddress: input.address,
        shippingMethod: input.shippingMethod,
        carrier: s.shipping.carrier,
        estimatedTransitDays: s.shipping.transitDays,
        note: input.note ?? null,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        shippingStatus: 'NOT_READY',
        reservationIds: holds
          .filter((h) => h.companyId === s.companyId)
          .map((h) => h.reservationId),
        timeline: [{ at: new Date().toISOString(), event: 'PLACED', by: p.uid }],
        createdAt: serverNow(),
      });
    }
    const payment = await this.payments.create({
      groupId,
      buyerUid: p.uid,
      method: input.paymentMethod,
      amountMinor: plan.totalMinor,
      currency: input.paymentCurrency,
      orderIds,
    });
    batch.set(this.db.collection('orderGroups').doc(groupId), {
      buyerUid: p.uid,
      orderIds,
      paymentId: payment.id,
      currency: input.paymentCurrency,
      totalMinor: plan.totalMinor,
      status: 'AWAITING_PAYMENT',
      createdAt: serverNow(),
    });
    batch.set(keyRef, { groupId, createdAt: serverNow() });
    await batch.commit();
    await this.cart.clear(p.uid);
    await this.audit.log({
      actorUid: p.uid,
      action: 'checkout.created',
      targetType: 'checkout',
      targetId: groupId,
      details: { orders: orderIds.length, total: plan.totalMinor, currency: input.paymentCurrency },
    });
    return { replayed: false, ...(await this.group(p, groupId)) };
  }

  async group(p: AuthenticatedPrincipal, groupId: string) {
    const g = await this.db.collection('orderGroups').doc(groupId).get();
    if (!g.exists || g.get('buyerUid') !== p.uid) throw NotFound('Checkout');
    const orders = await this.db.getAll(
      ...(g.get('orderIds') as string[]).map((id) => this.db.collection('orders').doc(id)),
    );
    const payment = await this.db
      .collection('payments')
      .doc(g.get('paymentId') as string)
      .get();
    return {
      groupId,
      totalMinor: g.get('totalMinor') as number,
      currency: g.get('currency') as string,
      payment: withId(payment.id, payment.data()),
      orders: orders.map((o) => withId(o.id, o.data())),
    };
  }

  /** Buyer abandons an unpaid checkout: every order of it is cancelled and stock released. */
  async cancelCheckout(p: AuthenticatedPrincipal, groupId: string) {
    await this.group(p, groupId); // buyer only
    if (!(await this.cancelUnpaid(groupId, p.uid, 'CANCELLED_BY_BUYER')))
      throw Conflict('Only unpaid checkouts can be cancelled this way');
    return this.group(p, groupId);
  }

  /** Maintenance job: a retail checkout nobody paid. B2B orders wait for their bank transfer. */
  async expireCheckout(groupId: string): Promise<boolean> {
    const g = await this.db.collection('orderGroups').doc(groupId).get();
    const ids = (g.get('orderIds') as string[] | undefined) ?? [];
    if (!ids.length) return false;
    const first = await this.db.collection('orders').doc(ids[0]!).get();
    if (first.get('type') !== 'B2C') return false;
    return this.cancelUnpaid(groupId, 'system', 'PAYMENT_EXPIRED');
  }

  /** Atomic with the payment webhook: either the payment goes through or the cancellation does. */
  private async cancelUnpaid(groupId: string, actorUid: string, event: string) {
    const groupRef = this.db.collection('orderGroups').doc(groupId);
    const reservations = await this.db.runTransaction(async (tx) => {
      const g = await tx.get(groupRef);
      const payRef = this.db.collection('payments').doc(g.get('paymentId') as string);
      const refs = (g.get('orderIds') as string[]).map((id) =>
        this.db.collection('orders').doc(id),
      );
      const [pay, ...orders] = await Promise.all([tx.get(payRef), ...refs.map((r) => tx.get(r))]);
      if (pay!.get('status') !== 'PENDING') return null;
      tx.update(payRef, { status: 'CANCELLED', cancelledAt: serverNow() });
      for (const o of orders)
        tx.update(o.ref, {
          status: 'CANCELLED',
          cancelledAt: serverNow(),
          timeline: timeline(event, actorUid),
        });
      tx.update(groupRef, { status: 'CANCELLED' });
      return orders.flatMap((o) => (o.get('reservationIds') as string[] | undefined) ?? []);
    });
    if (!reservations) return false;
    for (const r of reservations) await this.inventory.releaseHold(r, actorUid);
    await this.vouchers.release(groupId);
    return true;
  }

  // ------------------------------------------------------------------ read
  private canSee(p: AuthenticatedPrincipal, o: OrderDoc) {
    return o.buyerUid === p.uid || can(p, 'orders.read', this.scope(o));
  }

  async get(p: AuthenticatedPrincipal, id: string) {
    const o = await this.load(id);
    if (!this.canSee(p, o)) throw NotFound('Order');
    const shipment = o.shipmentId
      ? (
          await this.db
            .collection('shipments')
            .doc(o.shipmentId as string)
            .get()
        ).data()
      : null;
    const permissions = (
      ['orders.manage', 'logistics.manage', 'payments.refund', 'simulation.manage'] as Permission[]
    ).filter((x) => can(p, x, this.scope(o)));
    return {
      order: o,
      shipment: shipment ? withId(o.shipmentId as string, shipment) : null,
      isBuyer: o.buyerUid === p.uid,
      permissions,
    };
  }

  async mine(p: AuthenticatedPrincipal) {
    const snap = await this.db
      .collection('orders')
      .where('buyerUid', '==', p.uid)
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  async forCompany(p: AuthenticatedPrincipal, companyId: string, status?: string) {
    const company = await this.db.collection('companies').doc(companyId).get();
    if (!company.exists) throw NotFound('Company');
    this.authz.assert(p, 'orders.read', {
      tenantId: company.get('tenantId'),
      classId: company.get('classId'),
      companyId,
      mode: company.get('mode'),
    });
    let q = this.db.collection('orders').where('companyId', '==', companyId);
    if (status) q = q.where('status', '==', status);
    const snap = await q.orderBy('createdAt', 'desc').limit(200).get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  // ------------------------------------------------------------------ seller lifecycle
  private async act(p: AuthenticatedPrincipal, id: string, permission: Permission) {
    const o = await this.load(id);
    if (!this.canSee(p, o)) throw NotFound('Order');
    this.authz.assert(p, permission, this.scope(o));
    return o;
  }

  async process(p: AuthenticatedPrincipal, id: string) {
    const o = await this.act(p, id, 'orders.manage');
    if (o.status !== 'CONFIRMED' || o.paymentStatus !== 'PAID')
      throw Conflict('Only paid, confirmed orders can be processed');
    await this.db
      .collection('orders')
      .doc(id)
      .update({
        status: 'PROCESSING',
        shippingStatus: 'PREPARING',
        timeline: timeline('PROCESSING', p.uid),
      });
    await this.audit.log({
      actorUid: p.uid,
      action: 'order.processing',
      targetType: 'order',
      targetId: id,
      scope: this.scope(o),
    });
    return this.get(p, id);
  }

  /** Hand over to the (simulated) carrier: issue the held stock (FEFO) and create a shipment. */
  async ship(p: AuthenticatedPrincipal, id: string, carrier: string) {
    const o = await this.act(p, id, 'logistics.manage');
    if (o.status !== 'PROCESSING' || o.shippingStatus !== 'PREPARING')
      throw Conflict('Process the order before shipping it');
    for (const r of o.reservationIds) await this.inventory.consumeHold(r, p.uid, o.number);
    const trackingNumber = `${carrier}-SIM-${randomBytes(5).toString('hex').toUpperCase()}`;
    const shipmentRef = this.db.collection('shipments').doc(newId('shp'));
    const eta = new Date(Date.now() + ((o.estimatedTransitDays as number) ?? 10) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await shipmentRef.set({
      orderId: id,
      companyId: o.companyId,
      tenantId: o.tenantId,
      classId: o.classId,
      buyerUid: o.buyerUid,
      carrier,
      trackingNumber,
      destination: (o.shippingAddress as { country: string }).country,
      status: 'IN_TRANSIT',
      estimatedDelivery: eta,
      simulated: true,
      events: [
        {
          at: new Date().toISOString(),
          status: 'PICKED_UP',
          location: 'Seller warehouse, Vietnam',
        },
        { at: new Date().toISOString(), status: 'IN_TRANSIT', location: STAGE_LOCATION.IN_TRANSIT },
      ],
      createdAt: serverNow(),
    });
    await this.db
      .collection('orders')
      .doc(id)
      .update({
        shippingStatus: 'IN_TRANSIT',
        shipmentId: shipmentRef.id,
        carrier,
        trackingNumber,
        shippedAt: serverNow(),
        timeline: timeline('SHIPPED', p.uid, { trackingNumber }),
      });
    await this.audit.log({
      actorUid: p.uid,
      action: 'order.shipped',
      targetType: 'order',
      targetId: id,
      scope: this.scope(o),
      details: { carrier, trackingNumber },
    });
    return this.get(p, id);
  }

  /** Simulated carrier progress (until real tracking APIs are integrated). */
  async advanceShipment(p: AuthenticatedPrincipal, orderId: string) {
    const o = await this.load(orderId);
    if (!this.canSee(p, o)) throw NotFound('Order');
    const scope = this.scope(o);
    if (!can(p, 'logistics.manage', scope) && !can(p, 'simulation.manage', scope))
      throw Forbidden();
    if (!o.shipmentId) throw Conflict('Order has not been shipped');
    const ref = this.db.collection('shipments').doc(o.shipmentId as string);
    const current = (await ref.get()).get('status') as (typeof SHIPMENT_FLOW)[number];
    const next = SHIPMENT_FLOW[SHIPMENT_FLOW.indexOf(current) + 1];
    if (!next) throw Conflict('Shipment already delivered');
    await ref.update({
      status: next,
      events: FieldValue.arrayUnion({
        at: new Date().toISOString(),
        status: next,
        location: STAGE_LOCATION[next],
      }),
    });
    await this.db
      .collection('orders')
      .doc(orderId)
      .update({
        shippingStatus: next,
        ...(next === 'DELIVERED' ? { status: 'COMPLETED', deliveredAt: serverNow() } : {}),
        timeline: timeline(next, p.uid),
      });
    return this.get(p, orderId);
  }

  async tracking(p: AuthenticatedPrincipal, orderId: string) {
    const { shipment } = await this.get(p, orderId);
    if (!shipment) throw NotFound('Shipment');
    return shipment;
  }

  /** Cancel a paid order before shipping (buyer: before processing; seller: before shipping). Auto-refund. */
  async cancel(p: AuthenticatedPrincipal, id: string, reason?: string) {
    const o = await this.load(id);
    if (!this.canSee(p, o)) throw NotFound('Order');
    const isBuyer = o.buyerUid === p.uid;
    const sellerOk = can(p, 'orders.manage', this.scope(o));
    if (o.paymentStatus === 'UNPAID')
      throw Conflict('Unpaid orders are cancelled from the checkout (cancel checkout)');
    if (o.status === 'CANCELLED') throw Conflict('Order already cancelled');
    const buyerAllowed = isBuyer && o.status === 'CONFIRMED';
    const sellerAllowed =
      sellerOk &&
      ['CONFIRMED', 'PROCESSING'].includes(o.status) &&
      ['NOT_READY', 'PREPARING'].includes(o.shippingStatus);
    if (!buyerAllowed && !sellerAllowed)
      throw Conflict(isBuyer || sellerOk ? 'This order can no longer be cancelled' : 'Forbidden');
    for (const r of o.reservationIds) await this.inventory.releaseHold(r, p.uid);
    await this.db
      .collection('orders')
      .doc(id)
      .update({
        status: 'CANCELLED',
        cancelledAt: serverNow(),
        cancelledBy: buyerAllowed ? 'BUYER' : 'SELLER',
        cancelReason: reason ?? null,
        timeline: timeline('CANCELLED', p.uid, { reason: reason ?? null }),
      });
    if (o.paymentStatus === 'PAID') {
      await this.payments.refund(
        p,
        id,
        {
          amountMinor: o.totalMinor - (o.refundedMinor ?? 0),
          reason: `Cancellation: ${reason ?? 'no reason'}`,
        },
        `cancel-${id}`,
        { system: true },
      );
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'order.cancelled',
      targetType: 'order',
      targetId: id,
      scope: this.scope(o),
      details: { reason: reason ?? null },
    });
    return this.get(p, id);
  }

  async requestReturn(p: AuthenticatedPrincipal, id: string, reason: string) {
    const o = await this.load(id);
    if (o.buyerUid !== p.uid) throw NotFound('Order');
    if (o.status !== 'COMPLETED') throw Conflict('Returns can be requested after delivery');
    await this.db
      .collection('orders')
      .doc(id)
      .update({
        status: 'RETURN_REQUESTED',
        returnReason: reason,
        timeline: timeline('RETURN_REQUESTED', p.uid, { reason }),
      });
    return this.get(p, id);
  }

  // ------------------------------------------------------------------ reviews
  async review(
    p: AuthenticatedPrincipal,
    orderId: string,
    input: { productId: string; rating: number; comment?: string },
  ) {
    const o = await this.load(orderId);
    if (o.buyerUid !== p.uid) throw NotFound('Order');
    if (o.shippingStatus !== 'DELIVERED')
      throw Conflict('You can review a product after it has been delivered');
    if (!o.items.some((i) => i.productId === input.productId))
      throw Invalid('This product is not part of the order');
    const ref = this.db.collection('reviews').doc(`${orderId}-${input.productId}`);
    const productRef = this.db.collection('products').doc(input.productId);
    const buyer = await this.db.collection('users').doc(p.uid).get();
    await this.db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists) throw Conflict('You already reviewed this product for this order');
      tx.set(ref, {
        productId: input.productId,
        orderId,
        companyId: o.companyId,
        buyerUid: p.uid,
        buyerName: ((buyer.get('fullName') as string | undefined) ?? 'Buyer').replace(
          /^(.).*?(\S)$/,
          '$1***$2',
        ),
        rating: input.rating,
        comment: input.comment ?? null,
        verifiedPurchase: true,
        simulated: true,
        createdAt: serverNow(),
      });
      tx.update(productRef, {
        ratingCount: FieldValue.increment(1),
        ratingSum: FieldValue.increment(input.rating),
      });
    });
    return withId(ref.id, (await ref.get()).data());
  }

  async productReviews(productId: string) {
    const snap = await this.db
      .collection('reviews')
      .where('productId', '==', productId)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => {
      const { buyerUid: _uid, ...rest } = d.data();
      return withId(d.id, rest);
    });
  }
}
