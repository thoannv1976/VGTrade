import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CreateCategorySchema,
  UpdateCategorySchema,
  UpsertMarketSchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { CatalogService } from './catalog.service.js';

@ApiTags('catalog')
@ApiBearerAuth()
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  categories(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return this.catalog.listCategories(p);
  }

  @Post('categories')
  @ZodApiBody(CreateCategorySchema)
  createCategory(@CurrentPrincipal() p: AuthenticatedPrincipal, @Body() body: unknown) {
    return this.catalog.createCategory(p, parse(CreateCategorySchema, body));
  }

  @Patch('categories/:id')
  @ZodApiBody(UpdateCategorySchema)
  updateCategory(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.updateCategory(p, id, parse(UpdateCategorySchema, body));
  }

  @Get('markets')
  markets() {
    return this.catalog.listMarkets();
  }

  @Put('markets/:code')
  @ZodApiBody(UpsertMarketSchema)
  upsertMarket(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return this.catalog.upsertMarket(p, code, parse(UpsertMarketSchema, body));
  }

  @Post('admin/catalog/bootstrap')
  bootstrap(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return this.catalog.bootstrap(p);
  }
}
