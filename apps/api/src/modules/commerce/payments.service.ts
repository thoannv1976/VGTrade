import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { convertViaBase } from '@vgtrade/shared-utils';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import {
  AppError,
  Conflict,
  Forbidden,
  Invalid,
  NotFound,
  Unauthenticated,
} from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { type SimulatorEvent, SimulatedPaymentProvider } from './payment-providers.js';

export interface SettledPayment {
  outcome: 'PAID' | 'FAILED';
  groupId: string;
  orderIds: string[];
}

export interface OrderDoc {
  number: string;
  groupId: string;
  buyerUid: string;
  companyId: string;
  tenantId: string;
  classId: string;
  mode: 'TRAINING' | 'LIVE';
  status: string;
  paymentStatus: string;
  shippingStatus: string;
  paymentCurrency: string;
  totalMinor: number;
  refundedMinor: number;
  settlement: {
    currency: string;
    subtotalMinor: number;
    shippingMinor: number;
    totalMinor: number;
    platformFeeMinor: number;
  };
  reservationIds: string[];
  items: { productId: string; sku: string; quantity: number; name: { en: string; vi?: string } }[];
  [key: string]: unknown;
}

const SIMULATED_METHODS = ['SIMULATED_CARD', 'SIMULATED_BANK_TRANSFER'];

export const timeline = (event: string, by: string, extra: Record<string, unknown> = {}) =>
  FieldValue.arrayUnion({ at: new Date().toISOString(), event, by, ...extra });

/**
 * Payments (spec 24). TRAINING mode only ever uses the simulator; live methods are refused
 * (T23). A payment is marked PAID only by a verified provider webhook – never because the buyer
 * came back to a "success" page. Webhooks are de-duplicated by event id (T11).
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');
  readonly simulator: SimulatedPaymentProvider;

  constructor(
    private readonly firebase: FirebaseService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {
    this.simulator = new SimulatedPaymentProvider(env.PAYMENT_SIMULATOR_SECRET);
  }

  private get db() {
    return this.firebase.firestore;
  }

  private readonly settledHooks: ((e: SettledPayment) => Promise<void>)[] = [];
  /** Run after a payment is settled (once per payment): vouchers, ad attribution. */
  onSettled(hook: (e: SettledPayment) => Promise<void>) {
    this.settledHooks.push(hook);
  }

  /** Refuse anything that would move real money in this environment. */
  assertMethodAllowed(method: string) {
    if (method.endsWith('_LIVE')) {
      if (this.env.APP_MODE !== 'LIVE' || !this.env.LIVE_MODE_ENABLED) {
        throw new AppError(
          'LIVE_MODE_DISABLED',
          'Live payment methods are disabled in the training environment',
          HttpStatus.FORBIDDEN,
        );
      }
      throw Invalid(`${method} is not configured`);
    }
    if (method === 'PAYPAL_SANDBOX')
      throw Invalid('PayPal sandbox is not configured in this environment yet');
    if (!SIMULATED_METHODS.includes(method)) throw Invalid(`Unsupported payment method ${method}`);
  }

  async create(input: {
    groupId: string;
    buyerUid: string;
    method: string;
    amountMinor: number;
    currency: string;
    orderIds: string[];
  }) {
    this.assertMethodAllowed(input.method);
    const intent = await this.simulator.createPayment();
    const ref = this.db.collection('payments').doc(newId('pay'));
    await ref.set({
      ...input,
      provider: this.simulator.id,
      providerPaymentId: intent.providerPaymentId,
      status: 'PENDING',
      refundedMinor: 0,
      mode: this.env.APP_MODE,
      simulated: true,
      createdAt: serverNow(),
    });
    return withId(ref.id, (await ref.get()).data()!);
  }

  async get(p: AuthenticatedPrincipal, id: string) {
    const snap = await this.db.collection('payments').doc(id).get();
    if (!snap.exists || snap.get('buyerUid') !== p.uid) throw NotFound('Payment');
    return withId(snap.id, snap.data()!);
  }

  /** Buyer acts on the simulated gateway page – the simulator then calls our webhook. */
  async simulate(p: AuthenticatedPrincipal, id: string, outcome: 'SUCCESS' | 'FAILURE') {
    if (this.env.APP_MODE !== 'TRAINING')
      throw Forbidden('The payment simulator only exists in training mode');
    const payment = await this.get(p, id);
    if (payment.status !== 'PENDING')
      throw Conflict(`Payment is already ${payment.status as string}`);
    const { raw, signature } = this.simulator.event(
      outcome === 'SUCCESS' ? 'payment.succeeded' : 'payment.failed',
      {
        providerPaymentId: payment.providerPaymentId as string,
        amountMinor: payment.amountMinor as number,
        currency: payment.currency as string,
      },
    );
    await this.handleWebhook(Buffer.from(raw), signature);
    return this.get(p, id);
  }

  /**
   * Run the training gateway for a payment without a buyer session – only for orders of simulated
   * AI buyers, on behalf of the lecturer (callers check simulation.manage). AI never pays by itself.
   */
  async simulateForAiBuyer(id: string, outcome: 'SUCCESS' | 'FAILURE') {
    if (this.env.APP_MODE !== 'TRAINING')
      throw Forbidden('The payment simulator only exists in training mode');
    const snap = await this.db.collection('payments').doc(id).get();
    if (!snap.exists || !String(snap.get('buyerUid')).startsWith('aib_')) throw NotFound('Payment');
    if (snap.get('status') !== 'PENDING')
      throw Conflict(`Payment is already ${snap.get('status') as string}`);
    const { raw, signature } = this.simulator.event(
      outcome === 'SUCCESS' ? 'payment.succeeded' : 'payment.failed',
      {
        providerPaymentId: snap.get('providerPaymentId') as string,
        amountMinor: snap.get('amountMinor') as number,
        currency: snap.get('currency') as string,
      },
    );
    await this.handleWebhook(Buffer.from(raw), signature);
    return withId(snap.id, (await snap.ref.get()).data()!);
  }

  /** POST /webhooks/simulated – verify signature, amount and currency; process each event once. */
  async handleWebhook(raw: Buffer | undefined, signature: string | undefined) {
    if (!raw || !this.simulator.verifyWebhook(raw, signature))
      throw Unauthenticated('Invalid webhook signature');
    let evt: SimulatorEvent;
    try {
      evt = JSON.parse(raw.toString('utf8')) as SimulatorEvent;
    } catch {
      throw Invalid('Malformed webhook body');
    }
    const found = await this.db
      .collection('payments')
      .where('providerPaymentId', '==', evt.data.providerPaymentId)
      .limit(1)
      .get();
    const paymentDoc = found.docs[0];
    if (!paymentDoc) throw NotFound('Payment');
    const paymentRef = paymentDoc.ref;
    const eventRef = this.db.collection('paymentEvents').doc(evt.id);

    const outcome = await this.db.runTransaction(async (tx) => {
      const [eventSnap, paySnap] = await Promise.all([tx.get(eventRef), tx.get(paymentRef)]);
      if (eventSnap.exists) return { duplicate: true as const };
      const pay = paySnap.data()!;
      if (pay.amountMinor !== evt.data.amountMinor || pay.currency !== evt.data.currency) {
        tx.set(eventRef, {
          paymentId: paymentRef.id,
          type: evt.type,
          status: 'REJECTED_AMOUNT_MISMATCH',
          receivedAt: serverNow(),
        });
        return { mismatch: true as const };
      }
      if (pay.status !== 'PENDING') {
        tx.set(eventRef, {
          paymentId: paymentRef.id,
          type: evt.type,
          status: 'IGNORED_NOT_PENDING',
          receivedAt: serverNow(),
        });
        return { ignored: true as const };
      }
      const orderRefs = (pay.orderIds as string[]).map((o) => this.db.collection('orders').doc(o));
      const orders = await Promise.all(orderRefs.map((r) => tx.get(r)));
      tx.set(eventRef, {
        paymentId: paymentRef.id,
        type: evt.type,
        status: 'PROCESSED',
        receivedAt: serverNow(),
      });
      if (evt.type === 'payment.succeeded') {
        tx.update(paymentRef, { status: 'PAID', paidAt: serverNow() });
        for (const [i, snap] of orders.entries()) {
          const o = snap.data() as OrderDoc;
          tx.update(orderRefs[i]!, {
            paymentStatus: 'PAID',
            status: 'CONFIRMED',
            paidAt: serverNow(),
            timeline: timeline('PAID', 'payment-provider'),
          });
          const base = {
            companyId: o.companyId,
            tenantId: o.tenantId,
            classId: o.classId,
            orderId: snap.id,
            currency: o.settlement.currency,
            simulated: true,
            at: serverNow(),
          };
          tx.set(this.db.collection('ledgerEntries').doc(), {
            ...base,
            type: 'SALE',
            amountMinor: o.settlement.totalMinor,
          });
          tx.set(this.db.collection('ledgerEntries').doc(), {
            ...base,
            type: 'PLATFORM_FEE',
            amountMinor: -o.settlement.platformFeeMinor,
          });
        }
        return {
          paid: true as const,
          reservations: [] as string[],
          groupId: pay.groupId as string,
          orderIds: pay.orderIds as string[],
        };
      }
      tx.update(paymentRef, { status: 'FAILED', failedAt: serverNow() });
      for (const [i] of orders.entries()) {
        tx.update(orderRefs[i]!, {
          paymentStatus: 'FAILED',
          status: 'CANCELLED',
          cancelledAt: serverNow(),
          timeline: timeline('PAYMENT_FAILED', 'payment-provider'),
        });
      }
      return {
        failed: true as const,
        groupId: pay.groupId as string,
        orderIds: pay.orderIds as string[],
        reservations: orders.flatMap((s) => (s.get('reservationIds') as string[]) ?? []),
      };
    });

    if ('mismatch' in outcome)
      throw new AppError(
        'VALIDATION_FAILED',
        'Webhook amount or currency does not match the payment',
        HttpStatus.BAD_REQUEST,
      );
    if ('failed' in outcome)
      for (const r of outcome.reservations ?? [])
        await this.inventory.releaseHold(r, 'payment-provider');
    if ('paid' in outcome || 'failed' in outcome) {
      const e: SettledPayment = {
        outcome: 'paid' in outcome ? 'PAID' : 'FAILED',
        groupId: outcome.groupId!,
        orderIds: outcome.orderIds!,
      };
      for (const hook of this.settledHooks)
        await hook(e).catch((err: unknown) =>
          this.logger.error(`payment hook failed for ${e.groupId}`, err as Error),
        );
    }
    if (!('duplicate' in outcome)) {
      await this.audit.log({
        actorUid: 'payment-provider',
        action: `payment.${evt.type.split('.')[1]}`,
        targetType: 'payment',
        targetId: paymentRef.id,
        details: { eventId: evt.id },
      });
    } else {
      this.logger.warn(`Duplicate webhook ${evt.id} ignored`);
    }
    return { received: true, duplicate: 'duplicate' in outcome };
  }

  /**
   * Refund part or all of an order (T14). Needs payments.refund on the seller company – in LIVE
   * mode that permission is never derived from a job title. Amount is bounded by what was paid.
   */
  async refund(
    p: AuthenticatedPrincipal,
    orderId: string,
    input: { amountMinor: number; reason: string },
    idempotencyKey: string | undefined,
    opts: { system?: boolean } = {},
  ) {
    const orderRef = this.db.collection('orders').doc(orderId);
    const pre = await orderRef.get();
    if (!pre.exists) throw NotFound('Order');
    const o0 = pre.data() as OrderDoc;
    const scope = {
      tenantId: o0.tenantId,
      classId: o0.classId,
      companyId: o0.companyId,
      mode: o0.mode,
    };
    if (!opts.system && !can(p, 'payments.refund', scope))
      throw Forbidden('Missing permission payments.refund');
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey))
      throw Invalid('Header Idempotency-Key is required');
    const idemRef = this.db
      .collection('idempotencyKeys')
      .doc(`refund:${orderId}:${idempotencyKey}`);
    const refundRef = this.db.collection('refunds').doc(newId('rf'));
    const paymentSnap = await this.db
      .collection('payments')
      .where('groupId', '==', o0.groupId)
      .limit(1)
      .get();
    const paymentRef = paymentSnap.docs[0]?.ref;
    if (!paymentRef) throw NotFound('Payment');
    const providerRefund = await this.simulator.refund();

    const result = await this.db.runTransaction(async (tx) => {
      const [idem, oSnap] = await Promise.all([tx.get(idemRef), tx.get(orderRef)]);
      if (idem.exists) return { replayed: true, refundId: idem.get('refundId') as string };
      const o = oSnap.data() as OrderDoc;
      if (o.paymentStatus !== 'PAID')
        throw Conflict(`Order payment is ${o.paymentStatus}; nothing to refund`);
      const refundable = o.totalMinor - (o.refundedMinor ?? 0);
      if (input.amountMinor > refundable)
        throw Invalid(`At most ${refundable} (${o.paymentCurrency} minor units) can be refunded`);
      const refunded = (o.refundedMinor ?? 0) + input.amountMinor;
      const full = refunded === o.totalMinor;
      const fx = o.fx as { rates: Record<string, number> };
      const settlementAmount =
        convertViaBase(input.amountMinor, o.paymentCurrency, o.settlement.currency, fx.rates) ?? 0;
      tx.set(refundRef, {
        orderId,
        companyId: o.companyId,
        buyerUid: o.buyerUid,
        amountMinor: input.amountMinor,
        currency: o.paymentCurrency,
        reason: input.reason,
        providerRefundId: providerRefund.providerRefundId,
        status: 'SUCCEEDED',
        createdBy: p.uid,
        createdAt: serverNow(),
        simulated: true,
      });
      tx.update(orderRef, {
        refundedMinor: refunded,
        ...(full ? { paymentStatus: 'REFUNDED' } : {}),
        ...(full && o.status === 'RETURN_REQUESTED' ? { status: 'RETURNED' } : {}),
        timeline: timeline(full ? 'REFUNDED' : 'PARTIALLY_REFUNDED', p.uid, {
          amountMinor: input.amountMinor,
        }),
      });
      tx.update(paymentRef, { refundedMinor: FieldValue.increment(input.amountMinor) });
      tx.set(this.db.collection('ledgerEntries').doc(), {
        companyId: o.companyId,
        tenantId: o.tenantId,
        classId: o.classId,
        orderId,
        type: 'REFUND',
        amountMinor: -settlementAmount,
        currency: o.settlement.currency,
        simulated: true,
        at: serverNow(),
      });
      tx.set(idemRef, { refundId: refundRef.id, createdAt: serverNow() });
      return { replayed: false, refundId: refundRef.id };
    });
    if (!result.replayed) {
      await this.audit.log({
        actorUid: p.uid,
        action: 'order.refunded',
        targetType: 'order',
        targetId: orderId,
        scope,
        details: { amountMinor: input.amountMinor, reason: input.reason },
      });
    }
    return {
      replayed: result.replayed,
      refund: withId(
        result.refundId,
        (await this.db.collection('refunds').doc(result.refundId).get()).data(),
      ),
    };
  }
}
