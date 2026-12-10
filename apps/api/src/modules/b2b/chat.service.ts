import { Injectable, Logger } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from './notifications.service.js';

interface ConversationDoc {
  buyerUid: string;
  buyerName: string;
  companyId: string;
  companyName: string;
  tenantId: string;
  classId: string;
  mode: 'TRAINING' | 'LIVE';
  productId: string | null;
  rfqId: string | null;
  blocked: boolean;
  blockedBy: string | null;
  lastMessage: { text: string; at: string; by: 'BUYER' | 'SELLER' } | null;
  unreadBuyer: number;
  unreadSeller: number;
}

/** Strip contact details from messages, so negotiation stays on the platform (spec 22.4). */
export function maskContacts(text: string): { text: string; masked: boolean } {
  let masked = false;
  const out = text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, () => ((masked = true), '[email hidden]'))
    .replace(/(\+?\d[\d\s().-]{7,}\d)/g, (m) =>
      m.replace(/\D/g, '').length >= 9 ? ((masked = true), '[phone hidden]') : m,
    );
  return { text: out, masked };
}

const MAX_MESSAGES_PER_MINUTE = 20;

/** Buyer ↔ supplier conversations (one per buyer × company), stored server-side only. */
@Injectable()
export class ChatService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  private scope(c: ConversationDoc) {
    return { tenantId: c.tenantId, classId: c.classId, companyId: c.companyId, mode: c.mode };
  }

  private async load(p: AuthenticatedPrincipal, id: string) {
    const snap = await this.db.collection('conversations').doc(id).get();
    if (!snap.exists) throw NotFound('Conversation');
    const c = withId(snap.id, snap.data() as ConversationDoc);
    const side: 'BUYER' | 'SELLER' | null =
      c.buyerUid === p.uid ? 'BUYER' : can(p, 'company.read', this.scope(c)) ? 'SELLER' : null;
    if (!side) throw NotFound('Conversation');
    return { c, side };
  }

  async start(
    p: AuthenticatedPrincipal,
    input: { companyId: string; productId?: string; rfqId?: string; message: string },
  ) {
    const company = await this.db.collection('companies').doc(input.companyId).get();
    if (!company.exists || company.get('status') !== 'ACTIVE')
      throw Invalid('This supplier is not available');
    const own = p.memberships.some(
      (m) => m.scopeType === 'COMPANY' && m.companyId === input.companyId,
    );
    if (own) throw Conflict('You cannot message your own company');
    const id = `${p.uid}-${input.companyId}`;
    const ref = this.db.collection('conversations').doc(id);
    const existing = await ref.get();
    if (!existing.exists) {
      const user = await this.db.collection('users').doc(p.uid).get();
      const doc: ConversationDoc = {
        buyerUid: p.uid,
        buyerName: (user.get('fullName') as string | undefined) ?? 'Buyer',
        companyId: input.companyId,
        companyName: company.get('name') as string,
        tenantId: company.get('tenantId') as string,
        classId: company.get('classId') as string,
        mode: (company.get('mode') as 'TRAINING' | 'LIVE' | undefined) ?? 'TRAINING',
        productId: input.productId ?? null,
        rfqId: input.rfqId ?? null,
        blocked: false,
        blockedBy: null,
        lastMessage: null,
        unreadBuyer: 0,
        unreadSeller: 0,
      };
      await ref.set({ ...doc, createdAt: serverNow() });
    }
    const link = input.productId
      ? { type: 'PRODUCT' as const, id: input.productId }
      : input.rfqId
        ? { type: 'RFQ' as const, id: input.rfqId }
        : undefined;
    await this.send(p, id, { text: input.message, link });
    return this.get(p, id);
  }

  async send(
    p: AuthenticatedPrincipal,
    id: string,
    input: { text: string; link?: { type: string; id: string } },
  ) {
    const { c, side } = await this.load(p, id);
    if (
      side === 'SELLER' &&
      !(can(p, 'customers.manage', this.scope(c)) || can(p, 'quotations.manage', this.scope(c)))
    ) {
      throw Forbidden('Only the customer-facing team (CEO/CMO/CSO) can reply to buyers');
    }
    if (c.blocked) throw Conflict('This conversation is blocked');
    const since = new Date(Date.now() - 60_000).toISOString();
    const recent = await this.db
      .collection('conversations')
      .doc(id)
      .collection('messages')
      .where('senderUid', '==', p.uid)
      .where('at', '>', since)
      .count()
      .get();
    if (recent.data().count >= MAX_MESSAGES_PER_MINUTE)
      throw Conflict('You are sending messages too quickly');
    const { text, masked } = maskContacts(input.text);
    const at = new Date().toISOString();
    const ref = this.db.collection('conversations').doc(id);
    await this.db.runTransaction(async (tx) => {
      tx.create(ref.collection('messages').doc(), {
        senderUid: p.uid,
        side,
        text,
        masked,
        link: input.link ?? null,
        at,
        reported: false,
      });
      tx.update(ref, {
        lastMessage: { text: text.slice(0, 140), at, by: side },
        [side === 'BUYER' ? 'unreadSeller' : 'unreadBuyer']: FieldValue.increment(1),
        updatedAt: at,
      });
    });
    if (side === 'BUYER')
      await this.notifications.notify({
        companyId: c.companyId,
        type: 'MESSAGE',
        title: `${c.buyerName}: ${text.slice(0, 80)}`,
        link: `/seller/messages/${id}`,
      });
    else
      await this.notifications.notify({
        uid: c.buyerUid,
        type: 'MESSAGE',
        title: `${c.companyName}: ${text.slice(0, 80)}`,
        link: `/buyer/messages/${id}`,
      });
    if (side === 'SELLER') {
      for (const hook of this.sellerHooks) {
        await hook(id, text).catch((err: unknown) =>
          this.logger.error(`chat hook failed for ${id}`, err as Error),
        );
      }
    }
    return { ok: true, masked };
  }

  private readonly logger = new Logger(ChatService.name);
  private readonly sellerHooks: ((conversationId: string, text: string) => Promise<void>)[] = [];
  /** Register a callback run after a supplier message (used by AI buyers to answer). */
  onSellerMessage(hook: (conversationId: string, text: string) => Promise<void>) {
    this.sellerHooks.push(hook);
  }

  async get(p: AuthenticatedPrincipal, id: string) {
    const { c, side } = await this.load(p, id);
    const msgs = await this.db
      .collection('conversations')
      .doc(id)
      .collection('messages')
      .orderBy('at', 'asc')
      .limitToLast(200)
      .get();
    await this.db
      .collection('conversations')
      .doc(id)
      .update({ [side === 'BUYER' ? 'unreadBuyer' : 'unreadSeller']: 0 });
    return {
      conversation: c,
      side,
      canReply:
        side === 'BUYER' ||
        can(p, 'customers.manage', this.scope(c)) ||
        can(p, 'quotations.manage', this.scope(c)),
      messages: msgs.docs.map((d) => {
        const m = d.data();
        return {
          id: d.id,
          side: m.side as string,
          text: m.text as string,
          link: m.link,
          at: m.at as string,
          mine: m.senderUid === p.uid,
          masked: m.masked === true,
        };
      }),
    };
  }

  async mine(p: AuthenticatedPrincipal) {
    const snap = await this.db
      .collection('conversations')
      .where('buyerUid', '==', p.uid)
      .orderBy('updatedAt', 'desc')
      .limit(100)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  async forCompany(p: AuthenticatedPrincipal, companyId: string) {
    const company = await this.db.collection('companies').doc(companyId).get();
    if (!company.exists) throw NotFound('Company');
    if (
      !can(p, 'company.read', {
        tenantId: company.get('tenantId'),
        classId: company.get('classId'),
        companyId,
        mode: company.get('mode'),
      })
    )
      throw Forbidden();
    const snap = await this.db
      .collection('conversations')
      .where('companyId', '==', companyId)
      .orderBy('updatedAt', 'desc')
      .limit(100)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }

  /** Report a message as spam/abuse: flagged for moderators (lecturer/admin) in the audit log. */
  async report(p: AuthenticatedPrincipal, id: string, messageId: string, reason: string) {
    const { c } = await this.load(p, id);
    const ref = this.db.collection('conversations').doc(id).collection('messages').doc(messageId);
    const m = await ref.get();
    if (!m.exists) throw NotFound('Message');
    if (m.get('senderUid') === p.uid) throw Conflict('You cannot report your own message');
    await ref.update({ reported: true });
    await this.db.collection('reports').add({
      type: 'MESSAGE',
      conversationId: id,
      messageId,
      reason,
      reporterUid: p.uid,
      ...this.scope(c),
      status: 'OPEN',
      createdAt: serverNow(),
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'chat.reported',
      targetType: 'conversation',
      targetId: id,
      scope: this.scope(c),
      details: { messageId, reason },
    });
    return { ok: true };
  }

  /** Either side can block the conversation; only the side that blocked can unblock. */
  async setBlocked(p: AuthenticatedPrincipal, id: string, blocked: boolean) {
    const { c } = await this.load(p, id);
    if (!blocked && c.blockedBy && c.blockedBy !== p.uid)
      throw Forbidden('Only the person who blocked this conversation can unblock it');
    await this.db
      .collection('conversations')
      .doc(id)
      .update({ blocked, blockedBy: blocked ? p.uid : null });
    await this.audit.log({
      actorUid: p.uid,
      action: blocked ? 'chat.blocked' : 'chat.unblocked',
      targetType: 'conversation',
      targetId: id,
      scope: this.scope(c),
    });
    return this.get(p, id);
  }
}
