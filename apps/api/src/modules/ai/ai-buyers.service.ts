import { Injectable, type OnModuleInit } from '@nestjs/common';
import { convertViaBase, formatMoney } from '@vgtrade/shared-utils';
import { AI_BUYER_TEMPLATES, type AiNegotiationStyle } from '@vgtrade/types';
import type { AiBuyerInput } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { ChatService } from '../b2b/chat.service.js';
import { QuotationsService } from '../b2b/quotations.service.js';
import { RfqsService } from '../b2b/rfqs.service.js';
import { PaymentsService } from '../commerce/payments.service.js';
import { EduAccess } from '../edu/edu-access.js';
import { FxService } from '../marketplace/fx.service.js';
import type { AiRequest } from './ai-provider.js';
import { SimulatedAiProvider } from './ai-provider.js';
import { AiService, type AiSubject } from './ai.service.js';

interface AiBuyerDoc extends AiBuyerInput {
  classId: string;
  tenantId: string;
  uid: string;
  createdBy: string;
  simulated: true;
}

const RFQ_UNITS = [
  'piece',
  'box',
  'pack',
  'bag',
  'bottle',
  'kg',
  'tonne',
  'set',
  'carton',
  'pallet',
  'metre',
  'litre',
];
const INCOTERM_BY_COUNTRY: Record<string, string> = { JP: 'CIF', US: 'FOB', DE: 'DAP', SG: 'CIF' };
/** Price tolerance above target and number of counter-offers before deciding, per style. */
const STYLE: Record<
  AiNegotiationStyle,
  { tolerancePct: number; rounds: number; concessionPct: number }
> = {
  FIRM: { tolerancePct: 2, rounds: 3, concessionPct: 3 },
  BALANCED: { tolerancePct: 6, rounds: 2, concessionPct: 5 },
  FLEXIBLE: { tolerancePct: 12, rounds: 1, concessionPct: 8 },
};

/** The buyer's decision on a quotation – pure function, so tests and lecturers can predict it. */
export function decide(input: {
  style: AiNegotiationStyle;
  difficulty: number;
  offeredUnit: number;
  targetUnit: number;
  countersSoFar: number;
}) {
  const s = STYLE[input.style];
  const tolerance = Math.max(0, s.tolerancePct - (input.difficulty - 1) * 1);
  if (input.offeredUnit <= Math.round((input.targetUnit * (100 + tolerance)) / 100))
    return { decision: 'ACCEPT' as const };
  if (input.countersSoFar < s.rounds) {
    const ask = Math.max(
      input.targetUnit,
      Math.round((input.offeredUnit * (100 - s.concessionPct)) / 100),
    );
    return { decision: 'COUNTER' as const, targetUnit: Math.min(ask, input.offeredUnit - 1) };
  }
  return { decision: 'DECLINE' as const };
}

/**
 * Simulated international buyers (EDU15, spec 39). Lecturers run them; they send RFQs, chat and
 * negotiate. They are labelled simulated, never appear on the public RFQ board, never pay and
 * cannot sign anything – accepting only creates an unpaid order the lecturer may settle (T15).
 */
@Injectable()
export class AiBuyersService implements OnModuleInit {
  constructor(
    private readonly edu: EduAccess,
    private readonly ai: AiService,
    private readonly rfqs: RfqsService,
    private readonly quotations: QuotationsService,
    private readonly chat: ChatService,
    private readonly payments: PaymentsService,
    private readonly fx: FxService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.quotations.onSent((id) => this.onQuotation(id));
    this.chat.onSellerMessage((id, text) => this.onSellerMessage(id, text));
  }

  private get db() {
    return this.edu.db;
  }

  /** A principal for the simulated buyer: no memberships, so it can only act as a buyer. */
  private principal(b: AiBuyerDoc): AuthenticatedPrincipal {
    return {
      uid: b.uid,
      status: 'ACTIVE',
      memberships: [],
      emailVerified: true,
      hasProfile: true,
      name: b.name,
    };
  }

  private subject(b: AiBuyerDoc): AiSubject {
    return { kind: 'CLASS', id: `class-${b.classId}`, classId: b.classId, tenantId: b.tenantId };
  }

  /** Generate the buyer's words; if the class AI quota is used up, fall back to fixed templates. */
  private async say(b: AiBuyerDoc, actorUid: string, req: AiRequest) {
    try {
      return (await this.ai.run(this.subject(b), actorUid, req)).text;
    } catch {
      return (await new SimulatedAiProvider().generate(req)).text;
    }
  }

  private async byUid(uid: string) {
    if (!uid.startsWith('aib_')) return null;
    const snap = await this.db.collection('aiBuyers').doc(uid.slice(4)).get();
    return snap.exists ? withId(snap.id, snap.data() as AiBuyerDoc) : null;
  }

  async load(id: string) {
    const snap = await this.db.collection('aiBuyers').doc(id).get();
    if (!snap.exists) throw NotFound('AI buyer');
    return withId(snap.id, snap.data() as AiBuyerDoc);
  }

  templates() {
    return AI_BUYER_TEMPLATES;
  }

  async list(p: AuthenticatedPrincipal, classId: string) {
    await this.edu.assert(p, 'simulation.manage', classId);
    const snap = await this.db.collection('aiBuyers').where('classId', '==', classId).get();
    return snap.docs.map((d) => withId(d.id, d.data() as AiBuyerDoc));
  }

  async create(p: AuthenticatedPrincipal, classId: string, input: AiBuyerInput) {
    const { cls, scope } = await this.edu.assert(p, 'simulation.manage', classId);
    this.edu.writable(cls);
    const id = newId('ab');
    const doc: AiBuyerDoc = {
      ...input,
      classId,
      tenantId: cls.tenantId,
      uid: `aib_${id}`,
      createdBy: p.uid,
      simulated: true,
    };
    const batch = this.db.batch();
    batch.set(this.db.collection('aiBuyers').doc(id), { ...doc, createdAt: serverNow() });
    // profile used for display names only – there is no sign-in account behind it
    batch.set(this.db.collection('users').doc(doc.uid), {
      fullName: `${input.name} · ${input.company}`,
      status: 'ACTIVE',
      aiPersona: true,
      aiBuyerId: id,
      classId,
      tenantId: cls.tenantId,
      simulated: true,
      createdAt: serverNow(),
    });
    await batch.commit();
    await this.audit.log({
      actorUid: p.uid,
      action: 'ai_buyer.created',
      targetType: 'aiBuyer',
      targetId: id,
      scope,
    });
    return withId(id, doc);
  }

  /** Send an RFQ from the simulated buyer to one company of the same class (invited, never public). */
  async launchRfq(
    p: AuthenticatedPrincipal,
    buyerId: string,
    input: { companyId: string; productId?: string; quantity?: number },
  ) {
    const b = await this.load(buyerId);
    const { cls, scope } = await this.edu.assert(p, 'simulation.manage', b.classId);
    this.edu.writable(cls);
    const company = await this.db.collection('companies').doc(input.companyId).get();
    if (!company.exists || company.get('classId') !== b.classId)
      throw Invalid('AI buyers can only contact companies of their own class');
    if (company.get('status') !== 'ACTIVE') throw Conflict('The company is not active yet');
    const products = input.productId
      ? [await this.db.collection('products').doc(input.productId).get()]
      : (
          await this.db
            .collection('products')
            .where('companyId', '==', input.companyId)
            .where('listed', '==', true)
            .limit(1)
            .get()
        ).docs;
    const prod = products[0];
    if (!prod?.exists || prod.get('companyId') !== input.companyId || prod.get('listed') !== true)
      throw Conflict('The company needs a listed product for the AI buyer to ask about');
    const x = prod.data()!;
    const name = (x.name as { en: string }).en;
    const quantity = input.quantity ?? Math.max(1, (x.moq as number) * 10);
    const unit = RFQ_UNITS.includes(x.unit as string) ? (x.unit as string) : 'piece';
    const tiers = (x.wholesaleTiers as { unitPriceMinor: number }[] | undefined) ?? [];
    const list = Math.min(x.retailPriceMinor as number, ...tiers.map((t) => t.unitPriceMinor));
    const target = Math.max(1, Math.round((list * b.budgetPct) / 100));
    const text = await this.say(b, p.uid, {
      task: 'BUYER_RFQ',
      system: `You role-play a SIMULATED international buyer for a training exercise. Persona: ${b.name}, ${b.company} (${b.country}). Focus: ${b.focus}. Write a short, realistic RFQ message (max 120 words). Do not invent facts about the supplier.`,
      messages: [{ role: 'user', text: 'Write the RFQ message.' }],
      context: { buyer: b, supplier: company.get('name'), product: name, quantity, unit },
    });
    const buyer = this.principal(b);
    const res = await this.rfqs.create(buyer, {
      type: 'STANDARD',
      productName: name,
      categoryId: x.categoryId as string,
      quantity,
      unit: unit as 'piece',
      specifications: `${text}\n\nRequirements: ${b.requirements || b.focus}`.slice(0, 4000),
      targetPrice: { amountMinor: target, currency: x.currency as 'USD' },
      destinationCountry: b.country,
      shippingMode: 'SEA_LCL',
      preferredIncoterm: (INCOTERM_BY_COUNTRY[b.country] ?? 'FOB') as 'FOB',
      certificationsRequired: b.certifications,
      invitedCompanyId: input.companyId,
      productId: prod.id,
      validDays: 30,
    });
    await this.db
      .collection('rfqs')
      .doc(res.rfq.id)
      .update({ aiBuyerId: b.id, simulated: true, aiGenerated: true, classId: b.classId });
    await this.chat.start(buyer, {
      companyId: input.companyId,
      productId: prod.id,
      rfqId: res.rfq.id,
      message: text.slice(0, 4000),
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'ai_buyer.rfq_sent',
      targetType: 'rfq',
      targetId: res.rfq.id,
      scope: { ...scope, companyId: input.companyId },
      details: { aiBuyerId: b.id },
    });
    return {
      rfq: { id: res.rfq.id, number: res.rfq.number },
      targetUnitPriceMinor: target,
      currency: x.currency,
    };
  }

  /** Called after a supplier sends a quotation version: an AI buyer accepts, counters or declines. */
  private async onQuotation(quotationId: string) {
    const q = await this.db.collection('quotations').doc(quotationId).get();
    const b = await this.byUid(q.get('buyerUid') as string);
    if (!b) return;
    const latest = q.get('latest') as {
      version: number;
      currency: string;
      items: { quantity: number; unitPriceMinor: number; unit: string }[];
      subtotalMinor: number;
    };
    const rfq = await this.rfqs.load(q.get('rfqId') as string);
    const target = rfq.targetPrice as { amountMinor: number; currency: string } | undefined;
    const qty = latest.items.reduce((s, i) => s + i.quantity, 0) || 1;
    const fx = await this.fx.current();
    const offeredUnit =
      convertViaBase(
        Math.round(latest.subtotalMinor / qty),
        latest.currency,
        target?.currency ?? latest.currency,
        fx.rates,
      ) ?? 0;
    const counters = ((q.get('negotiation') as { by: string }[] | undefined) ?? []).filter(
      (n) => n.by === 'BUYER',
    ).length;
    const d = decide({
      style: b.style,
      difficulty: b.difficulty,
      offeredUnit,
      targetUnit: target?.amountMinor ?? offeredUnit,
      countersSoFar: counters,
    });
    const targetInQuoteCurrency =
      d.decision === 'COUNTER'
        ? (convertViaBase(
            d.targetUnit,
            target?.currency ?? latest.currency,
            latest.currency,
            fx.rates,
          ) ?? d.targetUnit)
        : undefined;
    const message = await this.say(b, b.uid, {
      task: 'BUYER_DECISION',
      system: `You role-play a SIMULATED buyer (${b.name}, ${b.company}). The decision is already made: ${d.decision}. Write one short, polite message (max 80 words) explaining it. Never mention payments or contracts being signed.`,
      messages: [{ role: 'user', text: `Decision: ${d.decision}` }],
      context: {
        buyer: b,
        decision: d.decision,
        version: latest.version,
        unit: latest.items[0]?.unit ?? 'unit',
        targetPrice:
          targetInQuoteCurrency !== undefined
            ? formatMoney(targetInQuoteCurrency, latest.currency, 'en-US')
            : null,
      },
    });
    const buyer = this.principal(b);
    if (d.decision === 'ACCEPT') {
      const r = await this.quotations.accept(buyer, quotationId, latest.version);
      await this.db
        .collection('orders')
        .doc(r.order.id)
        .update({ aiGenerated: true, simulated: true, aiBuyerId: b.id });
      await this.chatAbout(b, q.get('companyId') as string, message);
    } else if (d.decision === 'COUNTER') {
      await this.quotations.counter(buyer, quotationId, {
        message: message.slice(0, 2000),
        targetUnitPriceMinor: targetInQuoteCurrency,
      });
    } else {
      await this.quotations.decline(buyer, quotationId, message.slice(0, 2000));
    }
    await this.audit.log({
      actorUid: b.uid,
      action: 'ai_buyer.decision',
      targetType: 'quotation',
      targetId: quotationId,
      scope: { tenantId: b.tenantId, classId: b.classId, companyId: q.get('companyId') as string },
      details: { decision: d.decision, offeredUnit, target: target?.amountMinor ?? null },
    });
  }

  private async chatAbout(b: AiBuyerDoc, companyId: string, text: string) {
    const convId = `${b.uid}-${companyId}`;
    const conv = await this.db.collection('conversations').doc(convId).get();
    if (conv.exists && conv.get('blocked') !== true)
      await this.chat.send(this.principal(b), convId, { text: text.slice(0, 4000) });
  }

  /** An AI buyer answers supplier messages in its conversations. */
  private async onSellerMessage(conversationId: string, text: string) {
    const conv = await this.db.collection('conversations').doc(conversationId).get();
    const b = await this.byUid(conv.get('buyerUid') as string);
    if (!b || conv.get('blocked') === true) return;
    const msgs = await this.db
      .collection('conversations')
      .doc(conversationId)
      .collection('messages')
      .orderBy('at', 'desc')
      .limit(8)
      .get();
    const history = msgs.docs.reverse().map((m) => ({
      role: (m.get('side') === 'BUYER' ? 'model' : 'user') as 'user' | 'model',
      text: m.get('text') as string,
    }));
    const reply = await this.say(b, b.uid, {
      task: 'BUYER_REPLY',
      system: `You role-play a SIMULATED international buyer (${b.name}, ${b.company}, ${b.country}) negotiating with a Vietnamese student company. Focus: ${b.focus}. Requirements: ${b.requirements}. Difficulty ${b.difficulty}/3, style ${b.style}. Reply briefly (max 100 words). Ask useful questions, request samples or documents when relevant. You cannot pay, sign or accept outside the platform's quotation tools.`,
      messages: history.length ? history : [{ role: 'user', text }],
      context: { buyer: b, company: conv.get('companyName') },
    });
    await this.chat.send(this.principal(b), conversationId, { text: reply.slice(0, 4000) });
  }

  /** The lecturer settles an AI buyer's order through the training gateway (the AI never pays). */
  async simulatePayment(p: AuthenticatedPrincipal, orderId: string) {
    const o = await this.db.collection('orders').doc(orderId).get();
    if (!o.exists || o.get('aiGenerated') !== true) throw NotFound('Order');
    await this.edu.assert(p, 'simulation.manage', o.get('classId') as string);
    return this.payments.simulateForAiBuyer(o.get('paymentId') as string, 'SUCCESS');
  }
}
