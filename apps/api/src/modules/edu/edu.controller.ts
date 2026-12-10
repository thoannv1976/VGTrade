import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ApplyPlanSchema,
  AssignmentSchema,
  GradeSchema,
  IdSchema,
  RubricSchema,
  ScenarioSchema,
  SimulationConfigSchema,
  SubmissionFileSchema,
  SubmissionSchema,
} from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { AssignmentsService } from './assignments.service.js';
import { GradingService } from './grading.service.js';
import { SimulationService } from './simulation.service.js';

type P = AuthenticatedPrincipal;
const id = (v: string) => parse(IdSchema, v);

@ApiTags('education')
@ApiBearerAuth()
@Controller()
export class EduController {
  constructor(
    private readonly simulation: SimulationService,
    private readonly assignments: AssignmentsService,
    private readonly grading: GradingService,
  ) {}

  // ---------------------------------------------------------------- simulation
  @Get('classes/:classId/simulation')
  getSimulation(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.simulation.getConfig(p, id(classId));
  }

  @Put('classes/:classId/simulation')
  @ZodApiBody(SimulationConfigSchema)
  saveSimulation(
    @CurrentPrincipal() p: P,
    @Param('classId') classId: string,
    @Body() body: unknown,
  ) {
    return this.simulation.saveConfig(p, id(classId), parse(SimulationConfigSchema, body));
  }

  @Get('classes/:classId/leaderboard')
  leaderboard(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.simulation.leaderboard(p, id(classId));
  }

  @Get('classes/:classId/leaderboard/rounds')
  rounds(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.simulation.snapshots(p, id(classId));
  }

  @Post('classes/:classId/leaderboard/close-round')
  closeRound(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.simulation.closeRound(p, id(classId));
  }

  @Get('classes/:classId/activity')
  activity(
    @CurrentPrincipal() p: P,
    @Param('classId') classId: string,
    @Query('days') days?: string,
  ) {
    return this.simulation.activity(
      p,
      id(classId),
      parse(z.coerce.number().int().min(1).max(120).default(14), days),
    );
  }

  @Get('scenario-library')
  library() {
    return this.simulation.library();
  }

  @Get('classes/:classId/scenarios')
  scenarios(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.simulation.scenarios(p, id(classId));
  }

  @Post('classes/:classId/scenarios')
  @ZodApiBody(ScenarioSchema)
  createScenario(
    @CurrentPrincipal() p: P,
    @Param('classId') classId: string,
    @Body() body: unknown,
  ) {
    return this.simulation.createScenario(p, id(classId), parse(ScenarioSchema, body));
  }

  @Post('scenarios/:id/end')
  endScenario(@CurrentPrincipal() p: P, @Param('id') sid: string) {
    return this.simulation.endScenario(p, id(sid));
  }

  // ---------------------------------------------------------------- assignments
  @Get('classes/:classId/assignments')
  listAssignments(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.assignments.list(p, id(classId));
  }

  @Post('classes/:classId/assignments')
  @ZodApiBody(AssignmentSchema)
  createAssignment(
    @CurrentPrincipal() p: P,
    @Param('classId') classId: string,
    @Body() body: unknown,
  ) {
    return this.assignments.create(p, id(classId), parse(AssignmentSchema, body));
  }

  @Post('classes/:classId/assignments/apply-plan')
  @ZodApiBody(ApplyPlanSchema)
  applyPlan(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.assignments.applyPlan(p, id(classId), parse(ApplyPlanSchema, body).startDate);
  }

  @Patch('assignments/:id')
  @ZodApiBody(AssignmentSchema)
  updateAssignment(@CurrentPrincipal() p: P, @Param('id') aid: string, @Body() body: unknown) {
    return this.assignments.update(p, id(aid), parse(AssignmentSchema, body));
  }

  @Post('assignments/:id/publish')
  publishAssignment(@CurrentPrincipal() p: P, @Param('id') aid: string) {
    return this.assignments.setStatus(p, id(aid), 'PUBLISHED');
  }

  @Post('assignments/:id/unpublish')
  unpublishAssignment(@CurrentPrincipal() p: P, @Param('id') aid: string) {
    return this.assignments.setStatus(p, id(aid), 'DRAFT');
  }

  @Delete('assignments/:id')
  deleteAssignment(@CurrentPrincipal() p: P, @Param('id') aid: string) {
    return this.assignments.remove(p, id(aid));
  }

  @Get('assignments/:id/submissions')
  submissions(@CurrentPrincipal() p: P, @Param('id') aid: string) {
    return this.assignments.submissions(p, id(aid));
  }

  @Post('assignments/:id/publish-grades')
  publishGrades(@CurrentPrincipal() p: P, @Param('id') aid: string) {
    return this.grading.publish(p, id(aid));
  }

  // ---------------------------------------------------------------- student submissions
  @Get('assignments/:id/my-submission')
  mySubmission(@CurrentPrincipal() p: P, @Param('id') aid: string) {
    return this.assignments.mine(p, id(aid));
  }

  @Post('assignments/:id/my-submission/files')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodApiBody(SubmissionFileSchema)
  addFile(@CurrentPrincipal() p: P, @Param('id') aid: string, @Body() body: unknown) {
    const f = parse(SubmissionFileSchema, body);
    return this.assignments.addFile(p, id(aid), f.fileName, f.contentBase64);
  }

  @Delete('assignments/:id/my-submission/files/:index')
  removeFile(@CurrentPrincipal() p: P, @Param('id') aid: string, @Param('index') index: string) {
    return this.assignments.removeFile(
      p,
      id(aid),
      parse(z.coerce.number().int().min(0).max(10), index),
    );
  }

  @Post('assignments/:id/my-submission/submit')
  @ZodApiBody(SubmissionSchema)
  submit(@CurrentPrincipal() p: P, @Param('id') aid: string, @Body() body: unknown) {
    return this.assignments.submit(p, id(aid), parse(SubmissionSchema, body));
  }

  @Get('submissions/:id')
  getSubmission(@CurrentPrincipal() p: P, @Param('id') sid: string) {
    return this.assignments.getSubmission(p, id(sid));
  }

  @Get('submissions/:id/file')
  async file(@CurrentPrincipal() p: P, @Param('id') sid: string, @Query('path') path: string) {
    const { buf, file } = await this.assignments.file(
      p,
      id(sid),
      parse(z.string().min(1).max(300), path),
    );
    return new StreamableFile(buf, {
      type: file.contentType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    });
  }

  // ---------------------------------------------------------------- grading
  @Get('classes/:classId/rubric')
  rubric(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.grading.getRubric(p, id(classId));
  }

  @Put('classes/:classId/rubric')
  @ZodApiBody(RubricSchema)
  saveRubric(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.grading.saveRubric(p, id(classId), parse(RubricSchema, body));
  }

  @Put('submissions/:id/grade')
  @ZodApiBody(GradeSchema)
  grade(@CurrentPrincipal() p: P, @Param('id') sid: string, @Body() body: unknown) {
    return this.grading.grade(p, id(sid), parse(GradeSchema, body));
  }

  @Get('submissions/:id/grade')
  getGrade(@CurrentPrincipal() p: P, @Param('id') sid: string) {
    return this.grading.getGrade(p, id(sid));
  }

  @Get('classes/:classId/my-grades')
  myGrades(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.grading.mine(p, id(classId));
  }

  @Get('classes/:classId/gradebook')
  gradebook(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.grading.gradebook(p, id(classId));
  }

  @Get('classes/:classId/gradebook.csv')
  async csv(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    const { csv, filename } = await this.grading.exportCsv(p, id(classId));
    return new StreamableFile(Buffer.from(csv, 'utf8'), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
