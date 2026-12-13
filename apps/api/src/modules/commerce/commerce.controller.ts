import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AddCartItemSchema,
  CancelOrderSchema,
  CheckoutSchema,
  CurrencySchema,
  OrderListQuerySchema,
  RefundSchema,
  ReturnRequestSchema,
  ReviewSchema,
  ShipOrderSchema,
  ShippingQuoteSchema,
  SimulatePaymentSchema,
  UpdateCartItemSchema,
} from '@vgtrade/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal, Public } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { CartService } from './cart.service.js';
import { OrdersService } from './orders.service.js';
import { PaymentsService } from './payments.service.js';

type P = AuthenticatedPrincipal;
const CartQuery = z.object({
  currency: CurrencySchema.default('USD'),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

@ApiTags('cart')
@ApiBearerAuth()
@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  view(@CurrentPrincipal() p: P, @Query() q: unknown) {
    const { currency, country } = parse(CartQuery, q);
    return this.cart.view(p, currency, country);
  }

  @Post('items')
  @ZodApiBody(AddCartItemSchema)
  add(@CurrentPrincipal() p: P, @Body() body: unknown) {
    return this.cart.add(p, parse(AddCartItemSchema, body));
  }

  @Patch('items/:productId/:sku')
  @ZodApiBody(UpdateCartItemSchema)
  update(
    @CurrentPrincipal() p: P,
    @Param('productId') productId: string,
    @Param('sku') sku: string,
    @Body() body: unknown,
  ) {
    return this.cart.setQuantity(p, productId, sku, parse(UpdateCartItemSchema, body).quantity);
  }

  @Delete('items/:productId/:sku')
  remove(
    @CurrentPrincipal() p: P,
    @Param('productId') productId: string,
    @Param('sku') sku: string,
  ) {
    return this.cart.setQuantity(p, productId, sku, 0);
  }
}

@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
  ) {}

  @Get('checkout/quote')
  quote(@CurrentPrincipal() p: P, @Query() q: unknown) {
    const { country, shippingMethod, paymentCurrency, vouchers } = parse(ShippingQuoteSchema, q);
    return this.orders.quote(p, country, shippingMethod, paymentCurrency, vouchers);
  }

  @Post('checkout')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ZodApiBody(CheckoutSchema)
  checkout(
    @CurrentPrincipal() p: P,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.orders.checkout(p, parse(CheckoutSchema, body), key);
  }

  @Get('checkouts/:groupId')
  group(@CurrentPrincipal() p: P, @Param('groupId') id: string) {
    return this.orders.group(p, id);
  }

  @Post('checkouts/:groupId/cancel')
  cancelCheckout(@CurrentPrincipal() p: P, @Param('groupId') id: string) {
    return this.orders.cancelCheckout(p, id);
  }

  @Get('payments/:id')
  payment(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.payments.get(p, id);
  }

  /** Training gateway screen: the buyer approves or declines; the simulator posts a signed webhook. */
  @Post('payments/:id/simulate')
  @ZodApiBody(SimulatePaymentSchema)
  simulate(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.payments.simulate(p, id, parse(SimulatePaymentSchema, body).outcome);
  }

  @Public()
  @Post('webhooks/simulated')
  webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-vgtrade-signature') signature?: string,
  ) {
    return this.payments.handleWebhook(req.rawBody, signature);
  }

  @Get('me/orders')
  mine(@CurrentPrincipal() p: P) {
    return this.orders.mine(p);
  }

  @Get('companies/:companyId/orders')
  company(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Query() q: unknown) {
    return this.orders.forCompany(p, companyId, parse(OrderListQuerySchema, q).status);
  }

  @Get('orders/:id')
  get(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.orders.get(p, id);
  }

  @Get('orders/:id/tracking')
  tracking(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.orders.tracking(p, id);
  }

  @Post('orders/:id/process')
  process(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.orders.process(p, id);
  }

  @Post('orders/:id/ship')
  @ZodApiBody(ShipOrderSchema)
  ship(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.ship(p, id, parse(ShipOrderSchema, body).carrier);
  }

  @Post('orders/:id/shipment/advance')
  advance(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.orders.advanceShipment(p, id);
  }

  @Post('orders/:id/cancel')
  @ZodApiBody(CancelOrderSchema)
  cancel(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.cancel(p, id, parse(CancelOrderSchema, body ?? {}).reason);
  }

  @Post('orders/:id/return-request')
  @ZodApiBody(ReturnRequestSchema)
  returnRequest(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.requestReturn(p, id, parse(ReturnRequestSchema, body).reason);
  }

  @Post('orders/:id/refunds')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ZodApiBody(RefundSchema)
  refund(
    @CurrentPrincipal() p: P,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.payments.refund(p, id, parse(RefundSchema, body), key);
  }

  @Post('orders/:id/reviews')
  @ZodApiBody(ReviewSchema)
  review(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.orders.review(p, id, parse(ReviewSchema, body));
  }

  @Get('public/products/:id/reviews')
  reviews(@Param('id') id: string) {
    return this.orders.productReviews(id);
  }
}
