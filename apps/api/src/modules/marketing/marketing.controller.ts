import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AdCampaignSchema,
  AdCampaignStatusSchema,
  AdServeQuerySchema,
  IdSchema,
  VoucherSchema,
  VoucherStatusSchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { AdsService } from './ads.service.js';
import { VouchersService } from './vouchers.service.js';

type P = AuthenticatedPrincipal;
const id = (v: string) => parse(IdSchema, v);

@ApiTags('marketing')
@ApiBearerAuth()
@Controller()
export class MarketingController {
  constructor(
    private readonly vouchers: VouchersService,
    private readonly ads: AdsService,
  ) {}

  @Get('companies/:companyId/vouchers')
  listVouchers(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.vouchers.list(p, id(companyId));
  }

  @Post('companies/:companyId/vouchers')
  @ZodApiBody(VoucherSchema)
  createVoucher(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return this.vouchers.create(p, id(companyId), parse(VoucherSchema, body));
  }

  @Put('vouchers/:id/status')
  @ZodApiBody(VoucherStatusSchema)
  voucherStatus(@CurrentPrincipal() p: P, @Param('id') vid: string, @Body() body: unknown) {
    return this.vouchers.setStatus(p, id(vid), parse(VoucherStatusSchema, body).status);
  }

  @Get('companies/:companyId/ad-campaigns')
  listAds(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.ads.list(p, id(companyId));
  }

  @Post('companies/:companyId/ad-campaigns')
  @ZodApiBody(AdCampaignSchema)
  createAd(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Body() body: unknown) {
    return this.ads.create(p, id(companyId), parse(AdCampaignSchema, body));
  }

  @Put('ad-campaigns/:id/status')
  @ZodApiBody(AdCampaignStatusSchema)
  adStatus(@CurrentPrincipal() p: P, @Param('id') aid: string, @Body() body: unknown) {
    return this.ads.setStatus(p, id(aid), parse(AdCampaignStatusSchema, body).status);
  }

  @Get('public/sponsored')
  serve(@CurrentPrincipal() p: P, @Query() q: unknown) {
    return this.ads.serve(p, parse(AdServeQuerySchema, q));
  }

  @Post('public/sponsored/:token/click')
  click(@CurrentPrincipal() p: P, @Param('token') token: string) {
    return this.ads.click(p, id(token));
  }
}
