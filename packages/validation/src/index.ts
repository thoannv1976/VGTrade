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
  studentId: z
    .string()
    .trim()
    .min(1, 'Student ID is required')
    .max(40)
    .regex(
      /^[A-Za-z0-9._-]+$/,
      'Student ID may only contain letters, digits, dot, dash, underscore',
    ),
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

export const CreateFacultySchema = z.object({
  name: z.string().trim().min(2).max(200),
  code: z.string().trim().min(1).max(30),
});

export const CreateSemesterSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(120),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
  })
  .refine((v) => v.endDate > v.startDate, {
    message: 'endDate must be after startDate',
    path: ['endDate'],
  });

export const CreateCourseSchema = z.object({
  code: z.string().trim().min(2).max(30),
  name: z.string().trim().min(2).max(200),
  facultyId: IdSchema.optional(),
  credits: z.number().int().min(0).max(20).optional(),
});

export const CreateClassSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(200),
  semesterId: IdSchema,
  courseId: IdSchema,
  teamSizeMin: z.number().int().min(1).max(20).default(4),
  teamSizeMax: z.number().int().min(1).max(20).default(8),
});

export const UpdateClassStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'LOCKED', 'ARCHIVED']),
});

/** Roles that can be granted through POST /memberships (platform roles use custom claims). */
export const GRANTABLE_ROLES = [
  'UNIVERSITY_ADMIN',
  'FACULTY_ADMIN',
  'LECTURER',
  'TEACHING_ASSISTANT',
  'STUDENT',
] as const;

export const GrantMembershipSchema = z
  .object({
    userId: IdSchema.optional(),
    email: EmailSchema.optional(),
    fullName: z.string().trim().min(1).max(120).optional(),
    scopeType: z.enum(['UNIVERSITY', 'FACULTY', 'CLASS']),
    scopeId: IdSchema,
    roles: z.array(z.enum(GRANTABLE_ROLES)).min(1).max(5),
  })
  .refine((v) => Boolean(v.userId) !== Boolean(v.email), {
    message: 'Provide exactly one of userId or email',
    path: ['userId'],
  });
export type GrantMembershipInput = z.infer<typeof GrantMembershipSchema>;

export const SetPlatformRolesSchema = z.object({
  roles: z
    .array(
      z.enum(['SUPER_ADMIN', 'PLATFORM_ADMIN', 'MODERATOR', 'PLATFORM_FINANCE', 'SUPPORT_AGENT']),
    )
    .max(5),
});

export const UpdateMeSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  preferredLanguage: LocaleSchema.optional(),
});

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 1500;

export const ImportFileSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/\.(csv|xlsx)$/i, 'Only .csv or .xlsx files are supported'),
  contentBase64: z
    .string()
    .min(1)
    .max(Math.ceil((IMPORT_MAX_BYTES * 4) / 3) + 4, 'File is larger than 2 MB'),
});

// ---------- phase 2: teams, companies, stores ----------
import {
  COMPANY_POSITIONS as _POSITIONS,
  INDUSTRIES as _INDUSTRIES,
  MARKETS as _MARKETS,
  STORE_SECTION_TYPES as _SECTIONS,
  STORE_TEMPLATES as _TEMPLATES,
  TEAM_FORMATION_MODES as _MODES,
} from '@vgtrade/types';

export const PositionSchema = z.enum(_POSITIONS);
export const IndustrySchema = z.enum(_INDUSTRIES);
export const MarketSchema = z.enum(_MARKETS);

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional();
const UrlSchema = z.url({ protocol: /^https?$/ }).max(500);

export const UpdateClassSettingsSchema = z.object({
  teamFormation: z.enum(_MODES).optional(),
  teamSizeMin: z.number().int().min(1).max(20).optional(),
  teamSizeMax: z.number().int().min(1).max(20).optional(),
});

export const CreateTeamSchema = z.object({
  name: text(60).min(2),
  companyName: text(120).min(2).optional(),
});

export const JoinTeamSchema = z.object({ joinCode: text(12).min(4).toUpperCase() });
export const AutoSplitSchema = z.object({ teamSize: z.number().int().min(1).max(20).optional() });
export const AddTeamMemberSchema = z.object({
  userId: IdSchema,
  positions: z.array(PositionSchema).max(7).default([]),
});

export const AssignPositionsSchema = z.object({ positions: z.array(PositionSchema).max(7) });

/** Company-scope permissions a lecturer may grant or revoke per member. */
export const ADJUSTABLE_COMPANY_PERMISSIONS = [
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
] as const;

export const MemberPermissionsSchema = z.object({
  grantedPermissions: z.array(z.enum(ADJUSTABLE_COMPANY_PERMISSIONS)).max(20).default([]),
  revokedPermissions: z.array(z.enum(ADJUSTABLE_COMPANY_PERMISSIONS)).max(20).default([]),
});

/** Company profile (spec 11.1). Training companies cannot claim verified certificates. */
export const UpdateCompanyProfileSchema = z.object({
  name: text(120).min(2).optional(),
  nameVi: optText(120),
  slogan: optText(160),
  industry: IndustrySchema.optional(),
  mainProducts: optText(500),
  introduction: optText(4000),
  vision: optText(1000),
  mission: optText(1000),
  coreValues: optText(1000),
  address: optText(300),
  website: UrlSchema.optional().or(z.literal('')),
  contactEmail: EmailSchema.optional().or(z.literal('')),
  contactPhone: optText(40),
  productionCapacity: optText(1000),
  targetMarkets: z.array(MarketSchema).max(16).optional(),
  certifications: z.array(text(120).min(1)).max(20).optional(),
  tradePolicies: optText(4000),
});
export type CompanyProfileInput = z.infer<typeof UpdateCompanyProfileSchema>;

/** Business model canvas + export plan (week 4 deliverable). */
export const PLAN_FIELDS = [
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
export const UpdatePlanSchema = z.object(
  Object.fromEntries(PLAN_FIELDS.map((f) => [f, optText(4000)])) as Record<
    (typeof PLAN_FIELDS)[number],
    z.ZodOptional<z.ZodString>
  >,
);
export const ReviewPlanSchema = z.object({ comment: optText(2000) });

const LocalizedOptional = z.object({ en: optText(4000), vi: optText(4000) });

export const StoreSectionSchema = z.object({
  type: z.enum(_SECTIONS),
  enabled: z.boolean().default(true),
  title: LocalizedOptional.optional(),
  body: LocalizedOptional.optional(),
  videoUrl: UrlSchema.optional().or(z.literal('')),
});

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #RRGGBB colour');

export const UpdateStoreSchema = z.object({
  slug: SlugSchema.optional(),
  template: z.enum(_TEMPLATES).optional(),
  theme: z.object({ primaryColor: HexColorSchema, accentColor: HexColorSchema }).optional(),
  tagline: LocalizedOptional.optional(),
  sections: z
    .array(StoreSectionSchema)
    .max(_SECTIONS.length)
    .refine(
      (s) => new Set(s.map((x) => x.type)).size === s.length,
      'Each section type may appear once',
    )
    .optional(),
});

export const ASSET_KINDS = ['logo', 'banner', 'cover'] as const;
export const ASSET_MAX_BYTES = 2 * 1024 * 1024;
export const UploadAssetSchema = z.object({
  kind: z.enum(ASSET_KINDS),
  contentBase64: z
    .string()
    .min(1)
    .max(Math.ceil((ASSET_MAX_BYTES * 4) / 3) + 4, 'Image is larger than 2 MB'),
});
