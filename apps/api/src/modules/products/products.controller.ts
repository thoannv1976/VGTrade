import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  CreateProductSchema,
  ProductCostSchema,
  ProductImageSchema,
  ProductImportSchema,
  ProductListQuerySchema,
  ProductReviewSchema,
  SkuSchema,
  UpdateProductSchema,
} from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { ProductsCsvService } from './products-csv.service.js';
import { ProductsService } from './products.service.js';

type P = AuthenticatedPrincipal;
const DuplicateSchema = z.object({ sku: SkuSchema });
const QueueQuery = z.object({
  status: z
    .enum(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'SUSPENDED', 'REJECTED'])
    .default('SUBMITTED'),
});

@ApiTags('products')
@ApiBearerAuth()
@Controller()
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly csv: ProductsCsvService,
  ) {}

  @Get('companies/:companyId/products')
  list(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Query() q: unknown) {
    return this.products.list(p, companyId, parse(ProductListQuerySchema, q));
  }

  @Post('companies/:companyId/products')
  @ZodApiBody(CreateProductSchema)
  create(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Body() body: unknown) {
    return this.products.create(p, companyId, parse(CreateProductSchema, body));
  }

  @Post('companies/:companyId/products/import')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodApiBody(ProductImportSchema)
  import(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Body() body: unknown) {
    const { fileName, contentBase64, dryRun } = parse(ProductImportSchema, body);
    return this.csv.import(p, companyId, fileName, contentBase64, dryRun);
  }

  @Get('companies/:companyId/products/export.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="products.csv"')
  export(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.csv.export(p, companyId);
  }

  @Get('classes/:classId/products')
  queue(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Query() q: unknown) {
    return this.products.reviewQueue(p, classId, parse(QueueQuery, q).status);
  }

  @Get('products/:id')
  detail(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.detail(p, id);
  }

  @Patch('products/:id')
  @ZodApiBody(UpdateProductSchema)
  update(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.update(p, id, parse(UpdateProductSchema, body));
  }

  @Put('products/:id/cost')
  @ZodApiBody(ProductCostSchema)
  cost(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.setCost(p, id, parse(ProductCostSchema, body));
  }

  @Post('products/:id/duplicate')
  @ZodApiBody(DuplicateSchema)
  duplicate(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.duplicate(p, id, parse(DuplicateSchema, body).sku);
  }

  @Post('products/:id/images')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ZodApiBody(ProductImageSchema)
  addImage(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.addImage(p, id, parse(ProductImageSchema, body).contentBase64);
  }

  @Delete('products/:id/images/:index')
  removeImage(
    @CurrentPrincipal() p: P,
    @Param('id') id: string,
    @Param('index', ParseIntPipe) index: number,
  ) {
    return this.products.removeImage(p, id, index);
  }

  @Post('products/:id/submit')
  submit(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.submit(p, id);
  }

  @Post('products/:id/review')
  review(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.startReview(p, id);
  }

  @Post('products/:id/approve')
  @ZodApiBody(ProductReviewSchema)
  approve(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.approve(p, id, parse(ProductReviewSchema, body ?? {}).comment);
  }

  @Post('products/:id/reject')
  @ZodApiBody(ProductReviewSchema)
  reject(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.reject(p, id, parse(ProductReviewSchema, body ?? {}).comment);
  }

  @Post('products/:id/publish')
  publish(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.publish(p, id);
  }

  @Post('products/:id/unpublish')
  unpublish(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.unpublish(p, id);
  }

  @Post('products/:id/revise')
  revise(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.revise(p, id);
  }

  @Post('products/:id/suspend')
  @ZodApiBody(ProductReviewSchema)
  suspend(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.products.suspend(p, id, parse(ProductReviewSchema, body ?? {}).comment);
  }

  @Post('products/:id/reinstate')
  reinstate(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.reinstate(p, id);
  }

  @Post('products/:id/archive')
  archive(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.products.archive(p, id);
  }
}
