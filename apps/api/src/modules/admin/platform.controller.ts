import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  CompanyStatusSchema,
  IdSchema,
  ReportSchema,
  ResolveReportSchema,
} from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { DashboardService } from '../analytics/dashboard.service.js';
import { PlatformService } from './platform.service.js';

type P = AuthenticatedPrincipal;
const id = (v: string) => parse(IdSchema, v);
const CompanyQuery = z.object({
  status: z.enum(['DRAFT', 'PLAN_SUBMITTED', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
  q: z.string().trim().max(100).optional(),
});
const ReportQuery = z.object({ status: z.enum(['OPEN', 'RESOLVED']).default('OPEN') });
const QueueQuery = z.object({
  status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'SUSPENDED']).default('SUBMITTED'),
});
const DashboardQuery = z.object({ months: z.coerce.number().int().min(1).max(12).default(6) });

@ApiTags('analytics & administration')
@ApiBearerAuth()
@Controller()
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly dashboards: DashboardService,
  ) {}

  @Get('companies/:companyId/dashboard')
  companyDashboard(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Query() q: unknown,
  ) {
    return this.dashboards.company(p, id(companyId), parse(DashboardQuery, q).months);
  }

  @Get('admin/dashboard')
  dashboard(@CurrentPrincipal() p: P) {
    return this.platform.dashboard(p);
  }

  @Get('admin/companies')
  companies(@CurrentPrincipal() p: P, @Query() q: unknown) {
    return this.platform.listCompanies(p, parse(CompanyQuery, q));
  }

  @Post('admin/companies/:id/status')
  @ZodApiBody(CompanyStatusSchema)
  companyStatus(@CurrentPrincipal() p: P, @Param('id') cid: string, @Body() body: unknown) {
    const { status, reason } = parse(CompanyStatusSchema, body);
    return this.platform.setCompanyStatus(p, id(cid), status, reason);
  }

  @Get('admin/products')
  products(@CurrentPrincipal() p: P, @Query() q: unknown) {
    return this.platform.productQueue(p, parse(QueueQuery, q).status);
  }

  @Get('admin/reports')
  reports(@CurrentPrincipal() p: P, @Query() q: unknown) {
    return this.platform.reports(p, parse(ReportQuery, q));
  }

  @Get('classes/:classId/reports')
  classReports(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Query() q: unknown) {
    return this.platform.reports(p, { ...parse(ReportQuery, q), classId: id(classId) });
  }

  @Post('reports/:id/resolve')
  @ZodApiBody(ResolveReportSchema)
  resolve(@CurrentPrincipal() p: P, @Param('id') rid: string, @Body() body: unknown) {
    const { action, note } = parse(ResolveReportSchema, body);
    return this.platform.resolve(p, id(rid), action, note);
  }

  @Post('public/products/:id/report')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodApiBody(ReportSchema)
  report(@CurrentPrincipal() p: P, @Param('id') pid: string, @Body() body: unknown) {
    return this.platform.reportProduct(p, id(pid), parse(ReportSchema, body).reason);
  }
}
