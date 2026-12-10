import { Injectable } from '@nestjs/common';
import { formatMoney, minorDigits, toMinor } from '@vgtrade/shared-utils';
import { CreateProductSchema, type CreateProductInput } from '@vgtrade/validation';
import { parse as parseCsv } from 'csv-parse/sync';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Invalid } from '../../common/errors.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { CompanyAccess } from '../companies/company-access.js';
import { normalizeHeader } from '../imports/student-file.parser.js';
import { ProductsService, skuKeyId, type ProductDoc } from './products.service.js';

export const PRODUCT_CSV_COLUMNS = [
  'SKU',
  'Name (EN)',
  'Name (VI)',
  'Description (EN)',
  'Description (VI)',
  'Category',
  'Brand',
  'Unit',
  'Currency',
  'Retail price',
  'MOQ',
  'Sample price',
  'Wholesale tiers',
  'HS code',
  'Weight (g)',
  'Lead time (days)',
  'Origin region',
  'Markets',
  'Incoterms',
  'Certifications',
] as const;

const MAX_ROWS = 500;
const list = (v: string) =>
  v
    .split(/[;|]/)
    .map((x) => x.trim())
    .filter(Boolean);
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // neutralise spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const decimal = (minor: number | null | undefined, currency: string) =>
  minor === null || minor === undefined
    ? ''
    : (minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency));

/** Bulk product import/export (spec 19). One CSV row = one product without variants. */
@Injectable()
export class ProductsCsvService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly access: CompanyAccess,
    private readonly products: ProductsService,
    private readonly authz: AuthorizationService,
  ) {}

  rowToInput(row: Record<string, string>): CreateProductInput | { errors: string[] } {
    const errors: string[] = [];
    const currency = (row.currency || 'USD').toUpperCase();
    const money = (field: string, value: string | undefined, required: boolean) => {
      if (!value) {
        if (required) errors.push(`${field}: required`);
        return undefined;
      }
      try {
        return toMinor(value.replace(/,/g, ''), currency);
      } catch {
        errors.push(`${field}: "${value}" is not a valid amount in ${currency}`);
        return undefined;
      }
    };
    const int = (field: string, value: string | undefined) => {
      if (!value) return undefined;
      const n = Number(value);
      if (!Number.isInteger(n)) errors.push(`${field}: must be a whole number`);
      return n;
    };
    const tiers = list(row.wholesaletiers ?? '').map((t) => {
      const [q, price] = t.split(':').map((x) => x.trim());
      return {
        minQty: int('Wholesale tiers', q) ?? 0,
        unitPriceMinor: money('Wholesale tiers', price, true) ?? 0,
      };
    });
    const candidate = {
      sku: row.sku ?? '',
      name: { en: row.nameen ?? '', vi: row.namevi || undefined },
      description: { en: row.descriptionen || undefined, vi: row.descriptionvi || undefined },
      categoryId: row.category ?? '',
      brand: row.brand || undefined,
      unit: (row.unit || 'piece').toLowerCase(),
      currency,
      retailPriceMinor: money('Retail price', row.retailprice, true),
      moq: int('MOQ', row.moq) ?? 1,
      samplePriceMinor: money('Sample price', row.sampleprice, false) ?? null,
      wholesaleTiers: tiers,
      hsCode: row.hscode || undefined,
      weightGrams: int('Weight (g)', row.weightg),
      leadTimeDays: int('Lead time (days)', row.leadtimedays),
      originRegion: row.originregion || undefined,
      allowedMarkets: list(row.markets ?? '').map((m) => m.toUpperCase()),
      incoterms: list(row.incoterms ?? '').map((m) => m.toUpperCase()),
      certifications: list(row.certifications ?? ''),
    };
    const parsed = CreateProductSchema.safeParse(candidate);
    if (!parsed.success)
      for (const i of parsed.error.issues)
        errors.push(`${i.path.join('.') || 'row'}: ${i.message}`);
    return errors.length ? { errors } : parsed.data!;
  }

  async import(
    p: AuthenticatedPrincipal,
    companyId: string,
    fileName: string,
    contentBase64: string,
    dryRun: boolean,
  ) {
    const company = await this.access.company(companyId);
    this.authz.assert(p, 'products.create', this.access.scope(company, companyId));
    if (!dryRun) await this.access.writableClass(company.classId);
    const text = Buffer.from(contentBase64, 'base64').toString('utf8');
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    const delimiter =
      (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
    let records: Record<string, string>[];
    try {
      records = parseCsv(text, {
        bom: true,
        delimiter,
        columns: (h: string[]) => h.map((x) => normalizeHeader(x).replace(/[^a-z0-9]/g, '')),
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true,
      }) as Record<string, string>[];
    } catch (err) {
      throw Invalid(`Could not read the CSV file: ${(err as Error).message}`);
    }
    if (records.length === 0) throw Invalid('The file has no data rows');
    if (records.length > MAX_ROWS) throw Invalid(`At most ${MAX_ROWS} products per import`);
    if (!('sku' in records[0]!) || !('nameen' in records[0]!))
      throw Invalid('Missing required columns: SKU, Name (EN)', { expected: PRODUCT_CSV_COLUMNS });

    const seen = new Map<string, number>();
    const db = this.firebase.firestore;
    const results: {
      rowNumber: number;
      sku: string;
      status: 'VALID' | 'CREATED' | 'ERROR';
      errors: string[];
      productId?: string;
    }[] = [];
    for (const [i, row] of records.entries()) {
      const rowNumber = i + 2;
      const input = this.rowToInput(row);
      const sku = (row.sku ?? '').toUpperCase();
      if ('errors' in input) {
        results.push({ rowNumber, sku, status: 'ERROR', errors: input.errors });
        continue;
      }
      const errors: string[] = [];
      if (seen.has(input.sku)) errors.push(`sku: duplicate of row ${seen.get(input.sku)}`);
      seen.set(input.sku, rowNumber);
      if ((await db.collection('skuKeys').doc(skuKeyId(companyId, input.sku)).get()).exists)
        errors.push('sku: already used in this company');
      const cat = await db.collection('categories').doc(input.categoryId).get();
      if (!cat.exists || cat.get('active') === false)
        errors.push(`category: unknown "${input.categoryId}"`);
      if (errors.length) {
        results.push({ rowNumber, sku, status: 'ERROR', errors });
        continue;
      }
      if (dryRun) {
        results.push({ rowNumber, sku, status: 'VALID', errors: [] });
        continue;
      }
      try {
        const created = await this.products.create(p, companyId, input, 'product.imported');
        results.push({ rowNumber, sku, status: 'CREATED', errors: [], productId: created.id });
      } catch (err) {
        results.push({ rowNumber, sku, status: 'ERROR', errors: [(err as Error).message] });
      }
    }
    const count = (s: string) => results.filter((r) => r.status === s).length;
    return {
      dryRun,
      summary: {
        total: results.length,
        valid: count('VALID'),
        created: count('CREATED'),
        errors: count('ERROR'),
      },
      results,
    };
  }

  async export(p: AuthenticatedPrincipal, companyId: string): Promise<string> {
    const company = await this.access.company(companyId);
    this.authz.assert(p, 'company.read', this.access.scope(company, companyId));
    const snap = await this.firebase.firestore
      .collection('products')
      .where('companyId', '==', companyId)
      .limit(5000)
      .get();
    const header = [...PRODUCT_CSV_COLUMNS, 'Status', 'Stock available', 'Display price'];
    const lines = snap.docs
      .map((d) => d.data() as ProductDoc)
      .filter((x) => x.status !== 'ARCHIVED')
      .map((x) => {
        const c = x.currency;
        return [
          x.sku,
          x.name.en,
          x.name.vi ?? '',
          x.description.en ?? '',
          x.description.vi ?? '',
          x.categoryId,
          x.brand ?? '',
          x.unit,
          c,
          decimal(x.retailPriceMinor, c),
          x.moq,
          decimal(x.samplePriceMinor as number | null, c),
          x.wholesaleTiers.map((t) => `${t.minQty}:${decimal(t.unitPriceMinor, c)}`).join('; '),
          x.hsCode ?? '',
          x.weightGrams ?? '',
          x.leadTimeDays ?? '',
          x.originRegion ?? '',
          (x.allowedMarkets as string[]).join('; '),
          (x.incoterms as string[]).join('; '),
          (x.certifications as string[]).join('; '),
          x.status,
          x.stockAvailable,
          formatMoney(x.retailPriceMinor, c, 'en'),
        ]
          .map(csvCell)
          .join(',');
      });
    return '﻿' + [header.map(csvCell).join(','), ...lines].join('\n') + '\n';
  }
}
