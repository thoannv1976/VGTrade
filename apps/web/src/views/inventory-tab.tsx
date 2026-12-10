'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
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

interface Lot {
  id: string;
  lotNumber: string;
  expiryDate: string | null;
  mfgDate: string | null;
  qtyRemaining: number;
}
interface Row {
  id: string;
  warehouseId: string;
  sku: string;
  productName: string;
  onHand: number;
  reserved: number;
  available: number;
  damaged: number;
  lowStock: boolean;
  lots: Lot[];
}
interface Overview {
  rows: Row[];
  alerts: {
    type: string;
    sku: string;
    warehouseId: string;
    lotNumber?: string;
    expiryDate?: string;
    available?: number;
    qty?: number;
  }[];
  reservations: {
    id: string;
    sku: string;
    quantity: number;
    reference: string;
    warehouseId: string;
  }[];
}
interface Warehouse {
  id: string;
  name: string;
  code: string;
  isDefault: boolean;
}
interface Tx {
  id: string;
  at: string;
  type: string;
  sku: string;
  quantity: number;
  balanceAfter: number;
  lotNumber: string | null;
  reason: string | null;
}

const TYPES = ['RECEIPT', 'ISSUE', 'ADJUSTMENT', 'DAMAGE', 'RETURN'];
const newKey = () => `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const selectCls = 'mt-1 h-9 w-full rounded-md border bg-white px-2 text-sm';

export function InventoryTab({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');
  const format = useFormatter();
  const { call } = useAuth();
  const overview = useApi<Overview>(`/companies/${companyId}/inventory`);
  const warehouses = useApi<Warehouse[]>(`/companies/${companyId}/warehouses`);
  const history = useApi<Tx[]>(`/companies/${companyId}/inventory/transactions`);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const whName = (id: string) => warehouses.data?.find((w) => w.id === id)?.code ?? id;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      toast.success(tc('saved'));
      await Promise.all([overview.reload(), history.reload(), warehouses.reload()]);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, body: object, key?: string) =>
    call(path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: key ? { 'Idempotency-Key': key } : undefined,
    });

  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">{t('stock')}</CardTitle>
          </CardHeader>
          <CardContent>
            {(overview.data?.rows ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('empty')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('warehouse')}</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>{t('onHand')}</TableHead>
                    <TableHead>{t('reserved')}</TableHead>
                    <TableHead>{t('available')}</TableHead>
                    <TableHead>{t('damaged')}</TableHead>
                    <TableHead>{t('lots')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(overview.data?.rows ?? []).map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{whName(r.warehouseId)}</TableCell>
                      <TableCell>
                        <span className="font-mono text-xs">{r.sku}</span>
                        <div className="text-xs text-muted-foreground">{r.productName}</div>
                      </TableCell>
                      <TableCell>{r.onHand}</TableCell>
                      <TableCell>{r.reserved}</TableCell>
                      <TableCell>
                        {r.available}{' '}
                        {r.lowStock ? <Badge variant="destructive">{t('lowStock')}</Badge> : null}
                      </TableCell>
                      <TableCell>{r.damaged}</TableCell>
                      <TableCell className="text-xs">
                        {r.lots.map((l) => (
                          <div key={l.id}>
                            {l.lotNumber}: {l.qtyRemaining}
                            {l.expiryDate ? ` · ${t('expiry')} ${l.expiryDate}` : ''}
                          </div>
                        ))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('alerts')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {(overview.data?.alerts ?? []).length === 0 ? (
              <p className="text-muted-foreground">{t('noAlerts')}</p>
            ) : null}
            {(overview.data?.alerts ?? []).map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <Badge variant={a.type === 'LOW_STOCK' ? 'secondary' : 'destructive'}>
                  {t(`alertTypes.${a.type}` as 'alertTypes.LOW_STOCK')}
                </Badge>
                <span className="font-mono text-xs">{a.sku}</span>
                <span className="text-xs text-muted-foreground">
                  {a.lotNumber
                    ? `${a.lotNumber} · ${a.expiryDate}`
                    : `${t('available')}: ${a.available}`}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {canManage ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">{t('movement')}</CardTitle>
              <p className="text-xs text-muted-foreground">{t('lotHelp')}</p>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-3 md:grid-cols-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const f = new FormData(form);
                  const body = {
                    type: f.get('type'),
                    warehouseId: f.get('warehouseId'),
                    sku: String(f.get('sku')).toUpperCase(),
                    quantity: Number(f.get('quantity')),
                    lotNumber: f.get('lotNumber') || undefined,
                    mfgDate: f.get('mfgDate') || undefined,
                    expiryDate: f.get('expiryDate') || undefined,
                    reason: f.get('reason') || undefined,
                  };
                  void run(async () => {
                    await post(`/companies/${companyId}/inventory/transactions`, body, newKey());
                    form.reset();
                  });
                }}
              >
                <label className="text-sm">
                  {t('type')}
                  <select name="type" className={selectCls}>
                    {TYPES.map((x) => (
                      <option key={x} value={x}>
                        {t(`types.${x}` as 'types.RECEIPT')}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  {t('warehouse')}
                  <select name="warehouseId" className={selectCls}>
                    {(warehouses.data ?? []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} – {w.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  SKU
                  <Input name="sku" required className="mt-1 font-mono uppercase" />
                </label>
                <label className="text-sm">
                  {t('quantity')}
                  <Input name="quantity" type="number" required className="mt-1" />
                </label>
                <label className="text-sm">
                  {t('lot')}
                  <Input name="lotNumber" className="mt-1" />
                </label>
                <label className="text-sm">
                  {t('mfg')}
                  <Input name="mfgDate" type="date" className="mt-1" />
                </label>
                <label className="text-sm">
                  {t('expiry')}
                  <Input name="expiryDate" type="date" className="mt-1" />
                </label>
                <label className="text-sm">
                  {t('reason')}
                  <Input name="reason" className="mt-1" />
                </label>
                <div className="md:col-span-4">
                  <Button type="submit" disabled={busy}>
                    {t('record')}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('holds')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {(overview.data?.reservations ?? []).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2">
                    <span>
                      <span className="font-mono text-xs">{r.sku}</span> × {r.quantity} ·{' '}
                      {r.reference}
                    </span>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          call(`/companies/${companyId}/inventory/reservations/${r.id}`, {
                            method: 'DELETE',
                          }),
                        )
                      }
                    >
                      {t('release')}
                    </Button>
                  </div>
                ))}
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const f = new FormData(form);
                    void run(async () => {
                      await post(
                        `/companies/${companyId}/inventory/reservations`,
                        {
                          sku: String(f.get('sku')).toUpperCase(),
                          quantity: Number(f.get('quantity')),
                          reference: f.get('reference'),
                        },
                        newKey(),
                      );
                      form.reset();
                    });
                  }}
                >
                  <Input
                    name="sku"
                    placeholder="SKU"
                    required
                    className="w-32 font-mono uppercase"
                  />
                  <Input
                    name="quantity"
                    type="number"
                    min={1}
                    placeholder={t('qty')}
                    required
                    className="w-20"
                  />
                  <Input name="reference" placeholder={t('reference')} required className="w-32" />
                  <Button type="submit" size="sm" variant="outline" disabled={busy}>
                    {t('hold')}
                  </Button>
                </form>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('addWarehouse')}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const f = new FormData(form);
                    void run(async () => {
                      await post(`/companies/${companyId}/warehouses`, {
                        name: f.get('name'),
                        code: f.get('code'),
                        country: 'VN',
                      });
                      form.reset();
                    });
                  }}
                >
                  <Input name="code" placeholder={t('code')} required className="w-24 uppercase" />
                  <Input name="name" placeholder={tc('name')} required className="w-40" />
                  <Button type="submit" size="sm" variant="outline" disabled={busy}>
                    {tc('add')}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
      <ApiErrorAlert error={error ?? overview.error} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('history')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('at')}</TableHead>
                <TableHead>{t('type')}</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>{t('quantity')}</TableHead>
                <TableHead>{t('balance')}</TableHead>
                <TableHead>{t('lot')}</TableHead>
                <TableHead>{t('reason')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(history.data ?? []).slice(0, 50).map((x) => (
                <TableRow key={x.id}>
                  <TableCell className="text-xs">
                    {x.at
                      ? format.dateTime(new Date(x.at), { dateStyle: 'short', timeStyle: 'short' })
                      : ''}
                  </TableCell>
                  <TableCell>{t(`types.${x.type}` as 'types.RECEIPT')}</TableCell>
                  <TableCell className="font-mono text-xs">{x.sku}</TableCell>
                  <TableCell className={x.quantity < 0 ? 'text-destructive' : ''}>
                    {x.quantity > 0 ? `+${x.quantity}` : x.quantity}
                  </TableCell>
                  <TableCell>{x.balanceAfter}</TableCell>
                  <TableCell className="text-xs">{x.lotNumber}</TableCell>
                  <TableCell className="text-xs">{x.reason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
