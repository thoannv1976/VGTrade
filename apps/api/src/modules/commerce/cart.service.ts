import { Injectable } from '@nestjs/common';
import { convertViaBase, lineTotal, tierUnitPrice } from '@vgtrade/shared-utils';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { chunk, serverNow } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { FxService, type RateTable } from '../marketplace/fx.service.js';
import type { ProductDoc } from '../products/products.service.js';
import { marketAllows } from './shipping.js';

export interface CartItem {
  productId: string;
  sku: string;
  quantity: number;
}

export type LineIssue =
  'UNAVAILABLE' | 'OWN_COMPANY' | 'INSUFFICIENT_STOCK' | 'NOT_SHIPPED_TO_COUNTRY';

export interface PricedLine {
  productId: string;
  sku: string;
  quantity: number;
  companyId: string;
  name: { en: string; vi?: string };
  variant: Record<string, string> | null;
  image: string | null;
  unit: string;
  quoteCurrency: string;
  unitPriceMinor: number;
  lineTotalMinor: number;
  weightGrams: number;
  allowedMarkets: string[];
  issues: LineIssue[];
}

const MAX_LINES = 50;

/**
 * Buyer cart (spec 21). The client only sends product, SKU and quantity – every price is
 * recomputed on the server from the stored product (never trusted from the request).
 */
@Injectable()
export class CartService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly fx: FxService,
  ) {}

  private ref(uid: string) {
    return this.firebase.firestore.collection('carts').doc(uid);
  }

  private async items(uid: string): Promise<CartItem[]> {
    return ((await this.ref(uid).get()).get('items') as CartItem[] | undefined) ?? [];
  }

  /** Companies the buyer belongs to – buying from them would be self-dealing. */
  ownCompanies(p: AuthenticatedPrincipal): Set<string> {
    return new Set(
      p.memberships
        .filter((m) => m.scopeType === 'COMPANY' && m.companyId)
        .map((m) => m.companyId as string),
    );
  }

  /** Price every line from stored data and flag problems. */
  async price(
    p: AuthenticatedPrincipal,
    items: CartItem[],
    country?: string,
  ): Promise<PricedLine[]> {
    const db = this.firebase.firestore;
    const products = new Map<string, ProductDoc>();
    for (const part of chunk([...new Set(items.map((i) => i.productId))], 100)) {
      for (const s of await db.getAll(...part.map((id) => db.collection('products').doc(id))))
        if (s.exists) products.set(s.id, s.data() as ProductDoc);
    }
    const own = this.ownCompanies(p);
    return items.map((it) => {
      const x = products.get(it.productId);
      if (!x) {
        return {
          ...it,
          companyId: '',
          name: { en: it.sku },
          variant: null,
          image: null,
          unit: 'piece',
          quoteCurrency: 'USD',
          unitPriceMinor: 0,
          lineTotalMinor: 0,
          weightGrams: 0,
          allowedMarkets: [],
          issues: ['UNAVAILABLE'],
        };
      }
      const variant = x.variants.find((v) => v.sku === it.sku);
      const base = variant?.retailPriceMinor ?? x.retailPriceMinor;
      const unit = tierUnitPrice(it.quantity, base, x.wholesaleTiers);
      const issues: LineIssue[] = [];
      if (x.listed !== true) issues.push('UNAVAILABLE');
      if (own.has(x.companyId)) issues.push('OWN_COMPANY');
      if (!x.preorder && x.stockAvailable < it.quantity) issues.push('INSUFFICIENT_STOCK');
      if (country && !marketAllows((x.allowedMarkets as string[]) ?? [], country))
        issues.push('NOT_SHIPPED_TO_COUNTRY');
      return {
        ...it,
        companyId: x.companyId,
        name: x.name,
        variant: variant?.options ?? null,
        image: x.images[0]?.url ?? null,
        unit: x.unit as string,
        quoteCurrency: x.currency,
        unitPriceMinor: unit,
        lineTotalMinor: lineTotal(unit, it.quantity),
        weightGrams: ((x.weightGrams as number | null) ?? 500) * it.quantity,
        allowedMarkets: (x.allowedMarkets as string[]) ?? [],
        issues,
      };
    });
  }

  async view(p: AuthenticatedPrincipal, displayCurrency = 'USD', country?: string) {
    const [lines, fx] = await Promise.all([
      this.items(p.uid).then((i) => this.price(p, i, country)),
      this.fx.current(),
    ]);
    return this.summarize(lines, displayCurrency, fx);
  }

  summarize(lines: PricedLine[], displayCurrency: string, fx: RateTable) {
    const conv = (m: number, c: string) => convertViaBase(m, c, displayCurrency, fx.rates) ?? 0;
    const groups = new Map<string, PricedLine[]>();
    for (const l of lines) groups.set(l.companyId, [...(groups.get(l.companyId) ?? []), l]);
    return {
      displayCurrency,
      lines: lines.map((l) => ({
        ...l,
        display: {
          unitPriceMinor: conv(l.unitPriceMinor, l.quoteCurrency),
          lineTotalMinor: conv(l.lineTotalMinor, l.quoteCurrency),
        },
      })),
      sellers: [...groups.entries()].map(([companyId, ls]) => ({
        companyId,
        lineCount: ls.length,
        subtotalDisplayMinor: ls.reduce((s, l) => s + conv(l.lineTotalMinor, l.quoteCurrency), 0),
      })),
      subtotalDisplayMinor: lines.reduce((s, l) => s + conv(l.lineTotalMinor, l.quoteCurrency), 0),
      hasIssues: lines.some((l) => l.issues.length),
      fx: { updatedAt: fx.updatedAt, simulated: fx.simulated, source: fx.source },
    };
  }

  async add(
    p: AuthenticatedPrincipal,
    input: { productId: string; sku?: string; quantity: number },
  ) {
    const snap = await this.firebase.firestore.collection('products').doc(input.productId).get();
    if (!snap.exists || snap.get('listed') !== true) throw NotFound('Product');
    const x = snap.data() as ProductDoc;
    const sku = (input.sku ?? x.sku).toUpperCase();
    if (sku !== x.sku && !x.variants.some((v) => v.sku === sku))
      throw Invalid(`Unknown option ${sku} for this product`);
    if (this.ownCompanies(p).has(x.companyId))
      throw Conflict('You cannot buy from your own company');
    await this.firebase.firestore.runTransaction(async (tx) => {
      const cart = await tx.get(this.ref(p.uid));
      const items = ((cart.get('items') as CartItem[] | undefined) ?? []).slice();
      const existing = items.find((i) => i.productId === input.productId && i.sku === sku);
      if (existing) existing.quantity = Math.min(100_000, existing.quantity + input.quantity);
      else {
        if (items.length >= MAX_LINES) throw Conflict(`A cart holds at most ${MAX_LINES} lines`);
        items.push({ productId: input.productId, sku, quantity: input.quantity });
      }
      tx.set(this.ref(p.uid), { items, updatedAt: serverNow() });
    });
    return this.view(p);
  }

  async setQuantity(p: AuthenticatedPrincipal, productId: string, sku: string, quantity: number) {
    await this.firebase.firestore.runTransaction(async (tx) => {
      const cart = await tx.get(this.ref(p.uid));
      let items = ((cart.get('items') as CartItem[] | undefined) ?? []).slice();
      const line = items.find((i) => i.productId === productId && i.sku === sku.toUpperCase());
      if (!line) throw NotFound('Cart line');
      if (quantity === 0) items = items.filter((i) => i !== line);
      else line.quantity = quantity;
      tx.set(this.ref(p.uid), { items, updatedAt: serverNow() });
    });
    return this.view(p);
  }

  async clear(uid: string) {
    await this.ref(uid).set({ items: [], updatedAt: serverNow() });
  }

  async rawItems(uid: string) {
    return this.items(uid);
  }
}
