import { Body, Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CurrencySchema,
  ExchangeRatesSchema,
  MarketplaceSearchSchema,
  SupplierSearchSchema,
} from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { FxService } from './fx.service.js';
import { MarketplaceService } from './marketplace.service.js';

type P = AuthenticatedPrincipal;
const DisplayQuery = z.object({ currency: CurrencySchema.default('USD') });
const SuggestQuery = z.object({ q: z.string().trim().max(100).default('') });

/** Marketplace for signed-in users (training marketplace is not public on the Internet). */
@ApiTags('marketplace')
@ApiBearerAuth()
@Controller()
export class MarketplaceController {
  constructor(
    private readonly market: MarketplaceService,
    private readonly fx: FxService,
  ) {}

  @Get('public/home')
  home(@CurrentPrincipal() p: P, @Query() q: unknown) {
    return this.market.home(p, parse(DisplayQuery, q).currency);
  }

  @Get('public/products')
  search(@CurrentPrincipal() p: P, @Query() q: unknown) {
    return this.market.search(p, parse(MarketplaceSearchSchema, q));
  }

  @Get('public/products/:id')
  product(@CurrentPrincipal() p: P, @Param('id') id: string, @Query() q: unknown) {
    return this.market.product(p, id, parse(DisplayQuery, q).currency);
  }

  @Get('public/products/:id/similar')
  similar(@Param('id') id: string, @Query() q: unknown) {
    return this.market.similar(id, parse(DisplayQuery, q).currency);
  }

  @Get('public/suggest')
  suggest(@Query() q: unknown) {
    return this.market.suggest(parse(SuggestQuery, q).q);
  }

  @Get('public/suppliers')
  suppliers(@Query() q: unknown) {
    return this.market.suppliers(parse(SupplierSearchSchema, q));
  }

  @Get('public/exchange-rates')
  rates() {
    return this.fx.current();
  }

  @Put('admin/exchange-rates')
  @ZodApiBody(ExchangeRatesSchema)
  setRates(@CurrentPrincipal() p: P, @Body() body: unknown) {
    return this.fx.update(p, parse(ExchangeRatesSchema, body));
  }

  @Get('me/search-history')
  history(@CurrentPrincipal() p: P) {
    return this.market.history(p.uid);
  }

  @Delete('me/search-history')
  clearHistory(@CurrentPrincipal() p: P) {
    return this.market.clearHistory(p.uid);
  }
}
