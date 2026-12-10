import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Provider abstraction (spec 24): order code never talks to a gateway directly. */
export interface PaymentProvider {
  readonly id: string;
  createPayment(input: {
    amountMinor: number;
    currency: string;
    reference: string;
  }): Promise<{ providerPaymentId: string; status: 'PENDING' }>;
  refund(input: {
    providerPaymentId: string;
    amountMinor: number;
    currency: string;
  }): Promise<{ providerRefundId: string }>;
  verifyWebhook(rawBody: Buffer | string, signature: string | undefined): boolean;
}

export interface SimulatorEvent {
  id: string;
  type: 'payment.succeeded' | 'payment.failed';
  createdAt: string;
  data: { providerPaymentId: string; amountMinor: number; currency: string };
}

/**
 * Training gateway: no money moves. It signs its webhooks with HMAC-SHA256 exactly like a real
 * provider would, so the backend path (signature check, amount/currency check, de-duplication)
 * is the same one a live provider will use.
 */
export class SimulatedPaymentProvider implements PaymentProvider {
  readonly id = 'SIMULATED';

  constructor(private readonly secret: string) {}

  async createPayment() {
    return {
      providerPaymentId: `sim_pi_${randomBytes(9).toString('hex')}`,
      status: 'PENDING' as const,
    };
  }

  async refund() {
    return { providerRefundId: `sim_re_${randomBytes(9).toString('hex')}` };
  }

  sign(rawBody: string): string {
    return createHmac('sha256', this.secret).update(rawBody).digest('hex');
  }

  verifyWebhook(rawBody: Buffer | string, signature: string | undefined): boolean {
    if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
    const expected = Buffer.from(
      this.sign(typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8')),
      'hex',
    );
    return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
  }

  event(
    type: SimulatorEvent['type'],
    data: SimulatorEvent['data'],
  ): { raw: string; signature: string } {
    const evt: SimulatorEvent = {
      id: `sim_evt_${randomBytes(9).toString('hex')}`,
      type,
      createdAt: new Date().toISOString(),
      data,
    };
    const raw = JSON.stringify(evt);
    return { raw, signature: this.sign(raw) };
  }
}
