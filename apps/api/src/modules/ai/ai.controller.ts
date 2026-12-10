import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AiBuyerRfqSchema,
  AiBuyerSchema,
  CoachSchema,
  DescribeProductSchema,
  IdSchema,
  TranslateSchema,
} from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { AiBuyersService } from './ai-buyers.service.js';
import { AssistantService } from './assistant.service.js';

type P = AuthenticatedPrincipal;
const id = (v: string) => parse(IdSchema, v);

@ApiTags('ai')
@ApiBearerAuth()
@Controller()
export class AiController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly buyers: AiBuyersService,
  ) {}

  // ---------------------------------------------------------------- company assistants
  @Get('companies/:companyId/ai/usage')
  usage(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.assistant.usage(p, id(companyId));
  }

  @Post('companies/:companyId/ai/coach')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodApiBody(CoachSchema)
  coach(@CurrentPrincipal() p: P, @Param('companyId') companyId: string, @Body() body: unknown) {
    return this.assistant.coach(p, id(companyId), parse(CoachSchema, body));
  }

  @Get('companies/:companyId/ai/sessions')
  sessions(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.assistant.sessions(p, id(companyId));
  }

  @Get('companies/:companyId/ai/sessions/:sessionId')
  session(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Param('sessionId') sessionId: string,
  ) {
    return this.assistant.session(p, id(companyId), id(sessionId));
  }

  @Post('companies/:companyId/ai/translate')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodApiBody(TranslateSchema)
  translate(
    @CurrentPrincipal() p: P,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return this.assistant.translate(p, id(companyId), parse(TranslateSchema, body));
  }

  @Post('products/:productId/ai/describe')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodApiBody(DescribeProductSchema)
  describe(@CurrentPrincipal() p: P, @Param('productId') productId: string, @Body() body: unknown) {
    return this.assistant.describe(p, id(productId), parse(DescribeProductSchema, body));
  }

  // ---------------------------------------------------------------- simulated AI buyers
  @Get('ai-buyer-templates')
  templates() {
    return this.buyers.templates();
  }

  @Get('classes/:classId/ai-buyers')
  listBuyers(@CurrentPrincipal() p: P, @Param('classId') classId: string) {
    return this.buyers.list(p, id(classId));
  }

  @Post('classes/:classId/ai-buyers')
  @ZodApiBody(AiBuyerSchema)
  createBuyer(@CurrentPrincipal() p: P, @Param('classId') classId: string, @Body() body: unknown) {
    return this.buyers.create(p, id(classId), parse(AiBuyerSchema, body));
  }

  @Post('ai-buyers/:id/rfqs')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodApiBody(AiBuyerRfqSchema)
  launch(@CurrentPrincipal() p: P, @Param('id') buyerId: string, @Body() body: unknown) {
    return this.buyers.launchRfq(p, id(buyerId), parse(AiBuyerRfqSchema, body));
  }

  @Post('orders/:id/ai-buyer-payment')
  payAiOrder(@CurrentPrincipal() p: P, @Param('id') orderId: string) {
    return this.buyers.simulatePayment(p, id(orderId));
  }
}
