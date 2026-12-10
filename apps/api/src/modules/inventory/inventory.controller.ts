import { Body, Controller, Delete, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { CreateWarehouseSchema, InventoryTxSchema, ReservationSchema } from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { InventoryService } from './inventory.service.js';

type P = AuthenticatedPrincipal;
const TxQuery = z.object({ sku: z.string().max(40).optional() });

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('companies/:companyId')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('warehouses')
  warehouses(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.inventory.warehouses(p, companyId);
  }

  @Post('warehouses')
  @ZodApiBody(CreateWarehouseSchema)
  createWarehouse(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return this.inventory.createWarehouse(p, companyId, parse(CreateWarehouseSchema, body));
  }

  @Get('inventory')
  overview(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.inventory.overview(p, companyId);
  }

  @Get('inventory/transactions')
  transactions(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Query() q: unknown,
  ) {
    return this.inventory.transactions(p, companyId, parse(TxQuery, q).sku);
  }

  @Post('inventory/transactions')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ZodApiBody(InventoryTxSchema)
  move(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.inventory.move(p, companyId, parse(InventoryTxSchema, body), key);
  }

  @Post('inventory/reservations')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ZodApiBody(ReservationSchema)
  reserve(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.inventory.reserve(p, companyId, parse(ReservationSchema, body), key);
  }

  @Delete('inventory/reservations/:reservationId')
  release(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Param('reservationId') id: string,
  ) {
    return this.inventory.release(p, companyId, id);
  }
}
