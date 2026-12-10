'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { useCategoryOptions } from '@/lib/use-categories';
import { FxEditor } from './fx-editor';

interface Market {
  id: string;
  name: { en: string; vi?: string };
  currency: string;
  languages: string[];
  active: boolean;
}

/** Platform admin: categories & sub-categories (AD10) and market configuration (AD12). */
export function CatalogAdmin() {
  const t = useTranslations('catalog');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const cats = useCategoryOptions();
  const markets = useApi<Market[]>('/markets');
  const [error, setError] = useState<unknown>();

  async function run(fn: () => Promise<unknown>, msg?: string) {
    setError(undefined);
    try {
      const r = await fn();
      toast.success(msg ?? tc('saved'));
      await Promise.all([cats.reload(), markets.reload()]);
      return r;
    } catch (err) {
      setError(err);
    }
  }

  return (
    <PageShell
      title={t('title')}
      actions={
        <Button
          variant="outline"
          onClick={() =>
            void run(async () => {
              const r = await call<{ categories: number; markets: number }>(
                '/admin/catalog/bootstrap',
                { method: 'POST' },
              );
              toast.message(t('bootstrapped', r));
            })
          }
        >
          {t('bootstrap')}
        </Button>
      }
    >
      <ApiErrorAlert error={error ?? cats.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('categories')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableBody>
                {cats.options.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="whitespace-pre">{o.label}</TableCell>
                    <TableCell className="font-mono text-xs">{o.id}</TableCell>
                    <TableCell className="space-x-1">
                      {o.category.requiresLot ? (
                        <Badge variant="secondary">{t('requiresLot')}</Badge>
                      ) : null}
                      {o.category.restricted ? (
                        <Badge variant="destructive">{t('restricted')}</Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <label className="flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          checked={o.category.active}
                          onChange={(e) =>
                            void run(() =>
                              call(`/categories/${o.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ active: e.target.checked }),
                              }),
                            )
                          }
                        />
                        {t('active')}
                      </label>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('newCategory')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-2 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                void run(async () => {
                  await call('/categories', {
                    method: 'POST',
                    body: JSON.stringify({
                      slug: f.get('slug'),
                      name: { en: f.get('en'), vi: f.get('vi') || undefined },
                      parentId: f.get('parentId') || null,
                      requiresLot: f.get('requiresLot') === 'on',
                      restricted: f.get('restricted') === 'on',
                    }),
                  });
                  form.reset();
                });
              }}
            >
              <Input
                name="slug"
                placeholder="slug (e.g. green-tea)"
                required
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
              />
              <Input name="en" placeholder="Name (EN)" required />
              <Input name="vi" placeholder="Tên (VI)" />
              <select
                name="parentId"
                className="h-9 w-full rounded-md border bg-white px-2"
                aria-label={t('parent')}
              >
                <option value="">— {t('parent')} —</option>
                {cats.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="requiresLot" /> {t('requiresLot')}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="restricted" /> {t('restricted')}
              </label>
              <Button type="submit">{tc('create')}</Button>
            </form>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t('markets')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc('code')}</TableHead>
                <TableHead>{tc('name')}</TableHead>
                <TableHead>{t('currency')}</TableHead>
                <TableHead>{t('languages')}</TableHead>
                <TableHead>{t('active')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(markets.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-mono">{m.id}</TableCell>
                  <TableCell>
                    {m.name.en}
                    {m.name.vi ? (
                      <span className="text-muted-foreground"> · {m.name.vi}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>{m.currency}</TableCell>
                  <TableCell>{m.languages.join(', ')}</TableCell>
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={m.active}
                      aria-label={t('active')}
                      onChange={(e) =>
                        void run(() =>
                          call(`/markets/${m.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({
                              name: m.name,
                              currency: m.currency,
                              languages: m.languages,
                              active: e.target.checked,
                            }),
                          }),
                        )
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <FxEditor />
    </PageShell>
  );
}
