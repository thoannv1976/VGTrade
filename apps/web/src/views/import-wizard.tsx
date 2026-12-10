'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/lib/auth-context';
import type { ClassInfo } from './class-view';

interface PreviewRow {
  rowNumber: number;
  values: Record<string, string | undefined>;
  status: 'NEW' | 'EXISTING_USER' | 'ALREADY_ENROLLED' | 'ERROR';
  errors: string[];
}
interface Preview {
  jobId: string;
  summary: {
    total: number;
    new: number;
    existingUsers: number;
    alreadyEnrolled: number;
    errors: number;
  };
  rows: PreviewRow[];
}
interface CommitResult {
  summary: { imported: number; enrolledExisting: number; skipped: number; errors: number };
  results: { rowNumber: number; status: string; errors: string[] }[];
}

const MAX_BYTES = 2 * 1024 * 1024;

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function downloadTemplate(classCode: string) {
  const csv = [
    'Student ID,Full name,Email,Class ID,Group,Company,Role',
    `K65SV001,Nguyễn Văn A,student001@example.edu.vn,${classCode},Group 01,Vietnam Global Coffee,CEO`,
    `K65SV002,Trần Thị B,student002@example.edu.vn,${classCode},Group 01,Vietnam Global Coffee,CMO`,
  ].join('\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `vgtrade-students-${classCode}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  NEW: 'default',
  IMPORTED: 'default',
  EXISTING_USER: 'secondary',
  ENROLLED_EXISTING: 'secondary',
  ALREADY_ENROLLED: 'outline',
  SKIPPED: 'outline',
  ERROR: 'destructive',
};

export function ImportWizard({
  classInfo,
  onImported,
}: {
  classInfo: ClassInfo;
  onImported: () => void;
}) {
  const t = useTranslations('edu');
  const tc = useTranslations('common');
  const { call } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setError(undefined);
    setResult(null);
    if (file.size > MAX_BYTES) return setError(new Error('File is larger than 2 MB'));
    setBusy(true);
    try {
      const contentBase64 = await readBase64(file);
      setPreview(
        await call<Preview>(`/classes/${classInfo.id}/students/import/preview`, {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, contentBase64 }),
        }),
      );
    } catch (err) {
      setError(err);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true);
    setError(undefined);
    try {
      setResult(
        await call<CommitResult>(
          `/classes/${classInfo.id}/students/import/${preview.jobId}/commit`,
          { method: 'POST' },
        ),
      );
      onImported();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const importable = preview ? preview.summary.new + preview.summary.existingUsers : 0;
  const resultByRow = new Map(result?.results.map((r) => [r.rowNumber, r]) ?? []);
  const rows = (preview?.rows ?? []).filter(
    (r) => !errorsOnly || r.status === 'ERROR' || resultByRow.get(r.rowNumber)?.status === 'ERROR',
  );
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  return (
    <div className="mt-4 space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('importStep1')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">{t('importStep1Help')}</p>
          <Button variant="outline" size="sm" onClick={() => downloadTemplate(classInfo.code)}>
            {t('downloadTemplate')}
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('importStep2')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx"
            aria-label={t('chooseFile')}
            className="text-sm"
          />
          <Button onClick={() => void upload()} disabled={busy}>
            {t('preview')}
          </Button>
        </CardContent>
      </Card>
      <ApiErrorAlert error={error} />
      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('importStep3')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">
              {t('summary', {
                total: preview.summary.total,
                new: preview.summary.new,
                existing: preview.summary.existingUsers,
                enrolled: preview.summary.alreadyEnrolled,
                errors: preview.summary.errors,
              })}
            </p>
            {result ? (
              <Alert>
                <AlertDescription>
                  {t('commitDone', {
                    imported: result.summary.imported,
                    existing: result.summary.enrolledExisting,
                    errors: result.summary.errors,
                  })}{' '}
                  {t('activationHint', { url: `${origin}/activate` })}
                </AlertDescription>
              </Alert>
            ) : (
              <Button onClick={() => void commit()} disabled={busy || importable === 0}>
                {t('commit', { count: importable })}
              </Button>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={errorsOnly}
                onChange={(e) => setErrorsOnly(e.target.checked)}
              />
              {t('errorsOnly')}
            </label>
            <div className="max-h-[480px] overflow-auto rounded-md border bg-white">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('row')}</TableHead>
                    <TableHead>{t('studentId')}</TableHead>
                    <TableHead>{tc('name')}</TableHead>
                    <TableHead>{tc('email')}</TableHead>
                    <TableHead>{t('group')}</TableHead>
                    <TableHead>{t('companyRole')}</TableHead>
                    <TableHead>{t('result')}</TableHead>
                    <TableHead>{t('errors')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const committed = resultByRow.get(r.rowNumber);
                    const status = committed?.status ?? r.status;
                    const errs = committed?.errors.length ? committed.errors : r.errors;
                    return (
                      <TableRow key={r.rowNumber}>
                        <TableCell>{r.rowNumber}</TableCell>
                        <TableCell className="font-mono text-xs">{r.values.studentId}</TableCell>
                        <TableCell>{r.values.fullName}</TableCell>
                        <TableCell className="text-xs">{r.values.email}</TableCell>
                        <TableCell>{r.values.group}</TableCell>
                        <TableCell>{r.values.role}</TableCell>
                        <TableCell>
                          <Badge variant={STATUS_VARIANT[status] ?? 'outline'}>
                            {t(`rowStatus.${status}` as 'rowStatus.NEW')}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-destructive">
                          {errs.join('; ')}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
