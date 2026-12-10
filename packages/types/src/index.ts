/**
 * @vgtrade/types – domain enums, value types and state machines shared by web, api and tests.
 * Pure TypeScript, no runtime dependencies.
 */

// ---------- Operating mode ----------
export const APP_MODES = ['TRAINING', 'LIVE'] as const;
export type AppMode = (typeof APP_MODES)[number];

// ---------- Roles ----------
/** 17 system roles from the specification (section 8). */
export const SYSTEM_ROLES = [
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'MODERATOR',
  'PLATFORM_FINANCE',
  'SUPPORT_AGENT',
  'UNIVERSITY_ADMIN',
  'FACULTY_ADMIN',
  'LECTURER',
  'TEACHING_ASSISTANT',
  'STUDENT',
  'COMPANY_OWNER',
  'COMPANY_STAFF',
  'B2C_BUYER',
  'B2B_BUYER',
  'LOGISTICS_PARTNER',
  'AFFILIATE',
  'GUEST',
] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Positions inside a student training company (section 9). */
export const COMPANY_POSITIONS = [
  'COMPANY_CEO',
  'COMPANY_CMO',
  'COMPANY_CSO',
  'COMPANY_COO',
  'COMPANY_CFO',
  'COMPANY_CPO',
  'COMPANY_CTO',
] as const;
export type CompanyPosition = (typeof COMPANY_POSITIONS)[number];

export type Role = SystemRole | CompanyPosition;

/** Roles that may only be held at platform scope. */
export const PLATFORM_ROLES = [
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'MODERATOR',
  'PLATFORM_FINANCE',
  'SUPPORT_AGENT',
] as const satisfies readonly SystemRole[];
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

// ---------- Scopes ----------
export const SCOPE_TYPES = ['PLATFORM', 'UNIVERSITY', 'FACULTY', 'CLASS', 'COMPANY'] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

/** Where a resource lives in the organisation tree. Absent ids mean "not applicable". */
export interface ResourceScope {
  tenantId?: string;
  facultyId?: string;
  classId?: string;
  companyId?: string;
  mode?: AppMode;
}

// ---------- Account lifecycle ----------
export const ACCOUNT_STATUSES = [
  'INVITED',
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'ARCHIVED',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ACCOUNT_TRANSITIONS: Readonly<Record<AccountStatus, readonly AccountStatus[]>> = {
  INVITED: ['PENDING_VERIFICATION', 'ACTIVE', 'ARCHIVED'],
  PENDING_VERIFICATION: ['ACTIVE', 'SUSPENDED', 'ARCHIVED'],
  ACTIVE: ['SUSPENDED', 'ARCHIVED'],
  SUSPENDED: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: [],
};

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'SUSPENDED', 'REVOKED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

// ---------- Product lifecycle ----------
export const PRODUCT_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'REJECTED',
  'SUSPENDED',
  'OUT_OF_STOCK',
  'ARCHIVED',
] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const PRODUCT_TRANSITIONS: Readonly<Record<ProductStatus, readonly ProductStatus[]>> = {
  DRAFT: ['SUBMITTED', 'ARCHIVED'],
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'DRAFT'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  // APPROVED → DRAFT = "revise" (content change needs a new approval)
  APPROVED: ['PUBLISHED', 'OUT_OF_STOCK', 'DRAFT', 'SUSPENDED', 'ARCHIVED'],
  PUBLISHED: ['OUT_OF_STOCK', 'APPROVED', 'DRAFT', 'SUSPENDED', 'ARCHIVED'],
  OUT_OF_STOCK: ['PUBLISHED', 'APPROVED', 'DRAFT', 'SUSPENDED', 'ARCHIVED'],
  REJECTED: ['DRAFT', 'SUBMITTED', 'ARCHIVED'],
  SUSPENDED: ['APPROVED', 'DRAFT', 'ARCHIVED'],
  ARCHIVED: [],
};

/** Statuses in which a product is listed on the marketplace / storefront. */
export const PRODUCT_LISTED_STATUSES = ['PUBLISHED', 'OUT_OF_STOCK'] as const;

// ---------- Company onboarding (real businesses, V2) ----------
export const KYB_STATUSES = [
  'REGISTERED',
  'DOCUMENT_SUBMITTED',
  'KYB_REVIEW',
  'APPROVED',
  'ACTIVE',
  'NEEDS_INFO',
  'REJECTED',
  'SUSPENDED',
] as const;
export type KybStatus = (typeof KYB_STATUSES)[number];

// ---------- Orders: three independent status groups ----------
export const ORDER_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'COMPLETED',
  'CANCELLED',
  'RETURN_REQUESTED',
  'RETURNED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'UNPAID',
  'AUTHORIZED',
  'PARTIALLY_PAID',
  'PAID',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const SHIPPING_STATUSES = [
  'NOT_READY',
  'PREPARING',
  'READY_TO_SHIP',
  'IN_TRANSIT',
  'CUSTOMS_CLEARANCE',
  'DELIVERED',
  'RETURNED',
] as const;
export type ShippingStatus = (typeof SHIPPING_STATUSES)[number];

// ---------- Trade ----------
/** Incoterms 2020 – all 11 rules. */
export const INCOTERMS_2020 = [
  'EXW',
  'FCA',
  'FAS',
  'FOB',
  'CPT',
  'CIP',
  'CFR',
  'CIF',
  'DAP',
  'DPU',
  'DDP',
] as const;
export type Incoterm = (typeof INCOTERMS_2020)[number];

export const CURRENCIES = [
  'USD',
  'EUR',
  'JPY',
  'KRW',
  'CNY',
  'GBP',
  'AUD',
  'SGD',
  'THB',
  'CAD',
  'AED',
  'VND',
] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const SUPPORTED_LOCALES = ['en', 'vi'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Multilingual text; `en` is the international default. */
export type LocalizedText = Partial<Record<string, string>> & { en: string };

/** Money in integer minor units – never floats for financial maths. */
export interface Money {
  amountMinor: number;
  currency: CurrencyCode;
}

// ---------- Helpers ----------
export function canTransition<S extends string>(
  transitions: Readonly<Record<S, readonly S[]>>,
  from: S,
  to: S,
): boolean {
  return transitions[from]?.includes(to) ?? false;
}

// ---------- Teams, companies, stores (phase 2) ----------
export const TEAM_FORMATION_MODES = ['LECTURER', 'SELF'] as const;
export type TeamFormationMode = (typeof TEAM_FORMATION_MODES)[number];

/** Company founding workflow (spec 11): DRAFT → PLAN_SUBMITTED → ACTIVE. */
export const COMPANY_STATUSES = [
  'DRAFT',
  'PLAN_SUBMITTED',
  'ACTIVE',
  'SUSPENDED',
  'ARCHIVED',
] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

export const PLAN_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const STORE_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type StoreStatus = (typeof STORE_STATUSES)[number];

export const STORE_TEMPLATES = ['classic', 'modern', 'heritage'] as const;
export type StoreTemplate = (typeof STORE_TEMPLATES)[number];

export const STORE_SECTION_TYPES = [
  'hero',
  'about',
  'featuredProducts',
  'capabilities',
  'certifications',
  'exportInfo',
  'video',
  'contact',
  'rfqCta',
] as const;
export type StoreSectionType = (typeof STORE_SECTION_TYPES)[number];

/** Industry groups (spec 5). Admin-managed categories arrive in phase 3. */
export const INDUSTRIES = [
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
] as const;
export type Industry = (typeof INDUSTRIES)[number];

/** Export markets (spec 6) – ISO 3166 codes; EU as a regional market. */
export const MARKETS = [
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
] as const;
export type MarketCode = (typeof MARKETS)[number];

// ---------- Catalogue & inventory (phase 3) ----------
export const PRODUCT_UNITS = [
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
] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

/** Signed movement types. RESERVE/RELEASE are holds, not physical moves. */
export const INVENTORY_TX_TYPES = ['RECEIPT', 'ISSUE', 'ADJUSTMENT', 'DAMAGE', 'RETURN'] as const;
export type InventoryTxType = (typeof INVENTORY_TX_TYPES)[number];

/** Product content that requires (re-)approval when changed. */
export const PRODUCT_EDITABLE_STATUSES = ['DRAFT', 'REJECTED'] as const;

// ---------- B2B (phase 6) ----------
export const RFQ_TYPES = ['STANDARD', 'SAMPLE', 'OEM', 'ODM', 'PRIVATE_LABEL'] as const;
export type RfqType = (typeof RFQ_TYPES)[number];
export const RFQ_STATUSES = ['OPEN', 'AWARDED', 'CLOSED', 'CANCELLED', 'EXPIRED'] as const;
export const QUOTATION_STATUSES = [
  'DRAFT',
  'SENT',
  'NEGOTIATING',
  'ACCEPTED',
  'NOT_SELECTED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];
export const SHIPPING_MODES = ['SEA_FCL', 'SEA_LCL', 'AIR', 'EXPRESS', 'RAIL', 'ROAD'] as const;
export const PAYMENT_TERMS = [
  'TT_ADVANCE',
  'TT_30_70',
  'TT_50_50',
  'LC_AT_SIGHT',
  'LC_USANCE_60',
  'DP',
  'OPEN_ACCOUNT_30',
] as const;

/**
 * Incoterms 2020 guidance (spec 26). Informational only: the system never infers contract terms;
 * the parties' quotation/contract is what counts.
 */
export const INCOTERM_GUIDE: Readonly<
  Record<
    Incoterm,
    {
      group: 'E' | 'F' | 'C' | 'D';
      anyMode: boolean;
      mainCarriage: 'BUYER' | 'SELLER';
      insurance: 'BUYER' | 'SELLER_REQUIRED';
      exportClearance: 'BUYER' | 'SELLER';
      importClearance: 'BUYER' | 'SELLER';
      riskPasses: string;
    }
  >
> = {
  EXW: {
    group: 'E',
    anyMode: true,
    mainCarriage: 'BUYER',
    insurance: 'BUYER',
    exportClearance: 'BUYER',
    importClearance: 'BUYER',
    riskPasses: "Goods made available at the seller's premises",
  },
  FCA: {
    group: 'F',
    anyMode: true,
    mainCarriage: 'BUYER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: "Delivered to the buyer's carrier at the named place",
  },
  FAS: {
    group: 'F',
    anyMode: false,
    mainCarriage: 'BUYER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'Placed alongside the vessel at the port of shipment',
  },
  FOB: {
    group: 'F',
    anyMode: false,
    mainCarriage: 'BUYER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'Loaded on board the vessel at the port of shipment',
  },
  CPT: {
    group: 'C',
    anyMode: true,
    mainCarriage: 'SELLER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'Handed to the first carrier (seller pays carriage to destination)',
  },
  CIP: {
    group: 'C',
    anyMode: true,
    mainCarriage: 'SELLER',
    insurance: 'SELLER_REQUIRED',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'Handed to the first carrier; seller insures (ICC A cover)',
  },
  CFR: {
    group: 'C',
    anyMode: false,
    mainCarriage: 'SELLER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'On board the vessel at the port of shipment',
  },
  CIF: {
    group: 'C',
    anyMode: false,
    mainCarriage: 'SELLER',
    insurance: 'SELLER_REQUIRED',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'On board the vessel; seller insures (ICC C cover minimum)',
  },
  DAP: {
    group: 'D',
    anyMode: true,
    mainCarriage: 'SELLER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'Ready for unloading at the named destination',
  },
  DPU: {
    group: 'D',
    anyMode: true,
    mainCarriage: 'SELLER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'BUYER',
    riskPasses: 'Unloaded at the named destination',
  },
  DDP: {
    group: 'D',
    anyMode: true,
    mainCarriage: 'SELLER',
    insurance: 'BUYER',
    exportClearance: 'SELLER',
    importClearance: 'SELLER',
    riskPasses: 'Ready for unloading at destination, import duties paid by the seller',
  },
};
