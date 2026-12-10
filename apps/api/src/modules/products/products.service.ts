import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { can, type Permission } from '@vgtrade/permissions';
import { slugify } from '@vgtrade/shared-utils';
import {
  canTransition,
  PRODUCT_EDITABLE_STATUSES,
  PRODUCT_LISTED_STATUSES,
  PRODUCT_TRANSITIONS,
  type ProductStatus,
  type ResourceScope,
} from '@vgtrade/types';
import {
  type CreateProductInput,
  OPERATIONAL_FIELDS,
  PRICE_FIELDS,
  PRODUCT_MAX_IMAGES,
  type UpdateProductInput,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Forbidden, Invalid, InvalidTransition, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { CompanyAccess, type CompanyDoc } from '../companies/company-access.js';
import { sniffImage } from '../../common/images.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

export interface ProductDoc {
  tenantId: string;
  classId: string;
  companyId: string;
  storeId: string;
  mode: 'TRAINING' | 'LIVE';
  status: ProductStatus;
  sku: string;
  name: { en: string; vi?: string };
  description: { en?: string; vi?: string };
  categoryId: string;
  categoryPath: string[];
  restricted: boolean;
  currency: string;
  retailPriceMinor: number;
  wholesaleTiers: { minQty: number; unitPriceMinor: number }[];
  moq: number;
  variants: { sku: string; options: Record<string, string>; retailPriceMinor?: number }[];
  images: { url: string; path: string }[];
  preorder: boolean;
  lowStockThreshold: number;
  stockAvailable: number;
  keywords: string[];
  [key: string]: unknown;
}

const CONTENT_FIELDS = [
  'name',
  'description',
  'brand',
  'categoryId',
  'unit',
  'originRegion',
  'hsCode',
  'weightGrams',
  'dimensionsCm',
  'productionCapacity',
  'certifications',
  'allowedMarkets',
  'incoterms',
  'videoUrl',
  'variants',
] as const;

const MIN_DESCRIPTION = 30;
export const skuKeyId = (companyId: string, sku: string) => `${companyId}:${sku.toUpperCase()}`;

/** Lower-case ASCII search tokens from names, SKU, brand and category (MVP search; engine in V2). */
export function keywordsFor(p: {
  name: { en: string; vi?: string };
  sku: string;
  brand?: string;
  categoryId: string;
  variants?: { sku: string }[];
}): string[] {
  const words = [p.name.en, p.name.vi ?? '', p.brand ?? '', p.categoryId]
    .flatMap((s) => slugify(s).split('-'))
    .filter((w) => w.length >= 2);
  const skus = [p.sku, ...(p.variants ?? []).map((v) => v.sku)].map((s) => s.toLowerCase());
  return [...new Set([...words, ...skus])].slice(0, 60);
}

/** Recalculate the automatic OUT_OF_STOCK ↔ PUBLISHED status after a stock change. */
/** Listed = visible on the marketplace and storefronts. */
export function isListed(status: ProductStatus): boolean {
  return (PRODUCT_LISTED_STATUSES as readonly string[]).includes(status);
}

export function autoStockStatus(
  status: ProductStatus,
  available: number,
  preorder: boolean,
): ProductStatus {
  if (status === 'PUBLISHED' && available <= 0 && !preorder) return 'OUT_OF_STOCK';
  if (status === 'OUT_OF_STOCK' && (available > 0 || preorder)) return 'PUBLISHED';
  return status;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly access: CompanyAccess,
    private readonly catalog: CatalogService,
    private readonly tenancy: TenancyService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  scope(p: {
    tenantId: string;
    classId: string;
    companyId: string;
    mode?: 'TRAINING' | 'LIVE';
  }): ResourceScope {
    return {
      tenantId: p.tenantId,
      classId: p.classId,
      companyId: p.companyId,
      mode: p.mode ?? 'TRAINING',
    };
  }

  async product(id: string): Promise<ProductDoc & { id: string }> {
    const snap = await this.db.collection('products').doc(id).get();
    if (!snap.exists) throw NotFound('Product');
    return withId(snap.id, snap.data() as ProductDoc);
  }

  private async load(p: AuthenticatedPrincipal, id: string, permission: Permission) {
    const product = await this.product(id);
    const scope = this.scope(product);
    this.authz.assert(p, permission, scope);
    return { product, scope };
  }

  private canSeeCost(p: AuthenticatedPrincipal, scope: ResourceScope) {
    return can(p, 'finance.read', scope) || can(p, 'pricing.manage', scope);
  }

  // ------------------------------------------------------------------ read
  async list(
    p: AuthenticatedPrincipal,
    companyId: string,
    opts: { status?: ProductStatus; limit: number; cursor?: string },
  ) {
    const company = await this.access.company(companyId);
    this.authz.assert(p, 'company.read', this.access.scope(company, companyId));
    let q = this.db.collection('products').where('companyId', '==', companyId);
    if (opts.status) q = q.where('status', '==', opts.status);
    q = q.orderBy('__name__').limit(opts.limit);
    if (opts.cursor) q = q.startAfter(opts.cursor);
    const snap = await q.get();
    return {
      items: snap.docs.map((d) => withId(d.id, d.data())),
      nextCursor: snap.size === opts.limit ? snap.docs[snap.size - 1]?.id : undefined,
    };
  }

  async detail(p: AuthenticatedPrincipal, id: string) {
    const { product, scope } = await this.load(p, id, 'company.read');
    const cost = this.canSeeCost(p, scope)
      ? ((await this.db.collection('productCosts').doc(id).get()).data() ?? null)
      : undefined;
    const permissions = (
      [
        'products.update',
        'products.submit',
        'products.create',
        'pricing.manage',
        'products.approve',
        'products.moderate',
        'inventory.manage',
      ] as Permission[]
    ).filter((perm) => can(p, perm, scope));
    return { product, cost, permissions };
  }

  /** Lecturer review queue for a class. */
  async reviewQueue(
    p: AuthenticatedPrincipal,
    classId: string,
    status: ProductStatus = 'SUBMITTED',
  ) {
    const cls = await this.tenancy.getClass(classId);
    this.authz.assert(p, 'products.approve', { tenantId: cls.tenantId, classId, mode: cls.mode });
    const snap = await this.db
      .collection('products')
      .where('classId', '==', classId)
      .where('status', '==', status)
      .limit(500)
      .get();
    const companies = new Map<string, string>();
    const ids = [...new Set(snap.docs.map((d) => d.get('companyId') as string))];
    if (ids.length) {
      for (const c of await this.db.getAll(
        ...ids.map((i) => this.db.collection('companies').doc(i)),
      ))
        companies.set(c.id, c.get('name') as string);
    }
    return snap.docs.map((d) => ({
      ...withId(d.id, d.data()),
      companyName: companies.get(d.get('companyId') as string) ?? null,
    }));
  }

  /** Products shown on a storefront (listed statuses only – T07). */
  async listedForCompany(companyId: string, limit = 24) {
    const snap = await this.db
      .collection('products')
      .where('companyId', '==', companyId)
      .where('status', 'in', [...PRODUCT_LISTED_STATUSES])
      .limit(limit)
      .get();
    return snap.docs.map((d) => {
      const x = d.data() as ProductDoc;
      const prices = [x.retailPriceMinor, ...x.wholesaleTiers.map((t) => t.unitPriceMinor)];
      return {
        id: d.id,
        sku: x.sku,
        name: x.name,
        image: x.images[0]?.url ?? null,
        currency: x.currency,
        minPriceMinor: Math.min(...prices),
        maxPriceMinor: Math.max(...prices),
        moq: x.moq,
        unit: x.unit,
        status: x.status,
      };
    });
  }

  // ------------------------------------------------------------------ create / update
  async create(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: CreateProductInput,
    actor = 'product.created',
  ) {
    const company = await this.access.company(companyId);
    const scope = this.access.scope(company, companyId);
    this.authz.assert(p, 'products.create', scope);
    await this.access.writableClass(company.classId);
    const category = await this.categoryFor(input.categoryId);
    const skus = this.allSkus(input.sku, input.variants);

    const ref = this.db.collection('products').doc();
    const doc = {
      tenantId: company.tenantId,
      classId: company.classId,
      companyId,
      storeId: companyId,
      mode: company.mode,
      status: 'DRAFT',
      listed: false,
      sku: input.sku,
      name: input.name,
      description: input.description ?? {},
      brand: input.brand ?? null,
      categoryId: category.id,
      categoryPath: [...category.path, category.id],
      restricted: category.restricted,
      requiresLot: category.requiresLot,
      unit: input.unit,
      currency: input.currency,
      retailPriceMinor: input.retailPriceMinor,
      wholesaleTiers: [...(input.wholesaleTiers ?? [])].sort((a, b) => a.minQty - b.minQty),
      moq: input.moq,
      samplePriceMinor: input.samplePriceMinor ?? null,
      countryOfOrigin: 'VN',
      originRegion: input.originRegion ?? null,
      hsCode: input.hsCode || null,
      weightGrams: input.weightGrams ?? null,
      dimensionsCm: input.dimensionsCm ?? null,
      leadTimeDays: input.leadTimeDays ?? null,
      productionCapacity: input.productionCapacity ?? null,
      certifications: input.certifications ?? [],
      allowedMarkets: input.allowedMarkets ?? (company.targetMarkets as string[]) ?? [],
      incoterms: input.incoterms ?? [],
      videoUrl: input.videoUrl || null,
      variants: input.variants ?? [],
      images: [],
      preorder: input.preorder ?? false,
      lowStockThreshold: input.lowStockThreshold ?? 10,
      stockAvailable: 0,
      keywords: keywordsFor({ ...input, categoryId: category.id }),
      simulated: company.mode === 'TRAINING',
      createdBy: p.uid,
      createdAt: serverNow(),
      updatedAt: serverNow(),
    };
    await this.db.runTransaction(async (tx) => {
      const keyRefs = skus.map((s) => this.db.collection('skuKeys').doc(skuKeyId(companyId, s)));
      const existing = await Promise.all(keyRefs.map((r) => tx.get(r)));
      const taken = existing.filter((e) => e.exists).map((e) => e.id.split(':')[1]);
      if (taken.length) throw Conflict(`SKU already used in this company: ${taken.join(', ')}`);
      keyRefs.forEach((r, i) =>
        tx.set(r, { companyId, productId: ref.id, sku: skus[i], createdAt: serverNow() }),
      );
      tx.set(ref, doc);
    });
    await this.audit.log({
      actorUid: p.uid,
      action: actor,
      targetType: 'product',
      targetId: ref.id,
      scope,
      details: { sku: input.sku },
    });
    return this.product(ref.id);
  }

  private allSkus(base: string, variants?: { sku: string }[]): string[] {
    const skus = [base, ...(variants ?? []).map((v) => v.sku)].map((s) => s.toUpperCase());
    if (new Set(skus).size !== skus.length)
      throw Invalid('Product and variant SKUs must all be different');
    return skus;
  }

  private async categoryFor(id: string) {
    const category = await this.catalog.getCategory(id).catch(() => null);
    if (!category || !category.active) throw Invalid(`Unknown category "${id}"`);
    return category;
  }

  /**
   * Content changes need DRAFT/REJECTED (they must be approved again); price changes need
   * pricing.manage and are allowed while listed; operational fields need products.update.
   */
  async update(p: AuthenticatedPrincipal, id: string, input: UpdateProductInput) {
    const { product, scope } = await this.load(p, id, 'company.read');
    await this.access.writableClass(product.classId);
    if (product.status === 'ARCHIVED') throw Conflict('Archived products cannot be changed');
    const keys = Object.keys(input).filter(
      (k) => input[k as keyof UpdateProductInput] !== undefined,
    );
    const priceKeys = keys.filter((k) => (PRICE_FIELDS as readonly string[]).includes(k));
    const contentKeys = keys.filter((k) => (CONTENT_FIELDS as readonly string[]).includes(k));
    const opKeys = keys.filter((k) => (OPERATIONAL_FIELDS as readonly string[]).includes(k));

    if (priceKeys.length) this.authz.assert(p, 'pricing.manage', scope);
    if (contentKeys.length || opKeys.length) this.authz.assert(p, 'products.update', scope);
    if (
      contentKeys.length &&
      !(PRODUCT_EDITABLE_STATUSES as readonly string[]).includes(product.status)
    ) {
      throw Conflict(
        `Product is ${product.status}: use "revise" to move it back to draft before changing its content`,
      );
    }

    const patch: Record<string, unknown> = {};
    for (const k of keys) patch[k] = input[k as keyof UpdateProductInput];
    if (patch.wholesaleTiers)
      patch.wholesaleTiers = [...(patch.wholesaleTiers as { minQty: number }[])].sort(
        (a, b) => a.minQty - b.minQty,
      );
    if (input.categoryId) {
      const c = await this.categoryFor(input.categoryId);
      Object.assign(patch, {
        categoryPath: [...c.path, c.id],
        restricted: c.restricted,
        requiresLot: c.requiresLot,
      });
    }
    const merged = { ...product, ...patch } as ProductDoc;
    patch.keywords = keywordsFor({ ...merged, brand: merged.brand as string | undefined });
    if (input.preorder !== undefined)
      patch.status = autoStockStatus(product.status, product.stockAvailable, input.preorder);

    await this.db.runTransaction(async (tx) => {
      if (input.variants) {
        const before = new Set(product.variants.map((v) => v.sku));
        const after = this.allSkus(product.sku, input.variants).slice(1);
        const added = after.filter((s) => !before.has(s));
        const removed = [...before].filter((s) => !after.includes(s));
        const addRefs = added.map((s) =>
          this.db.collection('skuKeys').doc(skuKeyId(product.companyId, s)),
        );
        const stockRefs = removed.map((s) =>
          this.db
            .collection('inventory')
            .where('companyId', '==', product.companyId)
            .where('sku', '==', s)
            .limit(1),
        );
        const [addSnaps, stockSnaps] = await Promise.all([
          Promise.all(addRefs.map((r) => tx.get(r))),
          Promise.all(stockRefs.map((q) => tx.get(q))),
        ]);
        const taken = addSnaps.filter((s) => s.exists).map((s) => s.id.split(':')[1]);
        if (taken.length) throw Conflict(`SKU already used in this company: ${taken.join(', ')}`);
        if (stockSnaps.some((s) => !s.empty))
          throw Conflict('A variant with inventory records cannot be removed');
        addRefs.forEach((r, i) =>
          tx.set(r, {
            companyId: product.companyId,
            productId: id,
            sku: added[i],
            createdAt: serverNow(),
          }),
        );
        removed.forEach((s) =>
          tx.delete(this.db.collection('skuKeys').doc(skuKeyId(product.companyId, s))),
        );
      }
      tx.update(this.db.collection('products').doc(id), {
        ...patch,
        updatedAt: serverNow(),
        updatedBy: p.uid,
      });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'product.updated',
      targetType: 'product',
      targetId: id,
      scope,
      details: { fields: keys },
    });
    return this.product(id);
  }

  async setCost(
    p: AuthenticatedPrincipal,
    id: string,
    input: { costPriceMinor: number; variantCosts?: Record<string, number> },
  ) {
    const { product, scope } = await this.load(p, id, 'pricing.manage');
    await this.access.writableClass(product.classId);
    const unknown = Object.keys(input.variantCosts ?? {}).filter(
      (s) => !product.variants.some((v) => v.sku === s),
    );
    if (unknown.length) throw Invalid(`Unknown variant SKU: ${unknown.join(', ')}`);
    await this.db
      .collection('productCosts')
      .doc(id)
      .set({
        companyId: product.companyId,
        tenantId: product.tenantId,
        classId: product.classId,
        currency: product.currency,
        costPriceMinor: input.costPriceMinor,
        variantCosts: input.variantCosts ?? {},
        updatedBy: p.uid,
        updatedAt: serverNow(),
      });
    await this.audit.log({
      actorUid: p.uid,
      action: 'product.cost_set',
      targetType: 'product',
      targetId: id,
      scope,
    });
    return (await this.db.collection('productCosts').doc(id).get()).data();
  }

  async duplicate(p: AuthenticatedPrincipal, id: string, sku: string) {
    const { product } = await this.load(p, id, 'products.create');
    const copy: CreateProductInput = {
      sku,
      name: {
        en: `${product.name.en} (copy)`,
        vi: product.name.vi ? `${product.name.vi} (bản sao)` : undefined,
      },
      description: product.description,
      brand: (product.brand as string | null) ?? undefined,
      categoryId: product.categoryId,
      unit: product.unit as CreateProductInput['unit'],
      currency: product.currency as CreateProductInput['currency'],
      retailPriceMinor: product.retailPriceMinor,
      wholesaleTiers: product.wholesaleTiers,
      moq: product.moq,
      samplePriceMinor: (product.samplePriceMinor as number | null) ?? null,
      certifications: product.certifications as string[],
      allowedMarkets: product.allowedMarkets as CreateProductInput['allowedMarkets'],
      incoterms: product.incoterms as CreateProductInput['incoterms'],
      leadTimeDays: (product.leadTimeDays as number | null) ?? undefined,
    };
    return this.create(p, product.companyId, copy, 'product.duplicated');
  }

  // ------------------------------------------------------------------ images
  async addImage(p: AuthenticatedPrincipal, id: string, contentBase64: string) {
    const { product, scope } = await this.load(p, id, 'products.update');
    await this.access.writableClass(product.classId);
    if (!(PRODUCT_EDITABLE_STATUSES as readonly string[]).includes(product.status))
      throw Conflict('Images can only change while the product is a draft');
    if (product.images.length >= PRODUCT_MAX_IMAGES)
      throw Conflict(`At most ${PRODUCT_MAX_IMAGES} images per product`);
    const buf = Buffer.from(contentBase64, 'base64');
    if (buf.byteLength === 0 || buf.byteLength > 2 * 1024 * 1024)
      throw Invalid('Image must be between 1 byte and 2 MB');
    const type = sniffImage(buf);
    if (!type) throw Invalid('Only PNG, JPEG or WebP images are allowed');
    const path = `public/products/${product.companyId}/${id}/${randomBytes(6).toString('hex')}.${type.ext}`;
    await this.firebase.bucket.file(path).save(buf, {
      contentType: type.contentType,
      resumable: false,
      metadata: { cacheControl: 'public, max-age=31536000, immutable' },
    });
    const image = { url: this.firebase.publicUrl(path), path };
    await this.db
      .collection('products')
      .doc(id)
      .update({ images: [...product.images, image], updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'product.image_added',
      targetType: 'product',
      targetId: id,
      scope,
    });
    return this.product(id);
  }

  async removeImage(p: AuthenticatedPrincipal, id: string, index: number) {
    const { product } = await this.load(p, id, 'products.update');
    await this.access.writableClass(product.classId);
    if (!(PRODUCT_EDITABLE_STATUSES as readonly string[]).includes(product.status))
      throw Conflict('Images can only change while the product is a draft');
    const img = product.images[index];
    if (!img) throw NotFound('Image');
    await this.db
      .collection('products')
      .doc(id)
      .update({ images: product.images.filter((_, i) => i !== index), updatedAt: serverNow() });
    await this.firebase.bucket
      .file(img.path)
      .delete()
      .catch(() => undefined);
    return this.product(id);
  }

  // ------------------------------------------------------------------ workflow
  private async transition(
    p: AuthenticatedPrincipal,
    id: string,
    to: ProductStatus,
    opts: {
      permission: Permission | Permission[];
      action: string;
      extra?: Record<string, unknown>;
      check?: (prod: ProductDoc, company: CompanyDoc) => void;
    },
  ) {
    const product = await this.product(id);
    const scope = this.scope(product);
    const perms = Array.isArray(opts.permission) ? opts.permission : [opts.permission];
    if (!perms.some((perm) => can(p, perm, scope))) throw Forbidden();
    await this.access.writableClass(product.classId);
    const company = await this.access.company(product.companyId);
    opts.check?.(product, company);
    const ref = this.db.collection('products').doc(id);
    let final: ProductStatus = to;
    await this.db.runTransaction(async (tx) => {
      const fresh = (await tx.get(ref)).data() as ProductDoc;
      if (to === 'PUBLISHED')
        final = autoStockStatus('PUBLISHED', fresh.stockAvailable, fresh.preorder);
      if (!canTransition(PRODUCT_TRANSITIONS, fresh.status, final))
        throw InvalidTransition(fresh.status, final);
      tx.update(ref, {
        status: final,
        listed: isListed(final),
        ...opts.extra,
        updatedAt: serverNow(),
      });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: opts.action,
      targetType: 'product',
      targetId: id,
      scope,
      details: {
        to: final,
        ...(opts.extra?.reviewComment ? { comment: opts.extra.reviewComment } : {}),
      },
    });
    return this.product(id);
  }

  submit(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'SUBMITTED', {
      permission: 'products.submit',
      action: 'product.submitted',
      extra: { submittedAt: serverNow(), submittedBy: p.uid, reviewComment: null },
      check: (prod) => {
        const missing: string[] = [];
        if ((prod.description.en ?? '').trim().length < MIN_DESCRIPTION)
          missing.push(`description.en (≥ ${MIN_DESCRIPTION} characters)`);
        if (!(prod.allowedMarkets as string[]).length) missing.push('allowedMarkets');
        if (prod.retailPriceMinor <= 0) missing.push('retailPriceMinor');
        if (missing.length) throw Invalid('Complete the product before submitting', { missing });
      },
    });
  }

  private reviewerCheck(p: AuthenticatedPrincipal) {
    return (prod: ProductDoc) => {
      if (p.memberships.some((m) => m.scopeType === 'COMPANY' && m.companyId === prod.companyId)) {
        throw Forbidden('Company members cannot review their own products');
      }
    };
  }

  startReview(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'UNDER_REVIEW', {
      permission: ['products.approve', 'products.moderate'],
      action: 'product.review_started',
      extra: { reviewerUid: p.uid },
      check: this.reviewerCheck(p),
    });
  }

  approve(p: AuthenticatedPrincipal, id: string, comment?: string) {
    return this.transition(p, id, 'APPROVED', {
      permission: ['products.approve', 'products.moderate'],
      action: 'product.approved',
      extra: { reviewComment: comment ?? null, reviewedBy: p.uid, reviewedAt: serverNow() },
      check: this.reviewerCheck(p),
    });
  }

  reject(p: AuthenticatedPrincipal, id: string, comment?: string) {
    return this.transition(p, id, 'REJECTED', {
      permission: ['products.approve', 'products.moderate'],
      action: 'product.rejected',
      extra: { reviewComment: comment ?? null, reviewedBy: p.uid, reviewedAt: serverNow() },
      check: this.reviewerCheck(p),
    });
  }

  publish(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'PUBLISHED', {
      permission: 'products.submit',
      action: 'product.published',
      extra: { publishedAt: serverNow() },
      check: (prod, company) => {
        if (company.status !== 'ACTIVE')
          throw Conflict('The company must be active (business plan approved) before selling');
        if (prod.status !== 'APPROVED') throw Conflict('Only approved products can be published');
      },
    });
  }

  unpublish(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'APPROVED', {
      permission: 'products.submit',
      action: 'product.unpublished',
      check: (prod) => {
        if (!(PRODUCT_LISTED_STATUSES as readonly string[]).includes(prod.status))
          throw Conflict('Product is not listed');
      },
    });
  }

  revise(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'DRAFT', {
      permission: 'products.update',
      action: 'product.revised',
    });
  }

  suspend(p: AuthenticatedPrincipal, id: string, comment?: string) {
    return this.transition(p, id, 'SUSPENDED', {
      permission: ['products.approve', 'products.moderate'],
      action: 'product.suspended',
      extra: { reviewComment: comment ?? null, reviewedBy: p.uid },
      check: this.reviewerCheck(p),
    });
  }

  reinstate(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'APPROVED', {
      permission: ['products.approve', 'products.moderate'],
      action: 'product.reinstated',
      check: this.reviewerCheck(p),
    });
  }

  archive(p: AuthenticatedPrincipal, id: string) {
    return this.transition(p, id, 'ARCHIVED', {
      permission: 'products.update',
      action: 'product.archived',
    });
  }
}
