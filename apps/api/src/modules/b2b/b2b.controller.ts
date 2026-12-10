import { Body, Controller, Get, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { INCOTERM_GUIDE } from '@vgtrade/types';
import {
  AcceptQuotationSchema,
  CounterOfferSchema,
  CreateRfqSchema,
  CurrencySchema,
  IdSchema,
  QuotationDraftSchema,
  ReportSchema,
  SendMessageSchema,
  StartConversationSchema,
} from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { ChatService } from './chat.service.js';
import { NotificationsService } from './notifications.service.js';
import { QuotationsService } from './quotations.service.js';
import { RfqsService } from './rfqs.service.js';

type P = AuthenticatedPrincipal;
const pdfFile = ({ pdf, filename }: { pdf: Buffer; filename: string }) =>
  new StreamableFile(pdf, {
    type: 'application/pdf',
    disposition: `attachment; filename="${filename}"`,
  });

@ApiTags('b2b')
@ApiBearerAuth()
@Controller()
export class B2bController {
  constructor(
    private readonly rfqs: RfqsService,
    private readonly quotations: QuotationsService,
  ) {}

  @Get('incoterms')
  incoterms() {
    return { version: '2020', terms: INCOTERM_GUIDE };
  }

  // ---------------------------------------------------------------- RFQs
  @Post('rfqs')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodApiBody(CreateRfqSchema)
  createRfq(@CurrentPrincipal() p: P, @Body() body: unknown) {
    return this.rfqs.create(p, parse(CreateRfqSchema, body));
  }

  @Get('me/rfqs')
  myRfqs(@CurrentPrincipal() p: P) {
    return this.rfqs.mine(p);
  }

  @Get('rfqs/board')
  board(@CurrentPrincipal() p: P) {
    return this.rfqs.board(p);
  }

  @Get('companies/:companyId/rfqs')
  inbox(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.rfqs.inbox(p, parse(IdSchema, companyId));
  }

  @Get('rfqs/:id')
  getRfq(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.rfqs.get(p, parse(IdSchema, id));
  }

  @Post('rfqs/:id/close')
  closeRfq(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.rfqs.close(p, parse(IdSchema, id));
  }

  @Get('rfqs/:id/quotations')
  compare(@CurrentPrincipal() p: P, @Param('id') id: string, @Query('currency') currency?: string) {
    return this.quotations.forRfq(
      p,
      parse(IdSchema, id),
      parse(CurrencySchema.default('USD'), currency),
    );
  }

  // ---------------------------------------------------------------- quotations
  @Put('rfqs/:id/quotations/:companyId')
  @ZodApiBody(QuotationDraftSchema)
  saveDraft(
    @CurrentPrincipal() p: P,
    @Param('id') id: string,
    @Param('companyId') companyId: string,
    @Body() body: unknown,
  ) {
    return this.quotations.saveDraft(
      p,
      parse(IdSchema, id),
      parse(IdSchema, companyId),
      parse(QuotationDraftSchema, body),
    );
  }

  @Get('companies/:companyId/quotations')
  companyQuotations(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.quotations.mineForCompany(p, parse(IdSchema, companyId));
  }

  @Get('quotations/:id')
  getQuotation(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.quotations.get(p, parse(IdSchema, id));
  }

  @Post('quotations/:id/send')
  send(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.quotations.send(p, parse(IdSchema, id));
  }

  @Post('quotations/:id/withdraw')
  withdraw(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.quotations.withdraw(p, parse(IdSchema, id));
  }

  @Post('quotations/:id/counter')
  @ZodApiBody(CounterOfferSchema)
  counter(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.quotations.counter(p, parse(IdSchema, id), parse(CounterOfferSchema, body));
  }

  @Post('quotations/:id/accept')
  @ZodApiBody(AcceptQuotationSchema)
  accept(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.quotations.accept(
      p,
      parse(IdSchema, id),
      parse(AcceptQuotationSchema, body).version,
    );
  }

  @Post('quotations/:id/sample-order')
  sample(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.quotations.sampleOrder(p, parse(IdSchema, id));
  }

  @Get('quotations/:id/versions/:version/pdf')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async versionPdf(
    @CurrentPrincipal() p: P,
    @Param('id') id: string,
    @Param('version') version: string,
  ) {
    return pdfFile(
      await this.quotations.versionPdf(
        p,
        parse(IdSchema, id),
        parse(z.coerce.number().int().min(1), version),
      ),
    );
  }

  @Get('documents/:id/pdf')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async documentPdf(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return pdfFile(await this.quotations.proformaPdf(p, parse(IdSchema, id)));
  }
}

@ApiTags('messages')
@ApiBearerAuth()
@Controller()
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly notifications: NotificationsService,
  ) {}

  @Post('conversations')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodApiBody(StartConversationSchema)
  start(@CurrentPrincipal() p: P, @Body() body: unknown) {
    return this.chat.start(p, parse(StartConversationSchema, body));
  }

  @Get('me/conversations')
  mine(@CurrentPrincipal() p: P) {
    return this.chat.mine(p);
  }

  @Get('companies/:companyId/conversations')
  forCompany(@CurrentPrincipal() p: P, @Param('companyId') companyId: string) {
    return this.chat.forCompany(p, parse(IdSchema, companyId));
  }

  @Get('conversations/:id')
  get(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.chat.get(p, parse(IdSchema, id));
  }

  @Post('conversations/:id/messages')
  @ZodApiBody(SendMessageSchema)
  send(@CurrentPrincipal() p: P, @Param('id') id: string, @Body() body: unknown) {
    return this.chat.send(p, parse(IdSchema, id), parse(SendMessageSchema, body));
  }

  @Post('conversations/:id/messages/:messageId/report')
  @ZodApiBody(ReportSchema)
  report(
    @CurrentPrincipal() p: P,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body() body: unknown,
  ) {
    return this.chat.report(
      p,
      parse(IdSchema, id),
      parse(IdSchema, messageId),
      parse(ReportSchema, body).reason,
    );
  }

  @Post('conversations/:id/block')
  block(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.chat.setBlocked(p, parse(IdSchema, id), true);
  }

  @Post('conversations/:id/unblock')
  unblock(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.chat.setBlocked(p, parse(IdSchema, id), false);
  }

  @Get('me/notifications')
  notificationsList(@CurrentPrincipal() p: P) {
    return this.notifications.list(p);
  }

  @Post('me/notifications/:id/read')
  read(@CurrentPrincipal() p: P, @Param('id') id: string) {
    return this.notifications.markRead(p, parse(IdSchema, id));
  }
}
