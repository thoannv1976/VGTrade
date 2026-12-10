/**
 * @vgtrade/validation – Zod schemas shared by web forms and API DTOs.
 */
import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  APP_MODES,
  COMPANY_POSITIONS,
  CURRENCIES,
  INCOTERMS_2020,
  SCOPE_TYPES,
  SUPPORTED_LOCALES,
  SYSTEM_ROLES,
} from '@vgtrade/types';

// ---------- primitives ----------
export const IdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid id');

export const SlugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, digits and dashes');

export const EmailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const CurrencySchema = z.enum(CURRENCIES);
export const IncotermSchema = z.enum(INCOTERMS_2020);
export const AppModeSchema = z.enum(APP_MODES);
export const LocaleSchema = z.enum(SUPPORTED_LOCALES);
export const RoleSchema = z.enum([...SYSTEM_ROLES, ...COMPANY_POSITIONS]);
export const ScopeTypeSchema = z.enum(SCOPE_TYPES);
export const AccountStatusSchema = z.enum(ACCOUNT_STATUSES);

/** Integer minor units – never floats. */
export const AmountMinorSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const MoneySchema = z.object({
  amountMinor: AmountMinorSchema,
  currency: CurrencySchema,
});

export const LocalizedTextSchema = z
  .object({ en: z.string().trim().min(1).max(2000) })
  .catchall(z.string().trim().max(2000));

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(500).optional(),
});

// ---------- student import (spec 10.1) ----------
export const COMPANY_POSITION_ALIASES: Record<string, (typeof COMPANY_POSITIONS)[number]> = {
  CEO: 'COMPANY_CEO',
  CMO: 'COMPANY_CMO',
  CSO: 'COMPANY_CSO',
  COO: 'COMPANY_COO',
  CFO: 'COMPANY_CFO',
  CPO: 'COMPANY_CPO',
  CTO: 'COMPANY_CTO',
};

export const StudentImportRowSchema = z.object({
  studentId: z.string().trim().min(1, 'Student ID is required').max(40),
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  email: EmailSchema,
  group: z.string().trim().max(60).optional(),
  company: z.string().trim().max(120).optional(),
  role: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .refine((v) => !v || v in COMPANY_POSITION_ALIASES, {
      message: 'Role must be one of CEO, CMO, CSO, COO, CFO, CPO, CTO',
    }),
});
export type StudentImportRow = z.infer<typeof StudentImportRowSchema>;

// ---------- organisation ----------
export const CreateUniversitySchema = z.object({
  name: z.string().trim().min(2).max(200),
  shortName: z.string().trim().min(2).max(20),
  slug: SlugSchema,
  country: z.string().length(2).default('VN'),
});

export const UpdateUserStatusSchema = z.object({
  status: AccountStatusSchema,
  reason: z.string().trim().max(500).optional(),
});
