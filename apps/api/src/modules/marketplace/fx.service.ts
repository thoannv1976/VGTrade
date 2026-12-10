import { Inject, Injectable } from '@nestjs/common';
import { CURRENCIES } from '@vgtrade/types';
import { RATE_SCALE } from '@vgtrade/shared-utils';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Invalid } from '../../common/errors.js';
import { serverNow, serialize } from '../../common/firestore.js';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';

/** Simulated reference rates (units per 1 USD) used until an administrator sets real ones. */
export const DEFAULT_RATES: Record<string, string> = {
  USD: '1',
  EUR: '0.92',
  JPY: '150',
  KRW: '1380',
  CNY: '7.2',
  GBP: '0.79',
  AUD: '1.52',
  SGD: '1.34',
  THB: '35.5',
  CAD: '1.37',
  AED: '3.6725',
  VND: '25400',
};

export interface RateTable {
  base: 'USD';
  rates: Record<string, number>; // scaled by 1e6
  source: string;
  updatedAt: string | null;
  simulated: boolean;
}

function scale(decimal: string): number {
  const [whole = '0', frac = ''] = decimal.split('.');
  return Number(whole) * RATE_SCALE + Number(frac.padEnd(6, '0').slice(0, 6));
}

/** Exchange-rate table (AD26). Every price shown in another currency says which rate was used. */
@Injectable()
export class FxService {
  private cache?: { at: number; table: RateTable };

  constructor(
    private readonly firebase: FirebaseService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async current(): Promise<RateTable> {
    if (this.cache && Date.now() - this.cache.at < this.env.SEARCH_CACHE_TTL_MS)
      return this.cache.table;
    const snap = await this.firebase.firestore.collection('exchangeRates').doc('current').get();
    const table: RateTable = snap.exists
      ? (serialize(snap.data()) as RateTable)
      : {
          base: 'USD',
          rates: Object.fromEntries(Object.entries(DEFAULT_RATES).map(([c, v]) => [c, scale(v)])),
          source: 'VGTrade default reference rates (simulated)',
          updatedAt: null,
          simulated: true,
        };
    this.cache = { at: Date.now(), table };
    return table;
  }

  async update(
    p: AuthenticatedPrincipal,
    input: { rates: Record<string, string>; source: string },
  ) {
    this.authz.assert(p, 'catalog.manage', {});
    const current = await this.current();
    const rates: Record<string, number> = { ...current.rates };
    for (const [c, v] of Object.entries(input.rates)) {
      if (!(CURRENCIES as readonly string[]).includes(c))
        throw Invalid(`Unsupported currency ${c}`);
      if (c === 'USD' && v !== '1' && v !== '1.0')
        throw Invalid('USD is the base currency and must stay 1');
      const scaled = scale(v);
      if (scaled <= 0) throw Invalid(`Rate for ${c} must be positive`);
      rates[c] = scaled;
    }
    rates.USD = RATE_SCALE;
    const doc = {
      base: 'USD',
      rates,
      source: input.source,
      simulated: this.env.APP_MODE === 'TRAINING',
      updatedBy: p.uid,
      updatedAt: serverNow(),
    };
    const db = this.firebase.firestore;
    await db.collection('exchangeRates').doc('current').set(doc);
    await db.collection('exchangeRateHistory').add(doc); // each transaction later stores the rate it used
    this.cache = undefined;
    await this.audit.log({
      actorUid: p.uid,
      action: 'fx.rates_updated',
      targetType: 'exchangeRates',
      targetId: 'current',
      details: { currencies: Object.keys(input.rates) },
    });
    return this.current();
  }
}
