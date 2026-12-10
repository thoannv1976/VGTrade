'use client';

import { Bell } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';

interface Note {
  id: string;
  type: string;
  title: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

/** In-app notifications (new RFQs, quotations, messages), refreshed every minute. */
export function NotificationBell() {
  const t = useTranslations('b2b');
  const format = useFormatter();
  const router = useRouter();
  const { me, call } = useAuth();
  const notes = useApi<{ unread: number; items: Note[] }>(
    me?.status === 'ACTIVE' ? '/me/notifications' : null,
  );
  const { reload } = notes;
  useEffect(() => {
    const h = setInterval(() => void reload(), 60_000);
    return () => clearInterval(h);
  }, [reload]);
  if (me?.status !== 'ACTIVE') return null;
  const unread = notes.data?.unread ?? 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="relative flex items-center rounded-md px-2 py-1.5 text-white/85 outline-none hover:bg-white/10"
        aria-label={t('notifications')}
        onClick={() => void reload()}
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-vg-red px-1 text-[10px] font-bold">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            {t('notifications')}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {!notes.data?.items.length && (
          <p className="px-2 py-3 text-sm text-muted-foreground">{t('noNotifications')}</p>
        )}
        {notes.data?.items.slice(0, 12).map((n) => (
          <DropdownMenuItem
            key={n.id}
            className="flex flex-col items-start gap-0.5"
            onClick={async () => {
              if (!n.read)
                await call(`/me/notifications/${n.id}/read`, { method: 'POST' }).catch(
                  () => undefined,
                );
              if (n.link) router.push(n.link);
              void reload();
            }}
          >
            <span className={n.read ? 'text-sm' : 'text-sm font-semibold'}>{n.title}</span>
            {n.createdAt && (
              <span className="text-xs text-muted-foreground">
                {format.dateTime(new Date(n.createdAt), { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
