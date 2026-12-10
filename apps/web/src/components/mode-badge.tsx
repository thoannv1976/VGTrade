'use client';

import { useTranslations } from 'next-intl';

const mode = process.env.NEXT_PUBLIC_APP_MODE === 'LIVE' ? 'LIVE' : 'TRAINING';

/** Always tells users which environment they are in (spec: training data must be labelled). */
export function ModeBadge() {
  const t = useTranslations('common');
  return mode === 'TRAINING' ? (
    <span className="rounded-full bg-gold/90 px-2.5 py-0.5 text-xs font-semibold text-brand">
      {t('trainingBadge')}
    </span>
  ) : (
    <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
      Live
    </span>
  );
}
