import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Permission } from '@vgtrade/permissions';
import {
  AddTeamMemberSchema,
  AssignPositionsSchema,
  AutoSplitSchema,
  CreateTeamSchema,
  JoinTeamSchema,
  MemberPermissionsSchema,
  ReviewPlanSchema,
  UpdateClassSettingsSchema,
  UpdateCompanyProfileSchema,
  UpdatePlanSchema,
  UpdateStoreSchema,
  UploadAssetSchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { CompaniesService } from './companies.service.js';
import { StoresService } from './stores.service.js';
import { TeamsService } from './teams.service.js';

type P = AuthenticatedPrincipal;

@ApiTags('teams')
@ApiBearerAuth()
@Controller()
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Patch('classes/:classId/settings')
  @ZodApiBody(UpdateClassSettingsSchema)
  settings(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.teams.updateSettings(p, classId, parse(UpdateClassSettingsSchema, body));
  }

  @Get('classes/:classId/teams')
  list(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.teams.list(p, classId);
  }

  /** Lecturer creates a team; in SELF mode a student creates one and becomes its CEO. */
  @Post('classes/:classId/teams')
  @ZodApiBody(CreateTeamSchema)
  create(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.teams.create(p, classId, parse(CreateTeamSchema, body));
  }

  @Post('classes/:classId/teams/join')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodApiBody(JoinTeamSchema)
  join(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.teams.join(p, classId, parse(JoinTeamSchema, body).joinCode);
  }

  @Post('classes/:classId/teams/from-import')
  fromImport(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.teams.fromImport(p, classId);
  }

  @Post('classes/:classId/teams/auto-split')
  @ZodApiBody(AutoSplitSchema)
  autoSplit(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.teams.autoSplit(p, classId, parse(AutoSplitSchema, body ?? {}).teamSize);
  }

  @Get('teams/:teamId')
  detail(@CurrentPrincipal() p: P, @Param('teamId') teamId: string) {
    return this.teams.detail(p, teamId);
  }

  @Post('teams/:teamId/members')
  @ZodApiBody(AddTeamMemberSchema)
  addMember(@CurrentPrincipal() p: P, @Param('teamId') teamId: string, @Body() body: unknown) {
    const { userId, positions } = parse(AddTeamMemberSchema, body);
    return this.teams.addMember(p, teamId, userId, positions);
  }

  @Delete('teams/:teamId/members/:userId')
  removeMember(
    @CurrentPrincipal() p: P,
    @Param('teamId') teamId: string,
    @Param('userId') userId: string,
  ) {
    return this.teams.removeMember(p, teamId, userId);
  }
}

@ApiTags('companies')
@ApiBearerAuth()
@Controller('companies/:companyId')
export class CompaniesController {
  constructor(
    private readonly companies: CompaniesService,
    private readonly stores: StoresService,
  ) {}

  @Get()
  detail(@CurrentPrincipal() p: P, @Param('companyId') id: string) {
    return this.companies.detail(p, id);
  }

  @Patch()
  @ZodApiBody(UpdateCompanyProfileSchema)
  update(@CurrentPrincipal() p: P, @Param('companyId') id: string, @Body() body: unknown) {
    return this.companies.updateProfile(p, id, parse(UpdateCompanyProfileSchema, body));
  }

  @Put('members/:userId/positions')
  @ZodApiBody(AssignPositionsSchema)
  positions(
    @CurrentPrincipal() p: P,
    @Param('companyId') id: string,
    @Param('userId') uid: string,
    @Body() body: unknown,
  ) {
    return this.companies.assignPositions(p, id, uid, parse(AssignPositionsSchema, body).positions);
  }

  @Put('members/:userId/permissions')
  @ZodApiBody(MemberPermissionsSchema)
  permissions(
    @CurrentPrincipal() p: P,
    @Param('companyId') id: string,
    @Param('userId') uid: string,
    @Body() body: unknown,
  ) {
    const input = parse(MemberPermissionsSchema, body);
    return this.companies.setMemberPermissions(p, id, uid, {
      grantedPermissions: input.grantedPermissions as Permission[],
      revokedPermissions: input.revokedPermissions as Permission[],
    });
  }

  @Get('plan')
  plan(@CurrentPrincipal() p: P, @Param('companyId') id: string) {
    return this.companies.getPlan(p, id);
  }

  @Put('plan')
  @ZodApiBody(UpdatePlanSchema)
  updatePlan(@CurrentPrincipal() p: P, @Param('companyId') id: string, @Body() body: unknown) {
    return this.companies.updatePlan(p, id, parse(UpdatePlanSchema, body));
  }

  @Post('plan/submit')
  submit(@CurrentPrincipal() p: P, @Param('companyId') id: string) {
    return this.companies.submitPlan(p, id);
  }

  @Post('plan/approve')
  @ZodApiBody(ReviewPlanSchema)
  approve(@CurrentPrincipal() p: P, @Param('companyId') id: string, @Body() body: unknown) {
    return this.companies.reviewPlan(
      p,
      id,
      'APPROVED',
      parse(ReviewPlanSchema, body ?? {}).comment,
    );
  }

  @Post('plan/reject')
  @ZodApiBody(ReviewPlanSchema)
  reject(@CurrentPrincipal() p: P, @Param('companyId') id: string, @Body() body: unknown) {
    return this.companies.reviewPlan(
      p,
      id,
      'REJECTED',
      parse(ReviewPlanSchema, body ?? {}).comment,
    );
  }

  @Get('store')
  store(@CurrentPrincipal() p: P, @Param('companyId') id: string) {
    return this.stores.get(p, id);
  }

  @Put('store')
  @ZodApiBody(UpdateStoreSchema)
  updateStore(@CurrentPrincipal() p: P, @Param('companyId') id: string, @Body() body: unknown) {
    return this.stores.update(p, id, parse(UpdateStoreSchema, body));
  }

  @Post('store/publish')
  publish(@CurrentPrincipal() p: P, @Param('companyId') id: string) {
    return this.stores.setPublished(p, id, true);
  }

  @Post('store/unpublish')
  unpublish(@CurrentPrincipal() p: P, @Param('companyId') id: string) {
    return this.stores.setPublished(p, id, false);
  }

  @Post('assets')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ZodApiBody(UploadAssetSchema)
  upload(@CurrentPrincipal() p: P, @Param('companyId') id: string, @Body() body: unknown) {
    const { kind, contentBase64 } = parse(UploadAssetSchema, body);
    return this.stores.uploadAsset(p, id, kind, contentBase64);
  }
}

@ApiTags('storefront')
@ApiBearerAuth()
@Controller('public/stores')
export class StorefrontController {
  constructor(private readonly stores: StoresService) {}

  @Get(':slug')
  bySlug(@CurrentPrincipal() p: P, @Param('slug') slug: string) {
    return this.stores.publicBySlug(p, slug);
  }
}
