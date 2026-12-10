'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { StatusPill } from './teams-panel';

export interface Localized {
  en?: string;
  vi?: string;
}
export interface Section {
  type: string;
  enabled: boolean;
  title?: Localized;
  body?: Localized;
  videoUrl?: string;
}
export interface StoreDoc {
  id: string;
  slug: string;
  status: string;
  template: 'classic' | 'modern' | 'heritage';
  theme: { primaryColor: string; accentColor: string };
  tagline?: Localized;
  sections: Section[];
  logoUrl: string | null;
  bannerUrl: string | null;
}

const TEMPLATES = ['classic', 'modern', 'heritage'] as const;

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Template-based store designer (spec 12): colours, logo, banner, section order and content. */
export function StoreBuilder({
  companyId,
  companyActive,
  editable,
  onChange,
}: {
  companyId: string;
  companyActive: boolean;
  editable: boolean;
  onChange: () => void;
}) {
  const t = useTranslations('store');
  const tco = useTranslations('company');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const store = useApi<StoreDoc>(`/companies/${companyId}/store`);
  const [draft, setDraft] = useState<StoreDoc | null>(null);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- local editable copy of the loaded store
    if (store.data) setDraft(structuredClone(store.data));
  }, [store.data]);

  if (!draft) return <ApiErrorAlert error={store.error} />;

  const setSection = (i: number, patch: Partial<Section>) =>
    setDraft({
      ...draft,
      sections: draft.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)),
    });
  const move = (i: number, dir: -1 | 1) => {
    const next = [...draft.sections];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setDraft({ ...draft, sections: next });
  };

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      toast.success(tc('saved'));
      await store.reload();
      onChange();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    act(() =>
      call(`/companies/${companyId}/store`, {
        method: 'PUT',
        body: JSON.stringify({
          slug: draft.slug,
          template: draft.template,
          theme: draft.theme,
          tagline: draft.tagline,
          sections: draft.sections.map((s) => ({
            type: s.type,
            enabled: s.enabled,
            title: s.title,
            body: s.body,
            videoUrl: s.videoUrl || undefined,
          })),
        }),
      }),
    );

  const upload = (kind: 'logo' | 'banner') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await act(async () =>
      call(`/companies/${companyId}/assets`, {
        method: 'POST',
        body: JSON.stringify({ kind, contentBase64: await readBase64(file) }),
      }),
    );
  };

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-1">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {tco('store')} <StatusPill group="storeStatus" value={store.data?.status} />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {!editable ? <p className="text-muted-foreground">{tco('readOnly')}</p> : null}
          <fieldset disabled={!editable || busy} className="space-y-3">
            <label className="block">
              {t('address')}
              <div className="mt-1 flex items-center gap-1">
                <span className="text-muted-foreground">/store/</span>
                <Input
                  value={draft.slug}
                  onChange={(e) => setDraft({ ...draft, slug: e.target.value.toLowerCase() })}
                />
              </div>
            </label>
            <label className="block">
              {t('template')}
              <select
                className="mt-1 h-9 w-full rounded-md border bg-white px-2"
                value={draft.template}
                onChange={(e) =>
                  setDraft({ ...draft, template: e.target.value as StoreDoc['template'] })
                }
              >
                {TEMPLATES.map((x) => (
                  <option key={x} value={x}>
                    {t(`templates.${x}`)}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-3">
              {(['primaryColor', 'accentColor'] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input
                    type="color"
                    value={draft.theme[k]}
                    onChange={(e) =>
                      setDraft({ ...draft, theme: { ...draft.theme, [k]: e.target.value } })
                    }
                  />
                  {t(k)}
                </label>
              ))}
            </div>
            <label className="block">
              {t('tagline')} (EN)
              <Input
                value={draft.tagline?.en ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, tagline: { ...draft.tagline, en: e.target.value } })
                }
              />
            </label>
            <label className="block">
              {t('tagline')} (VI)
              <Input
                value={draft.tagline?.vi ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, tagline: { ...draft.tagline, vi: e.target.value } })
                }
              />
            </label>
            {(['logo', 'banner'] as const).map((k) => (
              <label key={k} className="block">
                {t(k)} (PNG/JPEG/WebP ≤ 2 MB)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={upload(k)}
                  className="mt-1 block text-xs"
                />
                {(k === 'logo' ? store.data?.logoUrl : store.data?.bannerUrl) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset from Firebase Storage
                  <img
                    src={(k === 'logo' ? store.data?.logoUrl : store.data?.bannerUrl) ?? ''}
                    alt={t(k)}
                    className="mt-2 max-h-20 rounded border"
                  />
                ) : null}
              </label>
            ))}
            <Button onClick={() => void save()} disabled={busy}>
              {tc('save')}
            </Button>
          </fieldset>
          <hr />
          <div className="flex flex-wrap gap-2">
            {store.data?.status === 'PUBLISHED' ? (
              <Button
                variant="outline"
                disabled={!editable || busy}
                onClick={() =>
                  void act(() =>
                    call(`/companies/${companyId}/store/unpublish`, { method: 'POST' }),
                  )
                }
              >
                {t('unpublish')}
              </Button>
            ) : (
              <Button
                disabled={!editable || busy || !companyActive}
                onClick={() =>
                  void act(() => call(`/companies/${companyId}/store/publish`, { method: 'POST' }))
                }
              >
                {t('publish')}
              </Button>
            )}
            <Button
              variant="ghost"
              nativeButton={false}
              render={<Link href={`/store/${store.data?.slug}`} target="_blank" />}
            >
              {t('view')}
            </Button>
          </div>
          {!companyActive ? (
            <p className="text-xs text-muted-foreground">{t('publishHelp')}</p>
          ) : null}
          <ApiErrorAlert error={error} />
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{t('sections')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {draft.sections.map((s, i) => (
            <div key={s.type} className="rounded-md border p-3">
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    disabled={!editable}
                    onChange={(e) => setSection(i, { enabled: e.target.checked })}
                  />
                  {t(`sectionTypes.${s.type}` as 'sectionTypes.hero')}
                </label>
                <span className="ml-auto" />
                <Button
                  size="icon-xs"
                  variant="ghost"
                  disabled={!editable || i === 0}
                  onClick={() => move(i, -1)}
                  aria-label={t('up')}
                >
                  <ArrowUp />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  disabled={!editable || i === draft.sections.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={t('down')}
                >
                  <ArrowDown />
                </Button>
              </div>
              {s.enabled && !['featuredProducts', 'rfqCta'].includes(s.type) ? (
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {(['en', 'vi'] as const).map((l) => (
                    <div key={l} className="space-y-1">
                      <Input
                        placeholder={`${t('title')} (${l.toUpperCase()})`}
                        value={s.title?.[l] ?? ''}
                        disabled={!editable}
                        onChange={(e) =>
                          setSection(i, { title: { ...s.title, [l]: e.target.value } })
                        }
                      />
                      <Textarea
                        placeholder={`${t('body')} (${l.toUpperCase()})`}
                        value={s.body?.[l] ?? ''}
                        disabled={!editable}
                        rows={2}
                        onChange={(e) =>
                          setSection(i, { body: { ...s.body, [l]: e.target.value } })
                        }
                      />
                    </div>
                  ))}
                  {s.type === 'video' ? (
                    <Input
                      className="md:col-span-2"
                      placeholder={t('videoUrl')}
                      value={s.videoUrl ?? ''}
                      disabled={!editable}
                      onChange={(e) => setSection(i, { videoUrl: e.target.value })}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
