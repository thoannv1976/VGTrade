import { Injectable } from '@nestjs/common';
import { formatMoney } from '@vgtrade/shared-utils';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CompanyAccess } from '../companies/company-access.js';
import { SimulationService } from '../edu/simulation.service.js';
import { AI_RULES, AiService, type AiSubject } from './ai.service.js';

/** Certification names the model must not add unless the product really holds them. */
const CERT_WORDS = [
  'HACCP',
  'ISO',
  'organic',
  'USDA',
  'FDA',
  'Halal',
  'Kosher',
  'FSC',
  'Fairtrade',
  'BRC',
  'GlobalG.A.P',
  'Rainforest',
  'VietGAP',
  'OCOP',
];

/** Words in generated text that look like certifications the product does not hold. */
export function unverifiedClaims(text: string, held: string[]): string[] {
  const own = held.join(' ').toLowerCase();
  return CERT_WORDS.filter(
    (w) =>
      new RegExp(`\\b${w.replace(/[.]/g, '\\.')}`, 'i').test(text) &&
      !own.includes(w.toLowerCase()),
  );
}

/**
 * Student-facing assistants (AI06, AI07, AI20). Every context is built server-side from ONE
 * company's records after an `ai.use` check on that company (T19) – the model never queries data.
 */
@Injectable()
export class AssistantService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly companies: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly ai: AiService,
    private readonly simulation: SimulationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  private async companyFor(p: AuthenticatedPrincipal, companyId: string) {
    const company = await this.companies.company(companyId);
    const scope = this.companies.scope(company, companyId);
    this.authz.assert(p, 'ai.use', scope);
    const subject: AiSubject = {
      kind: 'COMPANY',
      id: companyId,
      classId: company.classId,
      tenantId: company.tenantId,
    };
    return { company, scope, subject };
  }

  async usage(p: AuthenticatedPrincipal, companyId: string) {
    const { subject } = await this.companyFor(p, companyId);
    return this.ai.usage(subject);
  }

  /** Context for the business coach – this company's own records only, each tagged with its source. */
  private async coachContext(
    companyId: string,
    company: Awaited<ReturnType<CompanyAccess['company']>>,
  ) {
    const db = this.db;
    const [plan, products, orders, quotes, finance, effects, scenarios] = await Promise.all([
      db.collection('companyPlans').doc(companyId).get(),
      db.collection('products').where('companyId', '==', companyId).limit(50).get(),
      db.collection('orders').where('companyId', '==', companyId).limit(500).get(),
      db.collection('quotations').where('companyId', '==', companyId).limit(100).get(),
      db.collection('companyFinance').doc(companyId).get(),
      this.simulation.effectsFor([companyId]),
      db
        .collection('scenarios')
        .where('classId', '==', company.classId)
        .where('status', '==', 'ACTIVE')
        .get(),
    ]);
    const paid = orders.docs.filter((d) =>
      ['PAID', 'PARTIALLY_REFUNDED'].includes(d.get('paymentStatus') as string),
    );
    const revenue = paid.reduce(
      (s, d) => s + ((d.get('settlement') as { subtotalMinor: number }).subtotalMinor ?? 0),
      0,
    );
    return {
      company: {
        source: 'COMPANY_PROVIDED',
        name: company.name,
        industry: company.industry,
        targetMarkets: company.targetMarkets,
        mainProducts: company.mainProducts ?? null,
        status: company.status,
      },
      plan: plan.exists
        ? {
            source: 'COMPANY_PROVIDED',
            status: plan.get('status'),
            valueProposition: plan.get('valueProposition') ?? null,
            customerSegments: plan.get('customerSegments') ?? null,
            exportPlan: plan.get('exportPlan') ?? null,
          }
        : null,
      products: products.docs.map((d) => ({
        source: 'COMPANY_PROVIDED',
        name: (d.get('name') as { en: string }).en,
        sku: d.get('sku'),
        status: d.get('status'),
        price: formatMoney(
          d.get('retailPriceMinor') as number,
          d.get('currency') as string,
          'en-US',
        ),
        moq: d.get('moq'),
        markets: d.get('allowedMarkets') ?? [],
        certifications: d.get('certifications') ?? [],
      })),
      sales: {
        source: 'SIMULATED_PLATFORM',
        paidOrders: paid.length,
        revenue: formatMoney(revenue, 'USD', 'en-US'),
        quotationsSent: quotes.docs.filter((d) => (d.get('currentVersion') as number) > 0).length,
        quotationsAccepted: quotes.docs.filter((d) => d.get('status') === 'ACCEPTED').length,
      },
      simulation: {
        source: 'SIMULATED',
        capital: finance.exists
          ? formatMoney(finance.get('capitalMinor') as number, 'USD', 'en-US')
          : null,
        adBudget: finance.exists
          ? formatMoney(finance.get('adBudgetMinor') as number, 'USD', 'en-US')
          : null,
        scenarioEffects: effects.get(companyId) ?? {},
      },
      scenarios: scenarios.docs
        .filter(
          (d) =>
            !(d.get('companyIds') as string[]).length ||
            (d.get('companyIds') as string[]).includes(companyId),
        )
        .map(
          (d) =>
            `${(d.get('title') as { en: string; vi?: string }).vi ?? (d.get('title') as { en: string }).en}`,
        ),
      verifiedMarketData: {
        source: 'VERIFIED_MARKET',
        note: 'No verified market data is stored in VGTrade; students must research and cite sources.',
      },
    };
  }

  /** AI Business Coach (AI20, spec 38): one session per conversation, visible to the company. */
  async coach(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: { question: string; sessionId?: string },
  ) {
    const { company, scope, subject } = await this.companyFor(p, companyId);
    const sessions = this.db.collection('aiSessions');
    let history: { role: 'user' | 'model'; text: string; at: string }[] = [];
    let sessionId = input.sessionId;
    if (sessionId) {
      const s = await sessions.doc(sessionId).get();
      if (!s.exists || s.get('companyId') !== companyId) throw NotFound('AI session');
      history = (s.get('messages') as typeof history) ?? [];
    }
    const context = await this.coachContext(companyId, company);
    const result = await this.ai.run(subject, p.uid, {
      task: 'COACH',
      system: `${AI_RULES}\nRole: AI Business Coach for the student company "${company.name}". Help with export market analysis, pricing, marketing plans, profit analysis and negotiation preparation.`,
      messages: [
        ...history.slice(-10).map((m) => ({ role: m.role, text: m.text })),
        { role: 'user', text: input.question },
      ],
      context,
    });
    const now = new Date().toISOString();
    const add = [
      { role: 'user' as const, text: input.question, at: now, uid: p.uid },
      { role: 'model' as const, text: result.text, at: now, provider: result.provider },
    ];
    if (!sessionId) {
      sessionId = newId('ais');
      await sessions.doc(sessionId).set({
        companyId,
        classId: company.classId,
        tenantId: company.tenantId,
        title: input.question.slice(0, 80),
        createdBy: p.uid,
        messages: add,
        simulated: true,
        createdAt: serverNow(),
        updatedAt: now,
      });
    } else {
      await sessions
        .doc(sessionId)
        .update({ messages: FieldValue.arrayUnion(...add), updatedAt: now });
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'ai.coach',
      targetType: 'company',
      targetId: companyId,
      scope,
      details: { sessionId, provider: result.provider },
    });
    return {
      sessionId,
      answer: result.text,
      provider: result.provider,
      sources: ['COMPANY_PROVIDED', 'SIMULATED_PLATFORM', 'SIMULATED'],
      usage: await this.ai.usage(subject),
    };
  }

  async sessions(p: AuthenticatedPrincipal, companyId: string) {
    await this.companyFor(p, companyId);
    const snap = await this.db
      .collection('aiSessions')
      .where('companyId', '==', companyId)
      .orderBy('updatedAt', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => ({
      id: d.id,
      title: d.get('title'),
      updatedAt: d.get('updatedAt'),
      messages: (d.get('messages') as unknown[]).length,
    }));
  }

  async session(p: AuthenticatedPrincipal, companyId: string, sessionId: string) {
    await this.companyFor(p, companyId);
    const s = await this.db.collection('aiSessions').doc(sessionId).get();
    if (!s.exists || s.get('companyId') !== companyId) throw NotFound('AI session');
    return withId(s.id, s.data()!);
  }

  /** AI06: draft EN/VI descriptions from the product record. Returned for editing – never saved. */
  async describe(
    p: AuthenticatedPrincipal,
    productId: string,
    input: { targetMarket?: string; tone: string },
  ) {
    const snap = await this.db.collection('products').doc(productId).get();
    if (!snap.exists) throw NotFound('Product');
    const x = snap.data()!;
    const { scope, subject } = await this.companyFor(p, x.companyId as string);
    this.authz.assert(p, 'products.update', scope);
    const product = {
      name: x.name,
      brand: x.brand ?? null,
      unit: x.unit,
      moq: x.moq,
      originRegion: x.originRegion ?? null,
      allowedMarkets: x.allowedMarkets ?? [],
      certifications: x.certifications ?? [],
      specifications: x.specifications ?? null,
      currentDescription: x.description ?? null,
    };
    const result = await this.ai.run(subject, p.uid, {
      task: 'DESCRIBE',
      system: `${AI_RULES}\nWrite an export-ready product description in English and Vietnamese for B2B/B2C buyers${input.targetMarket ? ` in ${input.targetMarket}` : ''}, tone ${input.tone}. Only use facts from DATA.product; mention only the certifications listed there. Reply as JSON: {"description":{"en":string,"vi":string},"highlights":string[]}.`,
      messages: [{ role: 'user', text: 'Draft the description.' }],
      context: { product, targetMarket: input.targetMarket ?? null },
      json: true,
    });
    let parsed: { description?: { en?: string; vi?: string }; highlights?: string[] } = {};
    try {
      parsed = JSON.parse(result.text) as typeof parsed;
    } catch {
      parsed = { description: { en: result.text, vi: '' }, highlights: [] };
    }
    const description = {
      en: String(parsed.description?.en ?? '').slice(0, 5000),
      vi: String(parsed.description?.vi ?? '').slice(0, 5000),
    };
    const warnings = unverifiedClaims(
      `${description.en} ${description.vi} ${(parsed.highlights ?? []).join(' ')}`,
      product.certifications as string[],
    ).map(
      (w) =>
        `"${w}" is mentioned but the product record does not list this certification – remove it or add proof before publishing.`,
    );
    return {
      description,
      highlights: (parsed.highlights ?? []).slice(0, 8).map(String),
      warnings,
      provider: result.provider,
      note: 'AI draft – review and edit before saving. Nothing has been published.',
    };
  }

  /** AI07: translate company text between English and Vietnamese. */
  async translate(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: { text: string; to: 'en' | 'vi' },
  ) {
    const { subject } = await this.companyFor(p, companyId);
    const result = await this.ai.run(subject, p.uid, {
      task: 'TRANSLATE',
      system: `Translate the user's text into ${input.to === 'vi' ? 'Vietnamese' : 'English'} for international trade. Keep numbers, units, SKUs and brand names unchanged. Output only the translation.`,
      messages: [{ role: 'user', text: input.text }],
      context: { to: input.to },
    });
    return { text: result.text, provider: result.provider };
  }
}
