import { Inject, Injectable } from '@nestjs/common';
import { convertViaBase, editDistance, searchTokens, toMinor } from '@vgtrade/shared-utils';
import type { MarketplaceSearch } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { NotFound } from '../../common/errors.js';
import { chunk, serialize, serverNow } from '../../common/firestore.js';
import { TtlCache } from '../../common/ttl-cache.js';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import type { ProductDoc } from '../products/products.service.js';
import { FxService, type RateTable } from './fx.service.js';

/** Max candidates fetched from Firestore per search before in-memory filtering (MVP search). */
const SCAN_LIMIT = 500;
const HOME_MARKETS = ['US', 'JP', 'EU', 'SG'];

type Snap = FirebaseFirestore.QueryDocumentSnapshot;
interface Supplier {
  id: string;
  name: string;
  nameVi: string | null;
  slug: string | null;
  logoUrl: string | null;
  industry: string | null;
  targetMarkets: string[];
  verificationStatus: string;
}

/** Public-facing product fields only – never cost, creators or internal scope data. */
export function publicProduct(id: string, x: ProductDoc) {
  const prices = [
    x.retailPriceMinor,
    ...x.wholesaleTiers.map((t) => t.unitPriceMinor),
    ...x.variants.map((v) => v.retailPriceMinor ?? x.retailPriceMinor),
  ];
  return serialize({
    id,
    sku: x.sku,
    name: x.name,
    description: x.description,
    brand: x.brand ?? null,
    categoryId: x.categoryId,
    categoryPath: x.categoryPath,
    unit: x.unit,
    currency: x.currency,
    retailPriceMinor: x.retailPriceMinor,
    wholesaleTiers: x.wholesaleTiers,
    moq: x.moq,
    samplePriceMinor: (x.samplePriceMinor as number | null | undefined) ?? null,
    minPriceMinor: Math.min(...prices),
    maxPriceMinor: Math.max(...prices),
    countryOfOrigin: x.countryOfOrigin ?? 'VN',
    originRegion: x.originRegion ?? null,
    hsCode: x.hsCode ?? null,
    weightGrams: x.weightGrams ?? null,
    dimensionsCm: x.dimensionsCm ?? null,
    leadTimeDays: x.leadTimeDays ?? null,
    productionCapacity: x.productionCapacity ?? null,
    certifications: (x.certifications as string[] | undefined) ?? [],
    allowedMarkets: (x.allowedMarkets as string[] | undefined) ?? [],
    incoterms: (x.incoterms as string[] | undefined) ?? [],
    videoUrl: x.videoUrl ?? null,
    variants: x.variants.map((v) => ({
      sku: v.sku,
      options: v.options,
      retailPriceMinor: v.retailPriceMinor ?? null,
    })),
    images: x.images.map((i) => i.url),
    ratingCount: (x.ratingCount as number | undefined) ?? 0,
    ratingAvg: x.ratingCount
      ? Math.round(((x.ratingSum as number) / (x.ratingCount as number)) * 10) / 10
      : null,
    availability: x.preorder ? 'PREORDER' : x.stockAvailable > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK',
    status: x.status,
    restricted: x.restricted,
    companyId: x.companyId,
    mode: x.mode,
    simulated: Boolean(x.simulated),
    publishedAt: x.publishedAt ?? null,
  });
}

/**
 * Marketplace reads (spec 13–16) for signed-in users – the training marketplace is not public on
 * the Internet. Search is Firestore + in-memory ranking for the MVP; a dedicated engine
 * (Typesense/Algolia) replaces it in V2 behind the same endpoint.
 */
@Injectable()
export class MarketplaceService {
  private readonly shared: TtlCache<unknown>;
  private vocab?: { at: number; terms: string[]; names: { id: string; en: string; vi?: string }[] };

  constructor(
    private readonly firebase: FirebaseService,
    private readonly fx: FxService,
    private readonly catalog: CatalogService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {
    this.shared = new TtlCache(env.SEARCH_CACHE_TTL_MS);
  }

  private get db() {
    return this.firebase.firestore;
  }

  private listed() {
    return this.db.collection('products').where('listed', '==', true);
  }

  // ------------------------------------------------------------------ suppliers
  private async suppliersFor(companyIds: string[]): Promise<Map<string, Supplier>> {
    const out = new Map<string, Supplier>();
    for (const part of chunk([...new Set(companyIds)], 100)) {
      const [companies, stores] = await Promise.all([
        this.db.getAll(...part.map((id) => this.db.collection('companies').doc(id))),
        this.db.getAll(...part.map((id) => this.db.collection('stores').doc(id))),
      ]);
      companies.forEach((c, i) => {
        if (!c.exists) return;
        const store = stores[i];
        out.set(c.id, {
          id: c.id,
          name: c.get('name') as string,
          nameVi: (c.get('nameVi') as string | undefined) ?? null,
          slug: store?.get('status') === 'PUBLISHED' ? (store.get('slug') as string) : null,
          logoUrl: (c.get('logoUrl') as string | undefined) ?? null,
          industry: (c.get('industry') as string | null) ?? null,
          targetMarkets: (c.get('targetMarkets') as string[]) ?? [],
          verificationStatus: c.get('verificationStatus') as string,
        });
      });
    }
    return out;
  }

  private card(
    id: string,
    x: ProductDoc,
    supplier: Supplier | undefined,
    display: string,
    fx: RateTable,
  ) {
    const p = publicProduct(id, x);
    return {
      id,
      sku: p.sku,
      name: p.name,
      image: p.images[0] ?? null,
      categoryId: p.categoryId,
      currency: p.currency,
      minPriceMinor: p.minPriceMinor,
      maxPriceMinor: p.maxPriceMinor,
      display: {
        currency: display,
        minPriceMinor: convertViaBase(p.minPriceMinor, p.currency, display, fx.rates),
        maxPriceMinor: convertViaBase(p.maxPriceMinor, p.currency, display, fx.rates),
      },
      moq: p.moq,
      unit: p.unit,
      availability: p.availability,
      allowedMarkets: p.allowedMarkets,
      certified: p.certifications.length > 0,
      supplier: supplier ? { id: supplier.id, name: supplier.name, slug: supplier.slug } : null,
    };
  }

  /** Public cards of listed products by id (sponsored placements). */
  async cards(ids: string[], display: string) {
    const docs = (
      await this.db.getAll(...ids.map((id) => this.db.collection('products').doc(id)))
    ).filter((d) => d.get('listed') === true);
    const [fx, suppliers] = await Promise.all([
      this.fx.current(),
      this.suppliersFor(docs.map((d) => d.get('companyId') as string)),
    ]);
    return new Map(
      docs.map((d) => {
        const x = d.data() as ProductDoc;
        return [d.id, this.card(d.id, x, suppliers.get(x.companyId), display, fx)] as const;
      }),
    );
  }

  // ------------------------------------------------------------------ vocabulary (suggest / did-you-mean)
  private async vocabulary() {
    if (this.vocab && Date.now() - this.vocab.at < this.env.SEARCH_CACHE_TTL_MS) return this.vocab;
    const snap = await this.listed().select('keywords', 'name').limit(3000).get();
    const terms = new Set<string>();
    const names: { id: string; en: string; vi?: string }[] = [];
    for (const d of snap.docs) {
      for (const k of (d.get('keywords') as string[]) ?? [])
        if (/^[a-z]{3,}$/.test(k)) terms.add(k);
      const n = d.get('name') as { en: string; vi?: string };
      names.push({ id: d.id, en: n.en, vi: n.vi });
    }
    for (const c of await this.catalog.activeCategories()) {
      for (const tok of searchTokens(`${c.name.en} ${c.name.vi ?? ''}`))
        if (tok.length >= 3) terms.add(tok);
    }
    this.vocab = { at: Date.now(), terms: [...terms].sort(), names };
    return this.vocab;
  }

  async suggest(q: string) {
    const tokens = searchTokens(q);
    const last = tokens[tokens.length - 1] ?? '';
    if (!last) return { terms: [], products: [] };
    const v = await this.vocabulary();
    const norm = (s: string) => searchTokens(s).join(' ');
    const needle = tokens.join(' ');
    return {
      terms: v.terms.filter((t) => t.startsWith(last) && t !== last).slice(0, 6),
      products: v.names
        .filter((n) => norm(n.en).includes(needle) || (n.vi && norm(n.vi).includes(needle)))
        .slice(0, 6),
    };
  }

  private async didYouMean(tokens: string[]): Promise<string | null> {
    const v = await this.vocabulary();
    let changed = false;
    const fixed = tokens.map((tok) => {
      if (tok.length < 4 || v.terms.includes(tok)) return tok;
      let best: string | null = null;
      let bestD = 3;
      for (const term of v.terms) {
        const d = editDistance(tok, term);
        if (d < bestD) {
          best = term;
          bestD = d;
        }
      }
      if (best && bestD <= 2) {
        changed = true;
        return best;
      }
      return tok;
    });
    return changed ? fixed.join(' ') : null;
  }

  // ------------------------------------------------------------------ search
  /** Results are the same for everybody, so they are shared for a few seconds per instance. */
  async search(p: AuthenticatedPrincipal, s: MarketplaceSearch) {
    const [result] = await Promise.all([
      this.shared.get(`search:${JSON.stringify(s)}`, () => this.runSearch(s)),
      s.q ? this.recordSearch(p.uid, s.q) : null,
    ]);
    return result as Awaited<ReturnType<MarketplaceService['runSearch']>>;
  }

  private async runSearch(s: MarketplaceSearch) {
    const fx = await this.fx.current();
    const tokens = s.q ? searchTokens(s.q).slice(0, 10) : [];
    let query: FirebaseFirestore.Query = this.listed();
    if (tokens.length) query = query.where('keywords', 'array-contains-any', tokens);
    else if (s.category) query = query.where('categoryPath', 'array-contains', s.category);
    else if (s.market) query = query.where('allowedMarkets', 'array-contains', s.market);
    const snap = await query.limit(SCAN_LIMIT).get();

    const toUsd = (minor: number, cur: string) =>
      convertViaBase(minor, cur, 'USD', fx.rates) ?? minor;
    const bound = (v?: string) =>
      v ? convertViaBase(toMinor(v, s.currency), s.currency, 'USD', fx.rates) : null;
    const minUsd = bound(s.minPrice);
    const maxUsd = bound(s.maxPrice);

    let rows = snap.docs.map((d: Snap) => ({ id: d.id, x: d.data() as ProductDoc }));
    rows = rows.filter(({ x }) => {
      const prices = [x.retailPriceMinor, ...x.wholesaleTiers.map((t) => t.unitPriceMinor)];
      const lowUsd = toUsd(Math.min(...prices), x.currency);
      const highUsd = toUsd(Math.max(...prices), x.currency);
      if (s.category && !x.categoryPath.includes(s.category)) return false;
      if (s.market && !(x.allowedMarkets as string[]).includes(s.market)) return false;
      if (minUsd !== null && highUsd < minUsd) return false;
      if (maxUsd !== null && lowUsd > maxUsd) return false;
      if (s.moqMax && x.moq > s.moqMax) return false;
      if (s.certified === 'true' && !(x.certifications as string[]).length) return false;
      if (s.inStock === 'true' && !(x.preorder || x.stockAvailable > 0)) return false;
      return true;
    });

    const suppliers = await this.suppliersFor(rows.map((r) => r.x.companyId));
    if (s.supplier) {
      const needle = searchTokens(s.supplier).join(' ');
      rows = rows.filter(({ x }) =>
        searchTokens(suppliers.get(x.companyId)?.name ?? '')
          .join(' ')
          .includes(needle),
      );
    }

    const phrase = tokens.join(' ');
    const score = (x: ProductDoc) => {
      const kw = new Set(x.keywords);
      let sc = tokens.filter((t) => kw.has(t)).length * 10;
      if (phrase && searchTokens(x.name.en).join(' ').includes(phrase)) sc += 20;
      if (phrase && x.name.vi && searchTokens(x.name.vi).join(' ').includes(phrase)) sc += 20;
      if (x.sku.toLowerCase() === s.q?.toLowerCase()) sc += 50;
      return sc;
    };
    const lowUsd = (x: ProductDoc) =>
      toUsd(
        Math.min(x.retailPriceMinor, ...x.wholesaleTiers.map((t) => t.unitPriceMinor)),
        x.currency,
      );
    const published = (x: ProductDoc) => String(serialize(x.publishedAt) ?? '');
    rows.sort((a, b) => {
      switch (s.sort) {
        case 'price_asc':
          return lowUsd(a.x) - lowUsd(b.x);
        case 'price_desc':
          return lowUsd(b.x) - lowUsd(a.x);
        case 'newest':
          return published(b.x).localeCompare(published(a.x));
        default:
          return score(b.x) - score(a.x) || published(b.x).localeCompare(published(a.x));
      }
    });

    const facets = {
      categories: count(rows.map((r) => r.x.categoryPath[0] ?? r.x.categoryId)),
      markets: count(rows.flatMap((r) => r.x.allowedMarkets as string[])),
    };
    const page = rows.slice(s.offset, s.offset + s.limit);
    return {
      total: rows.length,
      truncated: snap.size >= SCAN_LIMIT,
      offset: s.offset,
      nextOffset: s.offset + s.limit < rows.length ? s.offset + s.limit : null,
      items: page.map((r) => this.card(r.id, r.x, suppliers.get(r.x.companyId), s.currency, fx)),
      facets,
      didYouMean: rows.length === 0 && tokens.length ? await this.didYouMean(tokens) : null,
      fx: { base: fx.base, updatedAt: fx.updatedAt, simulated: fx.simulated, source: fx.source },
    };
  }

  // ------------------------------------------------------------------ detail / similar / home
  async product(p: AuthenticatedPrincipal, id: string, display = 'USD') {
    const snap = await this.db.collection('products').doc(id).get();
    if (!snap.exists || snap.get('listed') !== true) throw NotFound('Product');
    const x = snap.data() as ProductDoc;
    const [fx, suppliers, category] = await Promise.all([
      this.fx.current(),
      this.suppliersFor([x.companyId]),
      this.catalog.getCategory(x.categoryId).catch(() => null),
    ]);
    const supplier = suppliers.get(x.companyId) ?? null;
    const product = publicProduct(id, x);
    return {
      product,
      category: category ? { id: category.id, name: category.name, path: category.path } : null,
      supplier,
      display: {
        currency: display,
        retailPriceMinor: convertViaBase(
          product.retailPriceMinor,
          product.currency,
          display,
          fx.rates,
        ),
        samplePriceMinor:
          product.samplePriceMinor === null
            ? null
            : convertViaBase(product.samplePriceMinor, product.currency, display, fx.rates),
        tiers: product.wholesaleTiers.map((t) => ({
          minQty: t.minQty,
          unitPriceMinor: convertViaBase(t.unitPriceMinor, product.currency, display, fx.rates),
        })),
      },
      fx: { updatedAt: fx.updatedAt, simulated: fx.simulated, source: fx.source },
    };
  }

  async similar(id: string, display = 'USD') {
    const snap = await this.db.collection('products').doc(id).get();
    if (!snap.exists || snap.get('listed') !== true) throw NotFound('Product');
    const x = snap.data() as ProductDoc;
    const parent = x.categoryPath[x.categoryPath.length - 2];
    let docs = (
      await this.listed().where('categoryId', '==', x.categoryId).limit(12).get()
    ).docs.filter((d) => d.id !== id);
    if (docs.length < 4 && parent) {
      const more = (
        await this.listed().where('categoryPath', 'array-contains', parent).limit(12).get()
      ).docs;
      docs = [...docs, ...more.filter((d) => d.id !== id && !docs.some((e) => e.id === d.id))];
    }
    docs = docs.slice(0, 8);
    const [fx, suppliers] = await Promise.all([
      this.fx.current(),
      this.suppliersFor(docs.map((d) => d.get('companyId') as string)),
    ]);
    return docs.map((d) =>
      this.card(
        d.id,
        d.data() as ProductDoc,
        suppliers.get(d.get('companyId') as string),
        display,
        fx,
      ),
    );
  }

  async home(p: AuthenticatedPrincipal, display = 'USD') {
    const [shelves, categories] = await Promise.all([
      this.shared.get(`home:${display}`, () => this.shelves(display)),
      this.catalog.listCategories(p),
    ]);
    return {
      categories: categories.filter((c) => c.parentId === null),
      ...(shelves as Awaited<ReturnType<MarketplaceService['shelves']>>),
    };
  }

  private async shelves(display: string) {
    const fx = await this.fx.current();
    const [latest, byMarketSnaps, suppliers] = await Promise.all([
      this.listed().orderBy('publishedAt', 'desc').limit(12).get(),
      Promise.all(
        HOME_MARKETS.map((m) =>
          this.listed().where('allowedMarkets', 'array-contains', m).limit(4).get(),
        ),
      ),
      this.suppliers({ limit: 8, offset: 0 }),
    ]);
    const all = [...latest.docs, ...byMarketSnaps.flatMap((s) => s.docs)];
    const supplierMap = await this.suppliersFor(all.map((d) => d.get('companyId') as string));
    const cards = (docs: Snap[]) =>
      docs.map((d) =>
        this.card(
          d.id,
          d.data() as ProductDoc,
          supplierMap.get(d.get('companyId') as string),
          display,
          fx,
        ),
      );
    return {
      featured: cards(latest.docs),
      byMarket: Object.fromEntries(HOME_MARKETS.map((m, i) => [m, cards(byMarketSnaps[i]!.docs)])),
      suppliers: suppliers.items,
      fx: { updatedAt: fx.updatedAt, simulated: fx.simulated },
    };
  }

  /** Active companies with a published store (spec: Suppliers / Top Suppliers). */
  async suppliers(s: {
    q?: string;
    industry?: string;
    market?: string;
    limit: number;
    offset: number;
  }) {
    let q: FirebaseFirestore.Query = this.db
      .collection('stores')
      .where('status', '==', 'PUBLISHED');
    q = q.limit(SCAN_LIMIT);
    const stores = await q.get();
    const map = await this.suppliersFor(stores.docs.map((d) => d.id));
    let rows = [...map.values()].filter((x) => x.slug);
    const companies = new Map<string, string>();
    for (const part of chunk(
      rows.map((r) => r.id),
      100,
    )) {
      for (const c of await this.db.getAll(
        ...part.map((id) => this.db.collection('companies').doc(id)),
      ))
        companies.set(c.id, c.get('status') as string);
    }
    rows = rows.filter((r) => companies.get(r.id) === 'ACTIVE');
    if (s.industry) rows = rows.filter((r) => r.industry === s.industry);
    if (s.market) rows = rows.filter((r) => r.targetMarkets.includes(s.market!));
    if (s.q) {
      const needle = searchTokens(s.q).join(' ');
      rows = rows.filter((r) =>
        searchTokens(`${r.name} ${r.nameVi ?? ''}`)
          .join(' ')
          .includes(needle),
      );
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const page = rows.slice(s.offset, s.offset + s.limit);
    const counts = await Promise.all(
      page.map((r) => this.listed().where('companyId', '==', r.id).count().get()),
    );
    return {
      total: rows.length,
      nextOffset: s.offset + s.limit < rows.length ? s.offset + s.limit : null,
      items: page.map((r, i) => ({ ...r, productCount: counts[i]!.data().count })),
    };
  }

  // ------------------------------------------------------------------ search history
  private async recordSearch(uid: string, q: string) {
    const ref = this.db.collection('searchHistory').doc(uid);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = ((snap.get('queries') as { q: string; at: string }[] | undefined) ?? []).filter(
        (e) => e.q.toLowerCase() !== q.toLowerCase(),
      );
      tx.set(ref, {
        queries: [{ q, at: new Date().toISOString() }, ...prev].slice(0, 20),
        updatedAt: serverNow(),
      });
    });
  }

  async history(uid: string) {
    const snap = await this.db.collection('searchHistory').doc(uid).get();
    return (snap.get('queries') as { q: string; at: string }[] | undefined) ?? [];
  }

  async clearHistory(uid: string) {
    await this.db
      .collection('searchHistory')
      .doc(uid)
      .set({ queries: [], updatedAt: FieldValue.serverTimestamp() });
    return { ok: true };
  }
}

function count(values: string[]): { key: string; count: number }[] {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].map(([key, n]) => ({ key, count: n })).sort((a, b) => b.count - a.count);
}
