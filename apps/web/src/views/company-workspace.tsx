'use client';

import { CheckCircle2, Circle } from 'lucide-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AiCoachPanel } from './ai/ai-panels';
import { SellerB2bTab } from './b2b/seller-b2b';
import { CrmPanel } from './growth/crm-panel';
import { DashboardPanel } from './growth/dashboard-panel';
import { MarketingPanel } from './growth/marketing-panel';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { RoleBadges } from './labels';
import { SellerOrdersTab } from './buyer-home';
import { InventoryTab } from './inventory-tab';
import { ProductsTab } from './products-tab';
import { StoreBuilder } from './store-builder';
import { StatusPill } from './teams-panel';

const INDUSTRIES = [
  'agri-coffee-tea',
  'processed-food',
  'handicrafts',
  'wood-furniture',
  'textiles-fashion',
  'cosmetics',
  'ceramics',
  'industrial-electronics',
  'green-products',
  'other',
];
const MARKETS = [
  'US',
  'EU',
  'DE',
  'FR',
  'IT',
  'JP',
  'KR',
  'CN',
  'GB',
  'AU',
  'SG',
  'TH',
  'PH',
  'CA',
  'AE',
  'VN',
];
const POSITIONS = [
  'COMPANY_CEO',
  'COMPANY_CMO',
  'COMPANY_CSO',
  'COMPANY_COO',
  'COMPANY_CFO',
  'COMPANY_CPO',
  'COMPANY_CTO',
];
const PLAN_FIELDS = [
  'valueProposition',
  'customerSegments',
  'channels',
  'customerRelationships',
  'revenueStreams',
  'keyResources',
  'keyActivities',
  'keyPartners',
  'costStructure',
  'exportPlan',
] as const;
const ADJUSTABLE = [
  'company.update',
  'company.members.manage',
  'strategy.manage',
  'store.design',
  'products.create',
  'products.update',
  'products.submit',
  'pricing.manage',
  'inventory.manage',
  'orders.manage',
  'quotations.manage',
  'customers.manage',
  'marketing.manage',
  'logistics.manage',
  'finance.read',
  'ai.use',
];
const LONG_FIELDS = [
  'introduction',
  'vision',
  'mission',
  'coreValues',
  'productionCapacity',
  'tradePolicies',
];
const SHORT_FIELDS = [
  'name',
  'nameVi',
  'slogan',
  'mainProducts',
  'address',
  'website',
  'contactEmail',
  'contactPhone',
];

export interface Member {
  membershipId: string;
  userId: string;
  fullName: string | null;
  email: string | null;
  studentId: string | null;
  positions: string[];
  grantedPermissions: string[];
  revokedPermissions: string[];
}

export interface CompanyDetail {
  company: Record<string, unknown> & {
    id: string;
    name: string;
    status: string;
    classId: string;
    targetMarkets: string[];
    certifications?: string[];
  };
  team: { id: string; name: string; joinCode: string; memberCount: number };
  members: Member[];
  plan: { status: string; reviewComment: string | null };
  store: { status: string; slug: string };
  steps: { key: string; done: boolean }[];
  me: { positions: string[]; permissions: string[] };
}

export function CompanyWorkspace() {
  const { companyId } = useParams<{ companyId: string }>();
  const ta = useTranslations('ai');
  const tm = useTranslations('mkt');
  const t = useTranslations('company');
  const tp = useTranslations('products');
  const ti = useTranslations('inventory');
  const to = useTranslations('orders');
  const tc = useTranslations('common');
  const initialTab = useSearchParams().get('tab') ?? 'overview';
  const detail = useApi<CompanyDetail>(`/companies/${companyId}`);

  if (detail.error)
    return (
      <PageShell title={t('seller')}>
        <ApiErrorAlert error={detail.error} />
      </PageShell>
    );
  if (!detail.data) return <PageShell title={tc('loading')}>{null}</PageShell>;
  const d = detail.data;
  const can = (perm: string) => d.me.permissions.includes(perm);
  const crm = can('customers.manage') || can('quotations.manage') || can('simulation.manage');

  return (
    <PageShell
      title={d.company.name}
      actions={
        <div className="flex items-center gap-2">
          <StatusPill group="companyStatus" value={d.company.status} />
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href={`/store/${d.store.slug}`} />}
          >
            /store/{d.store.slug}
          </Button>
        </div>
      }
    >
      <p className="-mt-4 mb-4 text-xs text-muted-foreground">{t('simulated')}</p>
      <Tabs defaultValue={initialTab}>
        <TabsList className="h-auto! flex-wrap justify-start [&>*]:flex-none [&>*]:h-8">
          <TabsTrigger value="overview">{t('overview')}</TabsTrigger>
          {can('analytics.read') && <TabsTrigger value="dashboard">{tm('dashboard')}</TabsTrigger>}
          <TabsTrigger value="profile">{t('profile')}</TabsTrigger>
          <TabsTrigger value="members">{t('members')}</TabsTrigger>
          <TabsTrigger value="plan">{t('plan')}</TabsTrigger>
          <TabsTrigger value="store">{t('store')}</TabsTrigger>
          <TabsTrigger value="products">{tp('tab')}</TabsTrigger>
          <TabsTrigger value="inventory">{ti('tab')}</TabsTrigger>
          <TabsTrigger value="orders">{to('seller')}</TabsTrigger>
          <TabsTrigger value="b2b">B2B</TabsTrigger>
          <TabsTrigger value="marketing">{tm('marketing')}</TabsTrigger>
          {crm && <TabsTrigger value="crm">{tm('crm')}</TabsTrigger>}
          {can('ai.use') && <TabsTrigger value="ai">{ta('tab')}</TabsTrigger>}
        </TabsList>
        <TabsContent value="overview">
          <Overview d={d} onChange={detail.reload} />
        </TabsContent>
        <TabsContent value="profile">
          <ProfileForm d={d} editable={can('company.update')} onSaved={detail.reload} />
        </TabsContent>
        <TabsContent value="members">
          <MembersTab
            d={d}
            canAssign={can('company.members.manage')}
            canAdjust={can('class.manage')}
            onChange={detail.reload}
          />
        </TabsContent>
        <TabsContent value="plan">
          <PlanTab
            d={d}
            canEdit={can('strategy.manage')}
            canSubmit={can('company.update')}
            onChange={detail.reload}
          />
        </TabsContent>
        <TabsContent value="products">
          <ProductsTab companyId={d.company.id} canCreate={can('products.create')} />
        </TabsContent>
        <TabsContent value="inventory">
          <InventoryTab companyId={d.company.id} canManage={can('inventory.manage')} />
        </TabsContent>
        <TabsContent value="orders">
          <SellerOrdersTab companyId={d.company.id} />
        </TabsContent>
        {can('ai.use') && (
          <TabsContent value="ai">
            <AiCoachPanel companyId={companyId} />
          </TabsContent>
        )}
        <TabsContent value="dashboard">
          <DashboardPanel companyId={companyId} />
        </TabsContent>
        <TabsContent value="marketing">
          <MarketingPanel companyId={companyId} canManage={can('marketing.manage')} />
        </TabsContent>
        {crm && (
          <TabsContent value="crm">
            <CrmPanel companyId={companyId} members={d.members} />
          </TabsContent>
        )}
        <TabsContent value="b2b">
          <SellerB2bTab companyId={companyId} />
        </TabsContent>
        <TabsContent value="store">
          <StoreBuilder
            companyId={d.company.id}
            companyActive={d.company.status === 'ACTIVE'}
            editable={can('store.design')}
            onChange={detail.reload}
          />
        </TabsContent>
      </Tabs>
    </PageShell>
  );
}

function Overview({ d, onChange }: { d: CompanyDetail; onChange: () => void }) {
  const t = useTranslations('company');
  const tt = useTranslations('teams');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const [error, setError] = useState<unknown>();
  const canReview =
    d.me.permissions.includes('companies.approve') &&
    d.plan.status === 'SUBMITTED' &&
    d.me.positions.length === 0;

  async function review(action: 'approve' | 'reject') {
    setError(undefined);
    try {
      const comment = (document.getElementById('review-comment') as HTMLTextAreaElement | null)
        ?.value;
      await call(`/companies/${d.company.id}/plan/${action}`, {
        method: 'POST',
        body: JSON.stringify({ comment: comment || undefined }),
      });
      onChange();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{t('steps')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2">
            {d.steps.map((s) => (
              <li key={s.key} className="flex items-center gap-2 text-sm">
                {s.done ? (
                  <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />
                ) : (
                  <Circle className="size-5 text-slate-300" aria-hidden />
                )}
                <span className={s.done ? '' : 'text-muted-foreground'}>
                  {t(`stepNames.${s.key}` as 'stepNames.team')}
                </span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{d.team.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            {t('plan')}: <StatusPill group="planStatus" value={d.plan.status} />
          </div>
          <div>
            {t('store')}: <StatusPill group="storeStatus" value={d.store.status} />
          </div>
          <div>
            {t('myPositions')}: <RoleBadges roles={d.me.positions} />
          </div>
          {d.team.joinCode ? (
            <div>
              {t('teamCode')}: <span className="font-mono font-semibold">{d.team.joinCode}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>
      {d.plan.status === 'SUBMITTED' ? (
        <Alert className="lg:col-span-3">
          <AlertDescription>{t('awaitingReview')}</AlertDescription>
        </Alert>
      ) : null}
      {d.plan.status === 'APPROVED' && d.store.status !== 'PUBLISHED' ? (
        <Alert className="lg:col-span-3">
          <AlertDescription>{t('approvedMsg')}</AlertDescription>
        </Alert>
      ) : null}
      {d.plan.reviewComment ? (
        <Alert
          className="lg:col-span-3"
          variant={d.plan.status === 'REJECTED' ? 'destructive' : 'default'}
        >
          <AlertDescription>
            <strong>{t('reviewComment')}:</strong> {d.plan.reviewComment}
          </AlertDescription>
        </Alert>
      ) : null}
      {canReview ? (
        <Card className="lg:col-span-3">
          <CardContent className="space-y-2 pt-6">
            <Textarea id="review-comment" placeholder={tt('reviewComment')} maxLength={2000} />
            <div className="flex gap-2">
              <Button onClick={() => void review('approve')}>{tt('approve')}</Button>
              <Button variant="outline" onClick={() => void review('reject')}>
                {tt('reject')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
      <div className="lg:col-span-3">
        <ApiErrorAlert error={error} />
        <span className="sr-only">{tc('loading')}</span>
      </div>
    </div>
  );
}

function ProfileForm({
  d,
  editable,
  onSaved,
}: {
  d: CompanyDetail;
  editable: boolean;
  onSaved: () => void;
}) {
  const t = useTranslations('company');
  const ti = useTranslations('industries');
  const tm = useTranslations('markets');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const [error, setError] = useState<unknown>();
  const c = d.company;
  const val = (k: string) => (c[k] as string | undefined) ?? '';

  return (
    <Card className="mt-4">
      <CardContent className="pt-6">
        {!editable ? <p className="mb-4 text-sm text-muted-foreground">{t('readOnly')}</p> : null}
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const body: Record<string, unknown> = {};
            for (const k of [...SHORT_FIELDS, ...LONG_FIELDS]) body[k] = String(f.get(k) ?? '');
            if (!body.name) delete body.name;
            body.industry = f.get('industry') || undefined;
            body.targetMarkets = f.getAll('targetMarkets');
            body.certifications = String(f.get('certifications') ?? '')
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean);
            setError(undefined);
            try {
              await call(`/companies/${c.id}`, { method: 'PATCH', body: JSON.stringify(body) });
              toast.success(tc('saved'));
              onSaved();
            } catch (err) {
              setError(err);
            }
          }}
        >
          <fieldset disabled={!editable} className="contents">
            {SHORT_FIELDS.map((k) => (
              <label key={k} className="text-sm">
                {t(`fields.${k}` as 'fields.name')}
                <Input name={k} defaultValue={val(k)} className="mt-1" />
              </label>
            ))}
            <label className="text-sm">
              {t('fields.industry')}
              <select
                name="industry"
                defaultValue={val('industry')}
                className="mt-1 h-9 w-full rounded-md border bg-white px-2"
              >
                <option value="">—</option>
                {INDUSTRIES.map((i) => (
                  <option key={i} value={i}>
                    {ti(i)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="text-sm md:col-span-2">
              <legend>{t('fields.targetMarkets')}</legend>
              <div className="mt-1 flex flex-wrap gap-3">
                {MARKETS.map((m) => (
                  <label key={m} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      name="targetMarkets"
                      value={m}
                      defaultChecked={c.targetMarkets?.includes(m)}
                    />
                    {tm(m)}
                  </label>
                ))}
              </div>
            </fieldset>
            {LONG_FIELDS.map((k) => (
              <label key={k} className="text-sm md:col-span-2">
                {t(`fields.${k}` as 'fields.introduction')}
                <Textarea name={k} defaultValue={val(k)} className="mt-1" rows={3} />
              </label>
            ))}
            <label className="text-sm md:col-span-2">
              {t('fields.certifications')}
              <Textarea
                name="certifications"
                defaultValue={(c.certifications ?? []).join('\n')}
                className="mt-1"
                rows={3}
              />
            </label>
            <div className="md:col-span-2">
              <ApiErrorAlert error={error} />
              {editable ? <Button type="submit">{tc('save')}</Button> : null}
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}

function MembersTab({
  d,
  canAssign,
  canAdjust,
  onChange,
}: {
  d: CompanyDetail;
  canAssign: boolean;
  canAdjust: boolean;
  onChange: () => void;
}) {
  const t = useTranslations('company');
  const tr = useTranslations('roles');
  const tc = useTranslations('common');
  const te = useTranslations('edu');
  const { call } = useAuth();
  const [error, setError] = useState<unknown>();
  const [editing, setEditing] = useState<string | null>(null);

  async function save(path: string, body: object) {
    setError(undefined);
    try {
      await call(path, { method: 'PUT', body: JSON.stringify(body) });
      toast.success(tc('saved'));
      setEditing(null);
      onChange();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <ApiErrorAlert error={error} />
      <div className="rounded-md border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{te('studentId')}</TableHead>
              <TableHead>{tc('name')}</TableHead>
              <TableHead>{t('positions')}</TableHead>
              <TableHead>{t('permissions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.members.map((m) => (
              <TableRow key={m.userId}>
                <TableCell className="font-mono text-xs">{m.studentId}</TableCell>
                <TableCell>
                  {m.fullName}
                  <div className="text-xs text-muted-foreground">{m.email}</div>
                </TableCell>
                <TableCell>
                  {canAssign ? (
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void save(`/companies/${d.company.id}/members/${m.userId}/positions`, {
                          positions: new FormData(e.currentTarget).getAll('p'),
                        });
                      }}
                    >
                      {POSITIONS.map((p) => (
                        <label key={p} className="flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            name="p"
                            value={p}
                            defaultChecked={m.positions.includes(p)}
                          />
                          {tr(p)}
                        </label>
                      ))}
                      <Button type="submit" size="xs" variant="outline">
                        {tc('save')}
                      </Button>
                    </form>
                  ) : (
                    <RoleBadges roles={m.positions} />
                  )}
                </TableCell>
                <TableCell className="text-xs">
                  {m.grantedPermissions.map((p) => (
                    <Badge key={p} className="mr-1">
                      +{p}
                    </Badge>
                  ))}
                  {m.revokedPermissions.map((p) => (
                    <Badge key={p} variant="destructive" className="mr-1">
                      −{p}
                    </Badge>
                  ))}
                  {canAdjust ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setEditing(editing === m.userId ? null : m.userId)}
                    >
                      {t('adjust')}
                    </Button>
                  ) : null}
                  {editing === m.userId ? (
                    <form
                      className="mt-2 grid grid-cols-2 gap-2 rounded-md border p-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        void save(`/companies/${d.company.id}/members/${m.userId}/permissions`, {
                          grantedPermissions: f.getAll('g'),
                          revokedPermissions: f.getAll('r'),
                        });
                      }}
                    >
                      <fieldset>
                        <legend className="font-medium">{t('granted')}</legend>
                        {ADJUSTABLE.map((p) => (
                          <label key={p} className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              name="g"
                              value={p}
                              defaultChecked={m.grantedPermissions.includes(p)}
                            />{' '}
                            {p}
                          </label>
                        ))}
                      </fieldset>
                      <fieldset>
                        <legend className="font-medium">{t('revoked')}</legend>
                        {ADJUSTABLE.map((p) => (
                          <label key={p} className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              name="r"
                              value={p}
                              defaultChecked={m.revokedPermissions.includes(p)}
                            />{' '}
                            {p}
                          </label>
                        ))}
                      </fieldset>
                      <Button type="submit" size="xs" className="col-span-2 w-fit">
                        {tc('save')}
                      </Button>
                    </form>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function PlanTab({
  d,
  canEdit,
  canSubmit,
  onChange,
}: {
  d: CompanyDetail;
  canEdit: boolean;
  canSubmit: boolean;
  onChange: () => void;
}) {
  const t = useTranslations('plan');
  const tco = useTranslations('company');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const plan = useApi<Record<string, string>>(`/companies/${d.company.id}/plan`);
  const [error, setError] = useState<unknown>();
  const locked = d.plan.status === 'SUBMITTED' || d.plan.status === 'APPROVED';
  const editable = canEdit && !locked;
  const missing = d.steps.filter(
    (s) => ['team', 'profile', 'roles', 'markets', 'plan'].includes(s.key) && !s.done,
  );

  if (!plan.data) return <ApiErrorAlert error={plan.error} />;
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {tco('plan')} <StatusPill group="planStatus" value={d.plan.status} />
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('help')}</p>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setError(undefined);
            try {
              await call(`/companies/${d.company.id}/plan`, {
                method: 'PUT',
                body: JSON.stringify(
                  Object.fromEntries(PLAN_FIELDS.map((k) => [k, String(f.get(k) ?? '')])),
                ),
              });
              toast.success(tc('saved'));
              await plan.reload();
              onChange();
            } catch (err) {
              setError(err);
            }
          }}
        >
          <fieldset disabled={!editable} className="contents">
            {PLAN_FIELDS.map((k) => (
              <label key={k} className={`text-sm ${k === 'exportPlan' ? 'md:col-span-2' : ''}`}>
                {t(`fields.${k}`)}
                <Textarea
                  name={k}
                  defaultValue={plan.data?.[k] ?? ''}
                  rows={k === 'exportPlan' ? 5 : 3}
                  className="mt-1"
                  maxLength={4000}
                />
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3 md:col-span-2">
            {editable ? <Button type="submit">{tc('save')}</Button> : null}
            {canSubmit && !locked ? (
              <Button
                type="button"
                variant="secondary"
                disabled={missing.length > 0}
                onClick={async () => {
                  setError(undefined);
                  try {
                    await call(`/companies/${d.company.id}/plan/submit`, { method: 'POST' });
                    onChange();
                  } catch (err) {
                    setError(err);
                  }
                }}
              >
                {t('submit')}
              </Button>
            ) : null}
            {canSubmit && !locked && missing.length ? (
              <span className="text-xs text-muted-foreground">
                {t('missing', {
                  steps: missing
                    .map((s) => tco(`stepNames.${s.key}` as 'stepNames.team'))
                    .join(', '),
                })}
              </span>
            ) : null}
          </div>
          <div className="md:col-span-2">
            <ApiErrorAlert error={error} />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
