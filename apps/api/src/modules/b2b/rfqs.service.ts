import { Injectable, Logger } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import type { CreateRfqInput } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { nextNumber } from '../../common/counters.js';
import { chunk, newId, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { marketAllows } from '../commerce/shipping.js';
import type { ProductDoc } from '../products/products.service.js';
import { NotificationsService } from './notifications.service.js';

export interface RfqDoc {
  number: string;
  buyerUid: string;
  buyerDisplay: string;
  type: string;
  productName: string;
  categoryId: string;
  categoryPath: string[];
  quantity: number;
  unit: string;
  destinationCountry: string;
  invitedCompanyId: string | null;
  visibility: 'PUBLIC' | 'INVITED';
  status: 'OPEN' | 'AWARDED' | 'CLOSED' | 'CANCELLED' | 'EXPIRED';
  expiresAt: string;
  matchedCompanyIds: string[];
  buyerCompanyIds: string[];
  [key: string]: unknown;
}

const MAX_MATCHES = 20;

/** Buyer-facing projection for suppliers: no email/uid, only a masked name and destination. */
export function supplierView(id: string, r: RfqDoc) {
  const { buyerUid: _u, buyerCompanyIds: _c, ...rest } = r;
  return withId(id, rest);
}

/**
 * Requests for quotation (spec 22, 22.1). Each RFQ is matched to suitable suppliers (T12):
 * active companies with published stores that list products in the same category family,
 * scored by category closeness, destination market and certifications.
 */
@Injectable()
export class RfqsService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly catalog: CatalogService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  ownCompanies(p: AuthenticatedPrincipal): Set<string> {
    return new Set(
      p.memberships
        .filter((m) => m.scopeType === 'COMPANY' && m.companyId)
        .map((m) => m.companyId as string),
    );
  }

  async load(id: string): Promise<RfqDoc & { id: string }> {
    const snap = await this.db.collection('rfqs').doc(id).get();
    if (!snap.exists) throw NotFound('RFQ');
    const r = withId(snap.id, snap.data() as RfqDoc);
    if (r.status === 'OPEN' && r.expiresAt < new Date().toISOString()) {
      await this.expire(id);
      r.status = 'EXPIRED';
    }
    return r;
  }

  async create(p: AuthenticatedPrincipal, input: CreateRfqInput) {
    const category = await this.catalog.getCategory(input.categoryId).catch(() => null);
    if (!category || !category.active) throw Invalid(`Unknown category "${input.categoryId}"`);
    const own = this.ownCompanies(p);
    if (input.invitedCompanyId) {
      if (own.has(input.invitedCompanyId))
        throw Conflict('You cannot request a quotation from your own company');
      const c = await this.db.collection('companies').doc(input.invitedCompanyId).get();
      if (!c.exists || c.get('status') !== 'ACTIVE')
        throw Invalid('This supplier is not accepting quotation requests');
    }
    if (input.productId) {
      const prod = await this.db.collection('products').doc(input.productId).get();
      if (!prod.exists || prod.get('listed') !== true) throw Invalid('Unknown product');
      if (input.invitedCompanyId && prod.get('companyId') !== input.invitedCompanyId)
        throw Invalid('Product does not belong to the invited supplier');
    }
    const user = await this.db.collection('users').doc(p.uid).get();
    const fullName = (user.get('fullName') as string | undefined) ?? 'Buyer';
    const id = newId('rfq');
    const doc: RfqDoc = {
      ...input,
      number: await nextNumber(this.db, 'rfqs', 'RFQ'),
      buyerUid: p.uid,
      buyerDisplay: `${fullName.split(/\s+/)[0]} · ${input.destinationCountry}`,
      categoryPath: [...category.path, category.id],
      invitedCompanyId: input.invitedCompanyId ?? null,
      visibility: input.invitedCompanyId ? 'INVITED' : 'PUBLIC',
      status: 'OPEN',
      expiresAt: new Date(Date.now() + input.validDays * 86_400_000).toISOString(),
      matchedCompanyIds: [],
      buyerCompanyIds: [...own],
      mode: 'TRAINING',
      simulated: true,
    };
    const matches = await this.match(doc, own);
    doc.matchedCompanyIds = matches.map((m) => m.companyId);
    const batch = this.db.batch();
    batch.set(this.db.collection('rfqs').doc(id), { ...doc, createdAt: serverNow() });
    for (const m of matches)
      batch.set(this.db.collection('rfqMatches').doc(`${id}-${m.companyId}`), {
        rfqId: id,
        ...m,
        createdAt: serverNow(),
      });
    await batch.commit();
    for (const m of matches) {
      await this.notifications.notify({
        companyId: m.companyId,
        type: 'RFQ_MATCHED',
        title: `${doc.number}: ${doc.quantity} ${doc.unit} ${doc.productName} → ${doc.destinationCountry}`,
        link: `/seller/rfqs/${id}?company=${m.companyId}`,
      });
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'rfq.created',
      targetType: 'rfq',
      targetId: id,
      details: { matches: matches.length, visibility: doc.visibility },
    });
    await this.run(this.matchedHooks, id, doc.matchedCompanyIds);
    return { rfq: withId(id, doc), matches };
  }

  private readonly logger = new Logger(RfqsService.name);
  private readonly matchedHooks: ((rfqId: string, companyIds: string[]) => Promise<void>)[] = [];
  private readonly closedHooks: ((rfqId: string, reason: string) => Promise<void>)[] = [];
  /** Run after suppliers were matched to a new RFQ (CRM pipeline). */
  onMatched(hook: (rfqId: string, companyIds: string[]) => Promise<void>) {
    this.matchedHooks.push(hook);
  }
  /** Run after the buyer cancelled an RFQ. */
  onClosed(hook: (rfqId: string, reason: string) => Promise<void>) {
    this.closedHooks.push(hook);
  }
  /** OPEN and past its date → EXPIRED (also by the maintenance job). True when it changed. */
  async expire(id: string): Promise<boolean> {
    const ref = this.db.collection('rfqs').doc(id);
    const changed = await this.db.runTransaction(async (tx) => {
      const r = (await tx.get(ref)).data() as RfqDoc | undefined;
      if (r?.status !== 'OPEN' || r.expiresAt >= new Date().toISOString()) return false;
      tx.update(ref, { status: 'EXPIRED' });
      return true;
    });
    if (changed) await this.run(this.closedHooks, id, 'EXPIRED');
    return changed;
  }
  private async run<T>(hooks: ((id: string, arg: T) => Promise<void>)[], id: string, arg: T) {
    for (const hook of hooks)
      await hook(id, arg).catch((err: unknown) =>
        this.logger.error(`RFQ hook failed for ${id}`, err as Error),
      );
  }

  /** Score candidate suppliers for an RFQ (excluding the buyer's own companies). */
  async match(
    r: Pick<RfqDoc, 'categoryId' | 'categoryPath' | 'destinationCountry' | 'invitedCompanyId'> & {
      certificationsRequired?: string[];
    },
    exclude: Set<string>,
  ) {
    if (r.invitedCompanyId)
      return [{ companyId: r.invitedCompanyId, score: 100, reasons: ['INVITED'] }];
    const parent = r.categoryPath[r.categoryPath.length - 2];
    const snaps = await Promise.all([
      this.db
        .collection('products')
        .where('listed', '==', true)
        .where('categoryPath', 'array-contains', r.categoryId)
        .limit(300)
        .get(),
      parent
        ? this.db
            .collection('products')
            .where('listed', '==', true)
            .where('categoryPath', 'array-contains', parent)
            .limit(300)
            .get()
        : Promise.resolve(null),
    ]);
    const byCompany = new Map<string, { score: number; reasons: Set<string> }>();
    const wanted = (r.certificationsRequired ?? []).map((c) => c.toLowerCase());
    for (const [i, snap] of snaps.entries()) {
      for (const d of snap?.docs ?? []) {
        const x = d.data() as ProductDoc;
        if (exclude.has(x.companyId)) continue;
        const cur = byCompany.get(x.companyId) ?? { score: 0, reasons: new Set<string>() };
        let s = i === 0 ? 50 : 30;
        cur.reasons.add(i === 0 ? 'SAME_CATEGORY' : 'RELATED_CATEGORY');
        if (marketAllows((x.allowedMarkets as string[]) ?? [], r.destinationCountry)) {
          s += 20;
          cur.reasons.add('SHIPS_TO_DESTINATION');
        }
        const certs = ((x.certifications as string[]) ?? []).join(' ').toLowerCase();
        if (wanted.length && wanted.some((w) => certs.includes(w))) {
          s += 10;
          cur.reasons.add('CERTIFICATION');
        }
        cur.score = Math.max(cur.score, s);
        byCompany.set(x.companyId, cur);
      }
    }
    const ids = [...byCompany.keys()];
    const active = new Set<string>();
    for (const part of chunk(ids, 100)) {
      const [cs, ss] = await Promise.all([
        this.db.getAll(...part.map((cid) => this.db.collection('companies').doc(cid))),
        this.db.getAll(...part.map((cid) => this.db.collection('stores').doc(cid))),
      ]);
      cs.forEach(
        (c, k) =>
          c.get('status') === 'ACTIVE' && ss[k]?.get('status') === 'PUBLISHED' && active.add(c.id),
      );
    }
    return [...byCompany.entries()]
      .filter(([cid]) => active.has(cid))
      .map(([companyId, v]) => ({ companyId, score: v.score, reasons: [...v.reasons] }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_MATCHES);
  }

  async mine(p: AuthenticatedPrincipal) {
    const snap = await this.db
      .collection('rfqs')
      .where('buyerUid', '==', p.uid)
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  /** Public RFQ board: open, non-invited requests (buyer identity masked). */
  async board(p: AuthenticatedPrincipal) {
    const snap = await this.db
      .collection('rfqs')
      .where('status', '==', 'OPEN')
      .where('visibility', '==', 'PUBLIC')
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
    const now = new Date().toISOString();
    const own = this.ownCompanies(p);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as RfqDoc) }))
      .filter(
        (r) =>
          r.expiresAt > now &&
          r.buyerUid !== p.uid &&
          !(r.buyerCompanyIds ?? []).some((c) => own.has(c)),
      )
      .map((r) => supplierView(r.id, r));
  }

  /** RFQs matched to (or inviting) one company – the supplier's inbox. */
  async inbox(p: AuthenticatedPrincipal, companyId: string) {
    const company = await this.db.collection('companies').doc(companyId).get();
    if (!company.exists) throw NotFound('Company');
    if (
      !can(p, 'company.read', {
        tenantId: company.get('tenantId'),
        classId: company.get('classId'),
        companyId,
        mode: company.get('mode'),
      })
    )
      throw Forbidden();
    const matches = await this.db
      .collection('rfqMatches')
      .where('companyId', '==', companyId)
      .limit(300)
      .get();
    const rfqIds = matches.docs.map((m) => m.get('rfqId') as string);
    const out: unknown[] = [];
    for (const part of chunk(rfqIds, 100)) {
      const [rfqs, quotes] = await Promise.all([
        this.db.getAll(...part.map((id) => this.db.collection('rfqs').doc(id))),
        this.db.getAll(
          ...part.map((id) => this.db.collection('quotations').doc(`${id}-${companyId}`)),
        ),
      ]);
      rfqs.forEach((r, i) => {
        if (!r.exists) return;
        const m = matches.docs.find((x) => x.get('rfqId') === r.id)!.data();
        out.push({
          ...supplierView(r.id, r.data() as RfqDoc),
          match: { score: m.score, reasons: m.reasons },
          quotation: quotes[i]?.exists
            ? {
                id: quotes[i]!.id,
                status: quotes[i]!.get('status'),
                currentVersion: quotes[i]!.get('currentVersion'),
              }
            : null,
        });
      });
    }
    return out.sort((a, b) =>
      String((b as { createdAt: string }).createdAt).localeCompare(
        String((a as { createdAt: string }).createdAt),
      ),
    );
  }

  /** Buyer sees everything; suppliers see the masked view of public or matched/invited RFQs. */
  async get(p: AuthenticatedPrincipal, id: string) {
    const r = await this.load(id);
    if (r.buyerUid === p.uid) return { rfq: r, isBuyer: true };
    const own = this.ownCompanies(p);
    const visible =
      r.visibility === 'PUBLIC' || (r.invitedCompanyId !== null && own.has(r.invitedCompanyId));
    if (!visible) throw NotFound('RFQ');
    return { rfq: supplierView(r.id, r), isBuyer: false };
  }

  async close(p: AuthenticatedPrincipal, id: string) {
    const r = await this.load(id);
    if (r.buyerUid !== p.uid) throw NotFound('RFQ');
    if (r.status !== 'OPEN') throw Conflict(`RFQ is ${r.status}`);
    await this.db.collection('rfqs').doc(id).update({ status: 'CANCELLED', closedAt: serverNow() });
    await this.run(this.closedHooks, id, 'CANCELLED_BY_BUYER');
    return this.get(p, id);
  }
}
