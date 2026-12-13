import { Inject, Injectable, Logger } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { Forbidden, Unauthenticated } from '../../common/errors.js';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { NotificationsService } from '../b2b/notifications.service.js';
import { RfqsService } from '../b2b/rfqs.service.js';
import { OrdersService } from '../commerce/orders.service.js';
import type { LeadDoc } from '../crm/crm.service.js';

const BATCH = 300;

/**
 * Housekeeping run by Cloud Scheduler. Every step is safe to repeat and one failing record
 * never stops the rest, so a missed or doubled run does no harm.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);
  private readonly oauth = new OAuth2Client();

  constructor(
    private readonly firebase: FirebaseService,
    private readonly orders: OrdersService,
    private readonly rfqs: RfqsService,
    private readonly notifications: NotificationsService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  /** Only the scheduler's service account may call the job endpoint (Google-signed OIDC token). */
  async assertScheduler(authorization: string | undefined) {
    if (!this.env.JOBS_INVOKER_EMAIL || !this.env.JOBS_AUDIENCE)
      throw Forbidden('Scheduled jobs are not configured');
    const idToken = /^Bearer\s+(.+)$/i.exec(authorization ?? '')?.[1];
    if (!idToken) throw Unauthenticated();
    const payload = await this.oauth
      .verifyIdToken({ idToken, audience: this.env.JOBS_AUDIENCE })
      .then((t) => t.getPayload())
      .catch(() => undefined);
    if (!payload?.email_verified || payload.email !== this.env.JOBS_INVOKER_EMAIL)
      throw Unauthenticated('Invalid scheduler token');
  }

  async run(now = new Date()) {
    const result = {
      expiredCheckouts: await this.expireCheckouts(now),
      expiredRfqs: await this.expireRfqs(now),
      followUpReminders: await this.followUps(now),
    };
    this.logger.log(`maintenance ${JSON.stringify(result)}`);
    return result;
  }

  private async each<T>(items: T[], label: string, fn: (item: T) => Promise<boolean>) {
    let done = 0;
    for (const item of items) {
      try {
        if (await fn(item)) done++;
      } catch (err) {
        this.logger.error(`${label} failed`, err as Error);
      }
    }
    return done;
  }

  /** Unpaid retail checkouts give their stock and voucher uses back. B2B orders hold no stock. */
  private async expireCheckouts(now: Date) {
    const cutoff = new Date(now.getTime() - this.env.UNPAID_CHECKOUT_HOURS * 3_600_000);
    const snap = await this.db
      .collection('payments')
      .where('status', '==', 'PENDING')
      .where('createdAt', '<', cutoff)
      .orderBy('createdAt')
      .limit(BATCH)
      .get();
    return this.each(snap.docs, 'checkout expiry', (d) =>
      this.orders.expireCheckout(d.get('groupId') as string),
    );
  }

  private async expireRfqs(now: Date) {
    const snap = await this.db
      .collection('rfqs')
      .where('status', '==', 'OPEN')
      .where('expiresAt', '<', now.toISOString())
      .limit(BATCH)
      .get();
    return this.each(snap.docs, 'RFQ expiry', (d) => this.rfqs.expire(d.id));
  }

  /** One reminder per follow-up date, to the assignee or (if nobody is assigned) the company. */
  private async followUps(now: Date) {
    const today = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10); // Vietnam
    const snap = await this.db
      .collection('leads')
      .where('nextFollowUpAt', '<=', today)
      .orderBy('nextFollowUpAt', 'desc')
      .limit(BATCH)
      .get();
    return this.each(snap.docs, 'follow-up reminder', async (d) => {
      const l = d.data() as LeadDoc & { remindedFor?: string };
      if (['WON', 'LOST'].includes(l.stage) || l.remindedFor === l.nextFollowUpAt) return false;
      await d.ref.update({ remindedFor: l.nextFollowUpAt });
      await this.notifications.notify({
        ...(l.assigneeUid ? { uid: l.assigneeUid } : { companyId: l.companyId }),
        type: 'LEAD_FOLLOW_UP',
        title: `${l.name} – ${l.nextFollowUpAt}`,
        link: `/seller/companies/${l.companyId}?tab=crm`,
      });
      return true;
    });
  }
}
