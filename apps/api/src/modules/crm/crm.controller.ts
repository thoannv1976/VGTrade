import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IdSchema,
  LeadActivitySchema,
  LeadPatchSchema,
  LeadSchema,
  LeadStageSchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { CrmService } from './crm.service.js';

type P = AuthenticatedPrincipal;
const id = (v: string) => parse(IdSchema, v);

@ApiTags('crm')
@ApiBearerAuth()
@Controller()
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get('companies/:companyId/crm')
  board(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.crm.board(p, id(companyId));
  }

  @Get('companies/:companyId/crm/customers')
  customers(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.crm.customers(p, id(companyId));
  }

  @Post('companies/:companyId/crm/leads')
  @ZodApiBody(LeadSchema)
  create(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Body() body: unknown) {
    return this.crm.create(p, id(companyId), parse(LeadSchema, body));
  }

  @Get('leads/:id')
  detail(@CurrentPrincipal() p: P, @Param('id') leadId: string) {
    return this.crm.detail(p, id(leadId));
  }

  @Patch('leads/:id')
  @ZodApiBody(LeadPatchSchema)
  update(@CurrentPrincipal() p: P, @Param('id') leadId: string, @Body() body: unknown) {
    return this.crm.update(p, id(leadId), parse(LeadPatchSchema, body));
  }

  @Post('leads/:id/stage')
  @ZodApiBody(LeadStageSchema)
  move(@CurrentPrincipal() p: P, @Param('id') leadId: string, @Body() body: unknown) {
    const { stage, reason } = parse(LeadStageSchema, body);
    return this.crm.move(p, id(leadId), stage, reason);
  }

  @Post('leads/:id/activities')
  @ZodApiBody(LeadActivitySchema)
  activity(@CurrentPrincipal() p: P, @Param('id') leadId: string, @Body() body: unknown) {
    return this.crm.addActivity(p, id(leadId), parse(LeadActivitySchema, body));
  }
}
