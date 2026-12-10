import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import type {
  CreateCategorySchema,
  UpdateCategorySchema,
  UpsertMarketSchema,
} from '@vgtrade/validation';
import type { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { DEFAULT_CATEGORIES, DEFAULT_MARKETS } from './catalog.defaults.js';

export interface CategoryDoc {
  slug: string;
  name: { en: string; vi?: string };
  parentId: string | null;
  path: string[];
  order: number;
  requiresLot: boolean;
  restricted: boolean;
  active: boolean;
}

/** Platform catalogue: unlimited categories/sub-categories and per-market configuration (AD10, AD12). */
@Injectable()
export class CatalogService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  async listCategories(p: AuthenticatedPrincipal) {
    const snap = await this.db.collection('categories').limit(2000).get();
    const all = snap.docs.map((d) => withId(d.id, d.data() as CategoryDoc));
    const visible = can(p, 'catalog.manage', {}) ? all : all.filter((c) => c.active);
    return visible.sort(
      (a, b) =>
        a.path.length - b.path.length || a.order - b.order || a.name.en.localeCompare(b.name.en),
    );
  }

  /** Active categories – public reference data. */
  async activeCategories() {
    const snap = await this.db
      .collection('categories')
      .where('active', '==', true)
      .limit(2000)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data() as CategoryDoc));
  }

  async getCategory(id: string): Promise<CategoryDoc & { id: string }> {
    const snap = await this.db.collection('categories').doc(id).get();
    if (!snap.exists) throw NotFound('Category');
    return withId(snap.id, snap.data() as CategoryDoc);
  }

  async createCategory(p: AuthenticatedPrincipal, input: z.output<typeof CreateCategorySchema>) {
    this.authz.assert(p, 'catalog.manage', {});
    let path: string[] = [];
    let inherited = { requiresLot: false, restricted: false };
    if (input.parentId) {
      const parent = await this.getCategory(input.parentId);
      if (parent.path.length >= 4) throw Invalid('Categories can be nested at most 5 levels');
      path = [...parent.path, parent.id];
      inherited = { requiresLot: parent.requiresLot, restricted: parent.restricted };
    }
    const ref = this.db.collection('categories').doc(input.slug);
    try {
      await ref.create({
        slug: input.slug,
        name: input.name,
        parentId: input.parentId ?? null,
        path,
        order: input.order,
        requiresLot: input.requiresLot || inherited.requiresLot,
        restricted: input.restricted || inherited.restricted,
        active: true,
        createdBy: p.uid,
        createdAt: serverNow(),
      });
    } catch {
      throw Conflict(`Category "${input.slug}" already exists`);
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'category.created',
      targetType: 'category',
      targetId: ref.id,
    });
    return this.getCategory(ref.id);
  }

  async updateCategory(
    p: AuthenticatedPrincipal,
    id: string,
    input: z.output<typeof UpdateCategorySchema>,
  ) {
    this.authz.assert(p, 'catalog.manage', {});
    await this.getCategory(id);
    const { parentId, ...rest } = input;
    if (parentId !== undefined)
      throw Invalid('Moving a category is not supported; create a new one instead');
    await this.db
      .collection('categories')
      .doc(id)
      .update({ ...rest, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'category.updated',
      targetType: 'category',
      targetId: id,
      details: { fields: Object.keys(rest) },
    });
    return this.getCategory(id);
  }

  async listMarkets() {
    const snap = await this.db.collection('markets').limit(300).get();
    return snap.docs.map((d) => withId(d.id, d.data())).sort((a, b) => a.id.localeCompare(b.id));
  }

  async upsertMarket(
    p: AuthenticatedPrincipal,
    code: string,
    input: z.output<typeof UpsertMarketSchema>,
  ) {
    this.authz.assert(p, 'catalog.manage', {});
    if (!/^[A-Z]{2}$/.test(code)) throw Invalid('Market code must be 2 upper-case letters');
    await this.db
      .collection('markets')
      .doc(code)
      .set({ ...input, code, updatedAt: serverNow() }, { merge: true });
    await this.audit.log({
      actorUid: p.uid,
      action: 'market.upserted',
      targetType: 'market',
      targetId: code,
    });
    return withId(code, (await this.db.collection('markets').doc(code).get()).data());
  }

  /** Idempotently create the default categories and markets. */
  async bootstrap(p: AuthenticatedPrincipal | null) {
    if (p) this.authz.assert(p, 'catalog.manage', {});
    let categories = 0;
    let markets = 0;
    const batch = this.db.batch();
    const existing = new Set(
      (await this.db.collection('categories').select().get()).docs.map((d) => d.id),
    );
    DEFAULT_CATEGORIES.forEach((c, i) => {
      if (!existing.has(c.slug)) {
        categories++;
        batch.set(this.db.collection('categories').doc(c.slug), {
          slug: c.slug,
          name: { en: c.en, vi: c.vi },
          parentId: null,
          path: [],
          order: i,
          requiresLot: Boolean(c.requiresLot),
          restricted: Boolean(c.restricted),
          active: true,
          createdAt: serverNow(),
        });
      }
      (c.children ?? []).forEach((child, j) => {
        if (existing.has(child.slug)) return;
        categories++;
        batch.set(this.db.collection('categories').doc(child.slug), {
          slug: child.slug,
          name: { en: child.en, vi: child.vi },
          parentId: c.slug,
          path: [c.slug],
          order: j,
          requiresLot: Boolean(c.requiresLot),
          restricted: Boolean(c.restricted),
          active: true,
          createdAt: serverNow(),
        });
      });
    });
    const existingMarkets = new Set(
      (await this.db.collection('markets').select().get()).docs.map((d) => d.id),
    );
    for (const m of DEFAULT_MARKETS) {
      if (existingMarkets.has(m.code)) continue;
      markets++;
      batch.set(this.db.collection('markets').doc(m.code), {
        code: m.code,
        name: { en: m.en, vi: m.vi },
        currency: m.currency,
        languages: m.languages,
        active: true,
        createdAt: serverNow(),
      });
    }
    await batch.commit();
    if (p)
      await this.audit.log({
        actorUid: p.uid,
        action: 'catalog.bootstrapped',
        targetType: 'catalog',
        targetId: 'defaults',
        details: { categories, markets },
      });
    return { categories, markets };
  }
}
