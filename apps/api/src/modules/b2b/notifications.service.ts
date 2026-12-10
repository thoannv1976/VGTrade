import { Injectable } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { NotFound } from '../../common/errors.js';
import { chunk, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';

export interface NotificationInput {
  uid?: string;
  companyId?: string;
  type: string;
  title: string;
  link?: string;
  data?: Record<string, unknown>;
}

/** In-app notifications for a user or for every member of a company. */
@Injectable()
export class NotificationsService {
  constructor(private readonly firebase: FirebaseService) {}

  async notify(n: NotificationInput) {
    await this.firebase.firestore.collection('notifications').add({
      ...n,
      uid: n.uid ?? null,
      companyId: n.companyId ?? null,
      read: false,
      createdAt: serverNow(),
    });
  }

  private companies(p: AuthenticatedPrincipal) {
    return [
      ...new Set(
        p.memberships
          .filter((m) => m.scopeType === 'COMPANY' && m.companyId)
          .map((m) => m.companyId as string),
      ),
    ];
  }

  async list(p: AuthenticatedPrincipal) {
    const db = this.firebase.firestore;
    const queries = [
      db
        .collection('notifications')
        .where('uid', '==', p.uid)
        .orderBy('createdAt', 'desc')
        .limit(30)
        .get(),
    ];
    for (const part of chunk(this.companies(p), 30)) {
      queries.push(
        db
          .collection('notifications')
          .where('companyId', 'in', part)
          .orderBy('createdAt', 'desc')
          .limit(30)
          .get(),
      );
    }
    const docs = (await Promise.all(queries)).flatMap((s) => s.docs);
    const items = docs
      .map((d) => withId(d.id, d.data()))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { unread: items.filter((i) => !i.read).length, items: items.slice(0, 30) };
  }

  async markRead(p: AuthenticatedPrincipal, id: string) {
    const ref = this.firebase.firestore.collection('notifications').doc(id);
    const snap = await ref.get();
    const mine =
      snap.exists &&
      (snap.get('uid') === p.uid || this.companies(p).includes(snap.get('companyId') as string));
    if (!mine) throw NotFound('Notification');
    await ref.update({ read: true });
    return { ok: true };
  }
}
