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

// ---------- phase 3: catalogue, products, inventory ----------
import { INVENTORY_TX_TYPES as _TX, PRODUCT_UNITS as _UNITS } from '@vgtrade/types';

const LocalizedRequired = (max: number) =>
  z.object({ en: z.string().trim().min(1).max(max), vi: z.string().trim().max(max).optional() });
const LocalizedOpt = (max: number) =>
  z.object({
    en: z.string().trim().max(max).optional(),
    vi: z.string().trim().max(max).optional(),
  });

export const CreateCategorySchema = z.object({
  slug: SlugSchema,
  name: LocalizedRequired(120),
  parentId: IdSchema.nullable().optional(),
  order: z.number().int().min(0).max(10_000).default(0),
  /** Food/agri categories: lot number and expiry date required on receipt (FEFO). */
  requiresLot: z.boolean().default(false),
  /** Conditional goods need extra review before live trading (spec 5). */
  restricted: z.boolean().default(false),
});
export const UpdateCategorySchema = CreateCategorySchema.omit({ slug: true })
  .partial()
  .extend({ active: z.boolean().optional() });

export const UpsertMarketSchema = z.object({
  name: LocalizedRequired(80),
  currency: CurrencySchema,
  languages: z
    .array(z.string().regex(/^[a-z]{2}$/))
    .min(1)
    .max(5),
  notes: z.string().trim().max(2000).optional(),
  active: z.boolean().default(true),
});

export const SkuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(2)
  .max(40)
  .regex(/^[A-Z0-9][A-Z0-9._-]*$/, 'SKU: letters, digits, dot, dash, underscore');

export const WholesaleTierSchema = z.object({
  minQty: z.number().int().min(1).max(10_000_000),
  unitPriceMinor: AmountMinorSchema,
});

export const VariantSchema = z.object({
  sku: SkuSchema,
  options: z
    .record(z.string().trim().min(1).max(30), z.string().trim().min(1).max(60))
    .refine((o) => Object.keys(o).length <= 4, 'At most 4 options'),
  retailPriceMinor: AmountMinorSchema.optional(),
});

const ProductContentShape = {
  name: LocalizedRequired(200),
  description: LocalizedOpt(8000).optional(),
  brand: z.string().trim().max(80).optional(),
  categoryId: IdSchema,
  unit: z.enum(_UNITS),
  originRegion: z.string().trim().max(120).optional(),
  hsCode: z
    .string()
    .trim()
    .regex(/^\d{4}(\.?\d{2}){0,3}$/, 'HS code: 4–10 digits')
    .optional()
    .or(z.literal('')),
  weightGrams: z.number().int().min(0).max(100_000_000).optional(),
  dimensionsCm: z
    .object({
      l: z.number().min(0).max(10_000),
      w: z.number().min(0).max(10_000),
      h: z.number().min(0).max(10_000),
    })
    .optional(),
  leadTimeDays: z.number().int().min(0).max(365).optional(),
  productionCapacity: z.string().trim().max(300).optional(),
  certifications: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  allowedMarkets: z.array(MarketSchema).max(16).optional(),
  incoterms: z.array(IncotermSchema).max(11).optional(),
  videoUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional()
    .or(z.literal('')),
  variants: z.array(VariantSchema).max(50).optional(),
  preorder: z.boolean().optional(),
  lowStockThreshold: z.number().int().min(0).max(1_000_000).optional(),
};

const ProductPriceShape = {
  currency: CurrencySchema,
  retailPriceMinor: AmountMinorSchema,
  wholesaleTiers: z.array(WholesaleTierSchema).max(10).optional(),
  moq: z.number().int().min(1).max(10_000_000),
  samplePriceMinor: AmountMinorSchema.nullable().optional(),
};

function tiersValid(v: {
  wholesaleTiers?: { minQty: number; unitPriceMinor: number }[];
  retailPriceMinor?: number;
}) {
  const tiers = [...(v.wholesaleTiers ?? [])].sort((a, b) => a.minQty - b.minQty);
  if (new Set(tiers.map((t) => t.minQty)).size !== tiers.length) return false;
  // larger quantities must never cost more per unit
  return tiers.every((t, i) => i === 0 || t.unitPriceMinor <= tiers[i - 1]!.unitPriceMinor);
}

export const CreateProductSchema = z
  .object({ sku: SkuSchema, ...ProductContentShape, ...ProductPriceShape })
  .refine(tiersValid, {
    message: 'Wholesale tiers need distinct quantities and non-increasing prices',
    path: ['wholesaleTiers'],
  });
export type CreateProductInput = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = z
  .object({ ...ProductContentShape, ...ProductPriceShape })
  .partial()
  .refine(tiersValid, {
    message: 'Wholesale tiers need distinct quantities and non-increasing prices',
    path: ['wholesaleTiers'],
  });
export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;

/** Fields that only change pricing – editable after approval with pricing.manage. */
export const PRICE_FIELDS = [
  'currency',
  'retailPriceMinor',
  'wholesaleTiers',
  'moq',
  'samplePriceMinor',
] as const;
/** Operational fields – editable after approval with products.update. */
export const OPERATIONAL_FIELDS = ['preorder', 'lowStockThreshold', 'leadTimeDays'] as const;

export const ProductCostSchema = z.object({
  costPriceMinor: AmountMinorSchema,
  variantCosts: z.record(SkuSchema, AmountMinorSchema).optional(),
});

export const ProductReviewSchema = z.object({ comment: z.string().trim().max(2000).optional() });

export const ProductImageSchema = z.object({
  contentBase64: z
    .string()
    .min(1)
    .max(Math.ceil((2 * 1024 * 1024 * 4) / 3) + 4, 'Image is larger than 2 MB'),
});
export const PRODUCT_MAX_IMAGES = 8;

export const ProductImportSchema = ImportFileSchema.extend({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/\.csv$/i, 'Only .csv files are supported'),
  dryRun: z.boolean().default(true),
});

export const CreateWarehouseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(20)
    .regex(/^[A-Z0-9-]+$/),
  address: z.string().trim().max(300).optional(),
  country: z.string().length(2).toUpperCase().default('VN'),
});

export const InventoryTxSchema = z
  .object({
    type: z.enum(_TX),
    warehouseId: IdSchema,
    sku: SkuSchema,
    /** Positive for every type except ADJUSTMENT, which may be negative. */
    quantity: z
      .number()
      .int()
      .min(-10_000_000)
      .max(10_000_000)
      .refine((q) => q !== 0, 'Quantity cannot be 0'),
    lotNumber: z.string().trim().max(60).optional(),
    mfgDate: z.iso.date().optional(),
    expiryDate: z.iso.date().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.type === 'ADJUSTMENT' || v.quantity > 0, {
    message: 'Quantity must be positive',
    path: ['quantity'],
  })
  .refine((v) => !v.mfgDate || !v.expiryDate || v.expiryDate > v.mfgDate, {
    message: 'Expiry must be after manufacture date',
    path: ['expiryDate'],
  });
export type InventoryTxInput = z.infer<typeof InventoryTxSchema>;

export const ReservationSchema = z.object({
  sku: SkuSchema,
  quantity: z.number().int().min(1).max(10_000_000),
  reference: z.string().trim().min(1).max(120),
});

export const ProductListQuerySchema = PaginationQuerySchema.extend({
  status: z
    .enum([
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'APPROVED',
      'PUBLISHED',
      'REJECTED',
      'SUSPENDED',
      'OUT_OF_STOCK',
      'ARCHIVED',
    ])
    .optional(),
});

// ---------- phase 4: marketplace ----------
export const MARKETPLACE_SORTS = ['relevance', 'price_asc', 'price_desc', 'newest'] as const;

const decimalString = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/, 'Use a decimal number')
  .optional();

export const MarketplaceSearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: IdSchema.optional(),
  market: z.string().trim().toUpperCase().length(2).optional(),
  currency: CurrencySchema.default('USD'),
  minPrice: decimalString,
  maxPrice: decimalString,
  moqMax: z.coerce.number().int().min(1).optional(),
  certified: z.enum(['true', 'false']).optional(),
  inStock: z.enum(['true', 'false']).optional(),
  supplier: z.string().trim().max(80).optional(),
  sort: z.enum(MARKETPLACE_SORTS).default('relevance'),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
});
export type MarketplaceSearch = z.infer<typeof MarketplaceSearchSchema>;

export const SupplierSearchSchema = z.object({
  q: z.string().trim().max(80).optional(),
  industry: z.string().trim().max(40).optional(),
  market: z.string().trim().toUpperCase().length(2).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
});

/** Rates as decimal strings: units of currency per 1 USD, up to 6 decimals. */
export const ExchangeRatesSchema = z.object({
  rates: z.partialRecord(
    CurrencySchema,
    z
      .string()
      .trim()
      .regex(/^\d{1,9}(\.\d{1,6})?$/, 'Up to 6 decimals'),
  ),
  source: z.string().trim().max(120).default('manual'),
});

// ---------- phase 5: B2C commerce ----------
export const SHIPPING_METHODS = ['EXPRESS', 'STANDARD'] as const;
export const CARRIERS = ['DHL', 'FEDEX', 'UPS', 'EMS', 'VNPOST'] as const;
/** Live methods exist so they can be refused explicitly in TRAINING mode (T23). */
export const PAYMENT_METHODS = [
  'SIMULATED_CARD',
  'SIMULATED_BANK_TRANSFER',
  'PAYPAL_SANDBOX',
  'PAYPAL_LIVE',
  'CARD_LIVE',
] as const;

export const AddCartItemSchema = z.object({
  productId: IdSchema,
  sku: SkuSchema.optional(),
  quantity: z.number().int().min(1).max(100_000),
});
export const UpdateCartItemSchema = z.object({ quantity: z.number().int().min(0).max(100_000) });

export const AddressSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  company: z.string().trim().max(120).optional(),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(100),
  region: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().min(2).max(20),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'ISO country code'),
  phone: z.string().trim().min(6).max(30),
  email: EmailSchema,
});
export type Address = z.infer<typeof AddressSchema>;

export const CheckoutSchema = z.object({
  address: AddressSchema,
  shippingMethod: z.enum(SHIPPING_METHODS).default('STANDARD'),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentCurrency: CurrencySchema.default('USD'),
  note: z.string().trim().max(500).optional(),
  /** At most one voucher is applied per seller; the server computes every discount. */
  voucherCodes: z.array(z.string().trim().toUpperCase().max(20)).max(10).default([]),
});
export type CheckoutInput = z.infer<typeof CheckoutSchema>;

export const ShippingQuoteSchema = z.object({
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  shippingMethod: z.enum(SHIPPING_METHODS).default('STANDARD'),
  paymentCurrency: CurrencySchema.default('USD'),
  /** Comma-separated voucher codes. */
  vouchers: z
    .string()
    .max(220)
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 10),
    ),
});

export const SimulatePaymentSchema = z.object({ outcome: z.enum(['SUCCESS', 'FAILURE']) });
export const ShipOrderSchema = z.object({ carrier: z.enum(CARRIERS) });
export const CancelOrderSchema = z.object({ reason: z.string().trim().max(500).optional() });
export const ReturnRequestSchema = z.object({ reason: z.string().trim().min(5).max(1000) });
export const RefundSchema = z.object({
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  reason: z.string().trim().min(3).max(500),
});
export const ReviewSchema = z.object({
  productId: IdSchema,
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});
export const OrderListQuerySchema = z.object({
  status: z
    .enum([
      'PENDING',
      'CONFIRMED',
      'PROCESSING',
      'COMPLETED',
      'CANCELLED',
      'RETURN_REQUESTED',
      'RETURNED',
    ])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// ---------- phase 6: B2B (RFQ, quotations, chat) ----------
import { PAYMENT_TERMS as _PT, RFQ_TYPES as _RT, SHIPPING_MODES as _SM } from '@vgtrade/types';

const shortText = (max: number) => z.string().trim().max(max);

export const CreateRfqSchema = z.object({
  type: z.enum(_RT).default('STANDARD'),
  productName: shortText(200).min(3),
  categoryId: IdSchema,
  quantity: z.number().int().min(1).max(100_000_000),
  unit: z.enum([
    'piece',
    'box',
    'pack',
    'bag',
    'bottle',
    'kg',
    'tonne',
    'set',
    'carton',
    'pallet',
    'metre',
    'litre',
  ]),
  specifications: shortText(4000).min(10),
  qualityRequirements: shortText(2000).optional(),
  targetPrice: z.object({ amountMinor: AmountMinorSchema, currency: CurrencySchema }).optional(),
  destinationCountry: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  destinationPort: shortText(120).optional(),
  shippingMode: z.enum(_SM).default('SEA_LCL'),
  preferredIncoterm: IncotermSchema.optional(),
  certificationsRequired: z.array(shortText(80).min(1)).max(10).default([]),
  deliveryDeadline: z.iso.date().optional(),
  oem: z
    .object({
      customLogo: z.boolean().default(false),
      customPackaging: z.boolean().default(false),
      customFormula: z.boolean().default(false),
      designNotes: shortText(2000).optional(),
    })
    .optional(),
  /** Restrict to one supplier (from a product / store page); otherwise matched + public board. */
  invitedCompanyId: IdSchema.optional(),
  productId: IdSchema.optional(),
  validDays: z.number().int().min(1).max(90).default(30),
});
export type CreateRfqInput = z.infer<typeof CreateRfqSchema>;

export const QuotationItemSchema = z.object({
  productId: IdSchema.optional(),
  description: shortText(300).min(2),
  quantity: z.number().int().min(1).max(100_000_000),
  unit: shortText(20).min(1),
  unitPriceMinor: AmountMinorSchema,
});

export const QuotationDraftSchema = z.object({
  currency: CurrencySchema,
  items: z.array(QuotationItemSchema).min(1).max(30),
  freightMinor: AmountMinorSchema.default(0),
  insuranceMinor: AmountMinorSchema.default(0),
  developmentCostMinor: AmountMinorSchema.default(0),
  incoterm: IncotermSchema,
  namedPlace: shortText(120).min(2),
  validUntil: z.iso.date(),
  paymentTerms: z.enum(_PT),
  leadTimeDays: z.number().int().min(1).max(365),
  sample: z
    .object({
      available: z.boolean(),
      priceMinor: AmountMinorSchema.optional(),
      quantity: z.number().int().min(1).max(1000).optional(),
    })
    .default({ available: false }),
  terms: shortText(4000).optional(),
});
export type QuotationDraft = z.infer<typeof QuotationDraftSchema>;

export const CounterOfferSchema = z.object({
  message: shortText(2000).min(3),
  targetUnitPriceMinor: AmountMinorSchema.optional(),
});
export const AcceptQuotationSchema = z.object({ version: z.number().int().min(1) });

export const StartConversationSchema = z.object({
  companyId: IdSchema,
  productId: IdSchema.optional(),
  rfqId: IdSchema.optional(),
  message: shortText(4000).min(1),
});
export const SendMessageSchema = z.object({
  text: shortText(4000).min(1),
  link: z
    .object({ type: z.enum(['PRODUCT', 'QUOTATION', 'RFQ', 'ORDER']), id: IdSchema })
    .optional(),
});
export const ReportSchema = z.object({ reason: shortText(500).min(3) });

// ---------- phase 7: Education Center ----------
import { LEADERBOARD_CRITERIA as _LC, SCENARIO_LIBRARY as _SL } from '@vgtrade/types';

const I18nTextSchema = z.object({
  en: z.string().trim().min(1).max(300),
  vi: z.string().trim().max(300).optional(),
});

export const SimulationConfigSchema = z
  .object({
    initialCapitalMinor: AmountMinorSchema.max(100_000_000_00),
    adBudgetMinor: AmountMinorSchema,
    weeks: z.number().int().min(1).max(30).default(15),
    rounds: z.number().int().min(1).max(20).default(5),
    markets: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(20)
      .default([]),
    competitionLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
    leaderboardVisible: z.boolean().default(false),
    publishedCriteria: z.array(z.enum(_LC)).default([..._LC]),
    weights: z.partialRecord(z.enum(_LC), z.number().int().min(0).max(100)).default({}),
    /** AI requests per company per month for this class (unset = platform default). */
    aiQuotaPerCompany: z.number().int().min(0).max(10_000).optional(),
  })
  .refine((c) => c.adBudgetMinor <= c.initialCapitalMinor, {
    message: 'The advertising budget is a limit within the initial capital, not extra funding',
    path: ['adBudgetMinor'],
  });
export type SimulationConfigInput = z.infer<typeof SimulationConfigSchema>;

export const AssignmentSchema = z.object({
  week: z.number().int().min(1).max(30),
  title: I18nTextSchema,
  description: z.string().trim().max(4000).default(''),
  deliverable: z.string().trim().max(300).default(''),
  type: z.enum(['TEAM', 'INDIVIDUAL']),
  dueAt: z.iso.datetime({ offset: true }),
  criteria: z.array(z.string().min(1).max(40)).max(10).default([]),
  maxFiles: z.number().int().min(0).max(5).default(3),
});
export type AssignmentInput = z.infer<typeof AssignmentSchema>;
export const ApplyPlanSchema = z.object({ startDate: z.iso.date() });

export const SubmissionSchema = z.object({
  text: z.string().trim().max(20_000).default(''),
  links: z
    .array(z.url({ protocol: /^https?$/ }).max(500))
    .max(10)
    .default([]),
});
export const SubmissionFileSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  contentBase64: z.string().min(1).max(7_000_000),
});

export const RubricSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    criteria: z
      .array(
        z.object({
          key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{1,39}$/),
          name: I18nTextSchema,
          weightBps: z.number().int().min(0).max(10_000),
          clo: z.array(z.string().trim().min(1).max(20)).max(10).default([]),
          plo: z.array(z.string().trim().min(1).max(20)).max(10).default([]),
        }),
      )
      .min(1)
      .max(20),
  })
  .refine((r) => r.criteria.reduce((s, c) => s + c.weightBps, 0) === 10_000, {
    message: 'Criterion weights must add up to 100%',
    path: ['criteria'],
  })
  .refine((r) => new Set(r.criteria.map((c) => c.key)).size === r.criteria.length, {
    message: 'Criterion keys must be unique',
    path: ['criteria'],
  });
export type RubricInput = z.infer<typeof RubricSchema>;

export const GradeSchema = z.object({
  scores: z.record(z.string(), z.number().min(0).max(10)),
  feedback: z.string().trim().max(4000).default(''),
  members: z
    .array(
      z.object({
        uid: z.string().min(1).max(128),
        contributionPct: z.number().int().min(0).max(120),
        comment: z.string().trim().max(1000).optional(),
      }),
    )
    .max(20)
    .default([]),
});
export type GradeInput = z.infer<typeof GradeSchema>;

const _scenarioKeys = _SL.map((s) => s.key) as [string, ...string[]];
export const ScenarioSchema = z.object({
  templateKey: z.enum(_scenarioKeys).optional(),
  title: I18nTextSchema,
  description: z.string().trim().min(5).max(4000),
  effects: z.partialRecord(
    z.enum([
      'demandPct',
      'materialCostPct',
      'fxPct',
      'logisticsCostPct',
      'competitorPriceCutPct',
      'discountRequestPct',
      'customsDelayDays',
    ]),
    z.number().int().min(-90).max(300),
  ),
  companyIds: z.array(IdSchema).max(50).default([]),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  endsAt: z.iso.datetime({ offset: true }).optional(),
});
export type ScenarioInput = z.infer<typeof ScenarioSchema>;

// ---------- phase 8: AI ----------
import { AI_NEGOTIATION_STYLES as _NS } from '@vgtrade/types';

export const CoachSchema = z.object({
  question: z.string().trim().min(3).max(2000),
  sessionId: IdSchema.optional(),
});
export const DescribeProductSchema = z.object({
  targetMarket: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  tone: z.enum(['PROFESSIONAL', 'FRIENDLY', 'PREMIUM']).default('PROFESSIONAL'),
});
export const TranslateSchema = z.object({
  text: z.string().trim().min(1).max(5000),
  to: z.enum(['en', 'vi']),
});
export const AiBuyerSchema = z.object({
  templateKey: z.string().max(40).optional(),
  name: z.string().trim().min(2).max(80),
  company: z.string().trim().min(2).max(120),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  style: z.enum(_NS),
  difficulty: z.number().int().min(1).max(3),
  budgetPct: z.number().int().min(40).max(120),
  focus: z.string().trim().min(3).max(300),
  requirements: z.string().trim().max(1000).default(''),
  certifications: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
});
export type AiBuyerInput = z.infer<typeof AiBuyerSchema>;
export const AiBuyerRfqSchema = z.object({
  companyId: IdSchema,
  productId: IdSchema.optional(),
  quantity: z.number().int().min(1).max(10_000_000).optional(),
});

// ---------- phase 9: marketing, CRM, administration ----------
import { CRM_STAGES as _CS, CUSTOMER_TYPES as _CT } from '@vgtrade/types';

export const VoucherCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,20}$/, 'Use 4–20 letters or digits');

export const VoucherSchema = z
  .object({
    code: VoucherCodeSchema,
    type: z.enum(['PERCENT', 'FIXED']),
    /** PERCENT: whole percent off. */
    percent: z.number().int().min(1).max(90).optional(),
    /** FIXED: amount off; also the currency of minOrderMinor / maxDiscountMinor. */
    amountMinor: AmountMinorSchema.min(1).optional(),
    currency: CurrencySchema.default('USD'),
    minOrderMinor: AmountMinorSchema.default(0),
    maxDiscountMinor: AmountMinorSchema.min(1).optional(),
    usageLimit: z.number().int().min(1).max(100_000),
    perBuyerLimit: z.number().int().min(1).max(100).default(1),
    productIds: z.array(IdSchema).max(50).default([]),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
  })
  .refine((v) => (v.type === 'PERCENT' ? v.percent !== undefined : v.amountMinor !== undefined), {
    message: 'Enter the percentage or the amount of the discount',
    path: ['percent'],
  })
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'The end must be after the start',
    path: ['endsAt'],
  });
export type VoucherInput = z.infer<typeof VoucherSchema>;
export const VoucherStatusSchema = z.object({ status: z.enum(['ACTIVE', 'PAUSED']) });

export const AdCampaignSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    productIds: z.array(IdSchema).min(1).max(20),
    keywords: z.array(z.string().trim().min(2).max(60)).max(20).default([]),
    markets: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(30)
      .default([]),
    /** Cost per click and total budget in USD cents of VIRTUAL money. */
    bidMinor: z.number().int().min(1).max(10_000),
    budgetMinor: z.number().int().min(100).max(100_000_000),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
  })
  .refine((c) => c.budgetMinor >= c.bidMinor, {
    message: 'The budget must cover at least one click',
    path: ['budgetMinor'],
  })
  .refine((c) => new Date(c.endsAt) > new Date(c.startsAt), {
    message: 'The end must be after the start',
    path: ['endsAt'],
  });
export type AdCampaignInput = z.infer<typeof AdCampaignSchema>;
export const AdCampaignStatusSchema = z.object({ status: z.enum(['ACTIVE', 'PAUSED', 'ENDED']) });
export const AdServeQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: IdSchema.optional(),
  market: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  currency: CurrencySchema.default('USD'),
});

export const LeadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  organisation: z.string().trim().max(160).optional(),
  type: z.enum(_CT),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  interest: z.string().trim().max(300).optional(),
  valueUsdMinor: AmountMinorSchema.default(0),
  assigneeUid: z.string().min(1).max(128).nullable().optional(),
  nextFollowUpAt: z.iso.date().nullable().optional(),
});
export type LeadInput = z.infer<typeof LeadSchema>;
// no default here: an absent value must not reset the stored one
export const LeadPatchSchema = LeadSchema.extend({ valueUsdMinor: AmountMinorSchema }).partial();
export const LeadStageSchema = z.object({
  stage: z.enum(_CS),
  reason: z.string().trim().max(500).optional(),
});
export const LeadActivitySchema = z.object({
  type: z.enum(['NOTE', 'CALL', 'EMAIL', 'MEETING', 'TASK']),
  text: z.string().trim().min(1).max(2000),
});

export const ResolveReportSchema = z.object({
  action: z.enum(['DISMISS', 'REMOVE_MESSAGE', 'BLOCK_CONVERSATION', 'SUSPEND_PRODUCT']),
  note: z.string().trim().min(3).max(500),
});
export const CompanyStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(3).max(500),
});
