'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { MembershipView } from '@/lib/auth-context';

export function RoleBadges({ roles }: { roles: string[] }) {
  const t = useTranslations('roles');
  return (
    <span className="inline-flex flex-wrap gap-1">
      {roles.map((r) => (
        <Badge key={r} variant="outline">
          {t.has(r) ? t(r) : r}
        </Badge>
      ))}
    </span>
  );
}

export function scopeLabel(m: MembershipView): string {
  if (m.scopeType === 'CLASS')
    return `${m.classCode ?? ''} – ${m.className ?? ''} · ${m.universityName ?? ''}`;
  if (m.scopeType === 'FACULTY') return `${m.facultyName ?? ''} · ${m.universityName ?? ''}`;
  if (m.scopeType === 'UNIVERSITY') return m.universityName ?? m.tenantId ?? '';
  return m.scopeType;
}

export function StatusBadge({ status }: { status: string | null }) {
  const t = useTranslations('status');
  if (!status) return null;
  const variant =
    status === 'ACTIVE'
      ? 'default'
      : status === 'SUSPENDED' || status === 'ARCHIVED'
        ? 'destructive'
        : 'secondary';
  return <Badge variant={variant}>{t.has(status) ? t(status) : status}</Badge>;
}
