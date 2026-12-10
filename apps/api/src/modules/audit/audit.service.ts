import { Injectable, Logger } from '@nestjs/common';
import type { ResourceScope } from '@vgtrade/types';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { serverNow } from '../../common/firestore.js';

export interface AuditEntry {
  actorUid: string;
  action: string;
  targetType: string;
  targetId: string;
  scope?: ResourceScope;
  details?: Record<string, unknown>;
}

/** Append-only audit trail for security-relevant actions (SEC13). */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');

  constructor(private readonly firebase: FirebaseService) {}

  async log(entry: AuditEntry): Promise<void> {
    const { scope, ...rest } = entry;
    try {
      await this.firebase.firestore.collection('auditLogs').add({
        ...rest,
        tenantId: scope?.tenantId ?? null,
        classId: scope?.classId ?? null,
        companyId: scope?.companyId ?? null,
        at: serverNow(),
      });
    } catch (err) {
      // Never break the business operation because of logging, but make it visible.
      this.logger.error(`Failed to write audit log ${entry.action}`, err as Error);
    }
  }
}
