'use client';

import { Flag } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { localTime } from '@/lib/dates';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';

interface Conversation {
  id: string;
  buyerName: string;
  companyId: string;
  companyName: string;
  blocked: boolean;
  blockedBy: string | null;
  lastMessage: { text: string; at: string; by: 'BUYER' | 'SELLER' } | null;
  unreadBuyer: number;
  unreadSeller: number;
  productId: string | null;
  rfqId: string | null;
}
interface Thread {
  conversation: Conversation;
  side: 'BUYER' | 'SELLER';
  canReply: boolean;
  messages: {
    id: string;
    side: string;
    text: string;
    at: string;
    mine: boolean;
    masked: boolean;
    link: { type: string; id: string } | null;
  }[];
}

export function ConversationList({
  path,
  hrefBase,
  side,
}: {
  path: string;
  hrefBase: string;
  side: 'BUYER' | 'SELLER';
}) {
  const t = useTranslations('b2b');
  const format = useFormatter();
  const list = useApi<Conversation[]>(path);
  if (list.error) return <ApiErrorAlert error={list.error} />;
  if (list.data && !list.data.length)
    return <p className="text-sm text-muted-foreground">{t('noMessages')}</p>;
  return (
    <ul className="divide-y rounded-md border bg-white">
      {list.data?.map((c) => {
        const unread = side === 'BUYER' ? c.unreadBuyer : c.unreadSeller;
        return (
          <li key={c.id}>
            <Link
              href={`${hrefBase}/${c.id}`}
              className="flex items-center gap-3 p-3 hover:bg-slate-50"
            >
              <div className="min-w-0 flex-1">
                <p className={unread ? 'font-semibold' : ''}>
                  {side === 'BUYER' ? c.companyName : c.buyerName}
                </p>
                <p className="truncate text-xs text-muted-foreground">{c.lastMessage?.text}</p>
              </div>
              {c.blocked && <Badge variant="outline">{t('block')}</Badge>}
              {unread > 0 && <Badge>{unread}</Badge>}
              <span className="text-xs text-muted-foreground">
                {c.lastMessage
                  ? format.dateTime(new Date(c.lastMessage.at), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })
                  : ''}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const linkHref = (l: { type: string; id: string }, side: 'BUYER' | 'SELLER') =>
  l.type === 'PRODUCT'
    ? `/products/${l.id}`
    : l.type === 'RFQ'
      ? side === 'BUYER'
        ? `/buyer/rfqs/${l.id}`
        : `/seller/rfqs/${l.id}`
      : l.type === 'ORDER'
        ? `/${side === 'BUYER' ? 'buyer' : 'seller'}/orders/${l.id}`
        : null;

/** One conversation; polls for new messages every 10 s (chat data is API-only, no client listeners). */
export function ConversationView() {
  const t = useTranslations('b2b');
  const { id } = useParams<{ id: string }>();
  const { call, user } = useAuth();
  const thread = useApi<Thread>(`/conversations/${id}`);
  const [text, setText] = useState('');
  const [error, setError] = useState<unknown>();
  const [reporting, setReporting] = useState<{ id: string; reason: string } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const { reload } = thread;
  useEffect(() => {
    const h = setInterval(() => void reload(), 10_000);
    return () => clearInterval(h);
  }, [reload]);
  const count = thread.data?.messages.length ?? 0;
  useEffect(() => {
    void bottom.current?.scrollIntoView({ block: 'end' });
  }, [count]);
  const d = thread.data;

  async function post(path: string, body: unknown = {}) {
    setError(undefined);
    try {
      const r = await call<{ masked?: boolean }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      void reload();
      return r;
    } catch (err) {
      setError(err);
      return null;
    }
  }

  return (
    <PageShell
      title={
        d
          ? d.side === 'BUYER'
            ? d.conversation.companyName
            : d.conversation.buyerName
          : t('messages')
      }
      actions={
        d && (
          <Button
            variant="outline"
            size="sm"
            disabled={d.conversation.blocked && d.conversation.blockedBy !== user?.uid}
            onClick={() =>
              void post(`/conversations/${id}/${d.conversation.blocked ? 'unblock' : 'block'}`)
            }
          >
            {d.conversation.blocked ? t('unblock') : t('block')}
          </Button>
        )
      }
    >
      <ApiErrorAlert error={thread.error ?? error} />
      {d && (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="max-h-[55vh] space-y-2 overflow-y-auto">
              {d.messages.map((m) => {
                const href = m.link ? linkHref(m.link, d.side) : null;
                return (
                  <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`group max-w-[75%] rounded-lg px-3 py-2 text-sm ${m.mine ? 'bg-brand text-white' : 'bg-slate-100'}`}
                    >
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      {m.link && (
                        <p className="mt-1 text-xs opacity-80">
                          {t('linkTo')}:{' '}
                          {href ? (
                            <Link href={href} className="underline">
                              {m.link.type}
                            </Link>
                          ) : (
                            m.link.type
                          )}
                        </p>
                      )}
                      <p className="mt-1 flex items-center gap-2 text-[10px] opacity-70">
                        {localTime(m.at)}
                        {!m.mine && (
                          <button
                            type="button"
                            className="inline-flex items-center gap-0.5 hover:underline"
                            onClick={() => setReporting({ id: m.id, reason: '' })}
                          >
                            <Flag className="size-3" aria-hidden /> {t('report')}
                          </button>
                        )}
                      </p>
                      {reporting?.id === m.id && (
                        <form
                          className="mt-2 flex gap-1"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (
                              await post(`/conversations/${id}/messages/${m.id}/report`, {
                                reason: reporting.reason,
                              })
                            ) {
                              toast.success(t('reported'));
                              setReporting(null);
                            }
                          }}
                        >
                          <Input
                            aria-label={t('reportReason')}
                            placeholder={t('reportReason')}
                            required
                            minLength={3}
                            className="h-8 bg-white text-xs text-slate-900"
                            value={reporting.reason}
                            onChange={(e) => setReporting({ id: m.id, reason: e.target.value })}
                          />
                          <Button type="submit" size="sm" variant="destructive">
                            {t('report')}
                          </Button>
                        </form>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={bottom} />
            </div>
            {d.conversation.blocked ? (
              <p className="text-sm text-muted-foreground">{t('blocked')}</p>
            ) : !d.canReply ? (
              <p className="text-sm text-muted-foreground">{t('readOnly')}</p>
            ) : (
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await post(`/conversations/${id}/messages`, { text });
                  if (r) {
                    setText('');
                    if (r.masked) toast.info(t('masked'));
                  }
                }}
              >
                <Textarea
                  aria-label={t('typeMessage')}
                  placeholder={t('typeMessage')}
                  rows={2}
                  required
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <Button type="submit">{t('sendMessage')}</Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}
    </PageShell>
  );
}

/** /buyer/messages/new?companyId=&productId=&rfqId=&company= – first message to a supplier. */
export function NewConversation() {
  const t = useTranslations('b2b');
  const sp = useSearchParams();
  const router = useRouter();
  const { call } = useAuth();
  const [text, setText] = useState('');
  const [error, setError] = useState<unknown>();
  const companyId = sp.get('companyId') ?? '';
  return (
    <PageShell
      title={`${t('contactSupplier')}${sp.get('company') ? ` – ${sp.get('company')}` : ''}`}
    >
      <ApiErrorAlert error={error} />
      <form
        className="max-w-2xl space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(undefined);
          try {
            const r = await call<Thread>('/conversations', {
              method: 'POST',
              body: JSON.stringify({
                companyId,
                productId: sp.get('productId') ?? undefined,
                rfqId: sp.get('rfqId') ?? undefined,
                message: text,
              }),
            });
            if (r.messages.some((m) => m.masked)) toast.info(t('masked'));
            router.replace(`/buyer/messages/${r.conversation.id}`);
          } catch (err) {
            setError(err);
          }
        }}
      >
        <Textarea
          aria-label={t('firstMessage')}
          placeholder={t('firstMessage')}
          rows={5}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" disabled={!companyId}>
          {t('startConversation')}
        </Button>
      </form>
    </PageShell>
  );
}
