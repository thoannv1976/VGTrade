import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CreateClassSchema,
  CreateCourseSchema,
  CreateFacultySchema,
  CreateSemesterSchema,
  CreateUniversitySchema,
  UpdateClassStatusSchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { TenancyService } from './tenancy.service.js';

@ApiTags('tenancy')
@ApiBearerAuth()
@Controller()
export class TenancyController {
  constructor(private readonly tenancy: TenancyService) {}

  @Post('universities')
  @ZodApiBody(CreateUniversitySchema)
  createUniversity(@CurrentPrincipal() p: AuthenticatedPrincipal, @Body() body: unknown) {
    return this.tenancy.createUniversity(p, parse(CreateUniversitySchema, body));
  }

  @Get('universities')
  listUniversities(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return this.tenancy.listUniversities(p);
  }

  @Get('universities/:tenantId')
  getUniversity(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('tenantId') tenantId: string,
  ) {
    return this.tenancy.getUniversity(p, tenantId);
  }

  @Post('universities/:tenantId/faculties')
  @ZodApiBody(CreateFacultySchema)
  createFaculty(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('tenantId') t: string,
    @Body() body: unknown,
  ) {
    return this.tenancy.createFaculty(p, t, parse(CreateFacultySchema, body));
  }

  @Get('universities/:tenantId/faculties')
  listFaculties(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('tenantId') t: string) {
    return this.tenancy.listChildren(p, 'faculties', t);
  }

  @Post('universities/:tenantId/semesters')
  @ZodApiBody(CreateSemesterSchema)
  createSemester(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('tenantId') t: string,
    @Body() body: unknown,
  ) {
    return this.tenancy.createSemester(p, t, parse(CreateSemesterSchema, body));
  }

  @Get('universities/:tenantId/semesters')
  listSemesters(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('tenantId') t: string) {
    return this.tenancy.listChildren(p, 'semesters', t);
  }

  @Post('universities/:tenantId/courses')
  @ZodApiBody(CreateCourseSchema)
  createCourse(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('tenantId') t: string,
    @Body() body: unknown,
  ) {
    return this.tenancy.createCourse(p, t, parse(CreateCourseSchema, body));
  }

  @Get('universities/:tenantId/courses')
  listCourses(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('tenantId') t: string) {
    return this.tenancy.listChildren(p, 'courses', t);
  }

  @Post('universities/:tenantId/classes')
  @ZodApiBody(CreateClassSchema)
  createClass(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('tenantId') t: string,
    @Body() body: unknown,
  ) {
    return this.tenancy.createClass(p, t, parse(CreateClassSchema, body));
  }

  @Get('universities/:tenantId/classes')
  listClasses(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('tenantId') t: string) {
    return this.tenancy.listClasses(p, t);
  }

  @Get('classes/:classId')
  getClass(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('classId') classId: string) {
    return this.tenancy.getClassFor(p, classId);
  }

  @Patch('classes/:classId/status')
  @ZodApiBody(UpdateClassStatusSchema)
  updateClassStatus(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('classId') id: string,
    @Body() body: unknown,
  ) {
    return this.tenancy.updateClassStatus(p, id, parse(UpdateClassStatusSchema, body).status);
  }
}
