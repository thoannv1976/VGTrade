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

// ---------- Education Center (phase 7) ----------
export type I18nText = { en: string; vi: string };

/** Spec 32: 15-week project-based plan (template; lecturers may edit every assignment). */
export const WEEKLY_PLAN: readonly {
  week: number;
  title: I18nText;
  deliverable: I18nText;
  type: 'TEAM' | 'INDIVIDUAL';
  criteria: string[];
}[] = [
  {
    week: 1,
    title: { en: 'Found the company', vi: 'Thành lập công ty' },
    deliverable: { en: 'Company profile and organisation chart', vi: 'Hồ sơ và cơ cấu tổ chức' },
    type: 'TEAM',
    criteria: ['strategy', 'teamwork'],
  },
  {
    week: 2,
    title: { en: 'Industry research', vi: 'Nghiên cứu ngành hàng' },
    deliverable: { en: 'Industry report', vi: 'Báo cáo ngành' },
    type: 'TEAM',
    criteria: ['marketResearch'],
  },
  {
    week: 3,
    title: { en: 'Target market selection', vi: 'Lựa chọn thị trường' },
    deliverable: { en: 'Market analysis', vi: 'Market Analysis' },
    type: 'TEAM',
    criteria: ['marketResearch'],
  },
  {
    week: 4,
    title: { en: 'Business model', vi: 'Xây dựng mô hình kinh doanh' },
    deliverable: { en: 'Business Model Canvas', vi: 'Business Model Canvas' },
    type: 'TEAM',
    criteria: ['strategy'],
  },
  {
    week: 5,
    title: { en: 'Brand design', vi: 'Thiết kế thương hiệu' },
    deliverable: { en: 'Brand identity', vi: 'Brand Identity' },
    type: 'TEAM',
    criteria: ['storeDesign', 'digitalMarketing'],
  },
  {
    week: 6,
    title: { en: 'Build the online store', vi: 'Xây dựng gian hàng' },
    deliverable: { en: 'Online store', vi: 'Online Store' },
    type: 'TEAM',
    criteria: ['storeDesign'],
  },
  {
    week: 7,
    title: { en: 'Product standardisation', vi: 'Chuẩn hóa sản phẩm' },
    deliverable: { en: 'Product catalogue', vi: 'Product Catalogue' },
    type: 'TEAM',
    criteria: ['productManagement'],
  },
  {
    week: 8,
    title: { en: 'Pricing strategy', vi: 'Xây dựng chiến lược giá' },
    deliverable: { en: 'Pricing strategy', vi: 'Pricing Strategy' },
    type: 'TEAM',
    criteria: ['finance', 'strategy'],
  },
  {
    week: 9,
    title: { en: 'Marketing launch', vi: 'Triển khai marketing' },
    deliverable: { en: 'Marketing campaign', vi: 'Marketing Campaign' },
    type: 'TEAM',
    criteria: ['digitalMarketing'],
  },
  {
    week: 10,
    title: { en: 'Customer acquisition', vi: 'Tìm kiếm khách hàng' },
    deliverable: { en: 'Customer pipeline', vi: 'Customer Pipeline' },
    type: 'TEAM',
    criteria: ['salesNegotiation'],
  },
  {
    week: 11,
    title: { en: 'Quotation and negotiation', vi: 'Báo giá và đàm phán' },
    deliverable: { en: 'RFQ responses and quotations', vi: 'RFQ, Quotation' },
    type: 'TEAM',
    criteria: ['salesNegotiation'],
  },
  {
    week: 12,
    title: { en: 'Payment and contracts', vi: 'Thanh toán và hợp đồng' },
    deliverable: { en: 'Trade documents', vi: 'Trade Documents' },
    type: 'TEAM',
    criteria: ['logistics', 'compliance'],
  },
  {
    week: 13,
    title: { en: 'Logistics and export', vi: 'Logistics và xuất khẩu' },
    deliverable: { en: 'Shipping plan', vi: 'Shipping Plan' },
    type: 'TEAM',
    criteria: ['logistics'],
  },
  {
    week: 14,
    title: { en: 'Performance analysis', vi: 'Phân tích hiệu quả' },
    deliverable: { en: 'Financial dashboard', vi: 'Financial Dashboard' },
    type: 'TEAM',
    criteria: ['finance'],
  },
  {
    week: 15,
    title: { en: 'Final report and defence', vi: 'Tổng kết và bảo vệ dự án' },
    deliverable: { en: 'Business report', vi: 'Business Report' },
    type: 'INDIVIDUAL',
    criteria: ['teamwork', 'compliance'],
  },
];

/** Spec 35: competency criteria with suggested weights (basis points, total 10 000). */
export const DEFAULT_RUBRIC: readonly {
  key: string;
  name: I18nText;
  weightBps: number;
  clo: string[];
  plo: string[];
}[] = [
  {
    key: 'marketResearch',
    name: { en: 'International market research', vi: 'Nghiên cứu thị trường quốc tế' },
    weightBps: 1000,
    clo: ['CLO1'],
    plo: ['PLO2'],
  },
  {
    key: 'strategy',
    name: { en: 'Business model and strategy', vi: 'Mô hình và chiến lược kinh doanh' },
    weightBps: 1000,
    clo: ['CLO2'],
    plo: ['PLO3'],
  },
  {
    key: 'storeDesign',
    name: { en: 'Store design', vi: 'Thiết kế gian hàng' },
    weightBps: 1000,
    clo: ['CLO3'],
    plo: ['PLO4'],
  },
  {
    key: 'productManagement',
    name: { en: 'Product management', vi: 'Quản lý sản phẩm' },
    weightBps: 1000,
    clo: ['CLO3'],
    plo: ['PLO4'],
  },
  {
    key: 'digitalMarketing',
    name: { en: 'Digital marketing', vi: 'Marketing số' },
    weightBps: 1500,
    clo: ['CLO4'],
    plo: ['PLO4'],
  },
  {
    key: 'salesNegotiation',
    name: { en: 'Sales and negotiation', vi: 'Bán hàng và đàm phán' },
    weightBps: 1000,
    clo: ['CLO5'],
    plo: ['PLO5'],
  },
  {
    key: 'logistics',
    name: { en: 'Logistics and export operations', vi: 'Logistics và nghiệp vụ xuất khẩu' },
    weightBps: 1000,
    clo: ['CLO5'],
    plo: ['PLO5'],
  },
  {
    key: 'finance',
    name: { en: 'Financial performance', vi: 'Hiệu quả tài chính' },
    weightBps: 1000,
    clo: ['CLO6'],
    plo: ['PLO6'],
  },
  {
    key: 'compliance',
    name: { en: 'Compliance and business ethics', vi: 'Tuân thủ và đạo đức kinh doanh' },
    weightBps: 500,
    clo: ['CLO7'],
    plo: ['PLO7'],
  },
  {
    key: 'teamwork',
    name: { en: 'Individual contribution and teamwork', vi: 'Đóng góp cá nhân, làm việc nhóm' },
    weightBps: 1000,
    clo: ['CLO8'],
    plo: ['PLO8'],
  },
];

/** Spec 33.1: scenario library. Effects are percentages; only logisticsCostPct changes prices automatically. */
export const SCENARIO_LIBRARY: readonly {
  key: string;
  title: I18nText;
  description: I18nText;
  effects: Record<string, number>;
}[] = [
  {
    key: 'DEMAND_SURGE',
    title: { en: 'Demand surge', vi: 'Nhu cầu thị trường tăng đột biến' },
    description: {
      en: 'Importers in the target market report a sudden jump in demand. Review stock, MOQ and lead times.',
      vi: 'Nhà nhập khẩu tại thị trường mục tiêu báo nhu cầu tăng mạnh. Rà soát tồn kho, MOQ và thời gian giao.',
    },
    effects: { demandPct: 40 },
  },
  {
    key: 'MATERIAL_COST_UP',
    title: { en: 'Raw material prices rise', vi: 'Giá nguyên liệu tăng' },
    description: {
      en: 'Input costs rise. Recalculate cost prices and decide whether to adjust selling prices.',
      vi: 'Chi phí đầu vào tăng. Tính lại giá vốn và quyết định có điều chỉnh giá bán hay không.',
    },
    effects: { materialCostPct: 15 },
  },
  {
    key: 'FX_SWING',
    title: { en: 'Exchange-rate swing', vi: 'Tỷ giá biến động' },
    description: {
      en: 'The USD/VND rate moves sharply. Review pricing currency and payment terms.',
      vi: 'Tỷ giá USD/VND biến động mạnh. Xem lại đồng tiền báo giá và điều khoản thanh toán.',
    },
    effects: { fxPct: 5 },
  },
  {
    key: 'LOGISTICS_COST_UP',
    title: { en: 'Freight costs increase', vi: 'Chi phí vận chuyển tăng' },
    description: {
      en: 'Carriers raise rates. Shipping quotes for your class increase automatically.',
      vi: 'Hãng vận chuyển tăng cước. Phí vận chuyển của các công ty trong lớp tự động tăng.',
    },
    effects: { logisticsCostPct: 25 },
  },
  {
    key: 'COMPETITOR_PRICE_CUT',
    title: { en: 'Competitor cuts prices', vi: 'Đối thủ giảm giá' },
    description: {
      en: 'A competitor lowers prices by 10%. Decide how to respond without destroying margins.',
      vi: 'Đối thủ giảm giá 10%. Quyết định cách phản ứng mà không phá vỡ biên lợi nhuận.',
    },
    effects: { competitorPriceCutPct: 10 },
  },
  {
    key: 'DISCOUNT_REQUEST',
    title: { en: 'Customer asks for a discount', vi: 'Khách hàng yêu cầu chiết khấu' },
    description: {
      en: 'A key buyer requests an 8% discount for repeat orders.',
      vi: 'Khách hàng lớn yêu cầu chiết khấu 8% cho đơn hàng lặp lại.',
    },
    effects: { discountRequestPct: 8 },
  },
  {
    key: 'QUALITY_COMPLAINT',
    title: { en: 'Quality complaint', vi: 'Khách hàng khiếu nại chất lượng' },
    description: {
      en: 'A buyer reports damaged goods. Prepare a response, root-cause analysis and corrective action.',
      vi: 'Khách hàng báo hàng hư hỏng. Chuẩn bị phản hồi, phân tích nguyên nhân và hành động khắc phục.',
    },
    effects: {},
  },
  {
    key: 'CUSTOMS_DELAY',
    title: { en: 'Customs clearance delay', vi: 'Hàng bị chậm thông quan' },
    description: {
      en: 'A shipment is held at customs. Communicate with the buyer and review documents.',
      vi: 'Lô hàng bị giữ tại hải quan. Trao đổi với khách hàng và rà soát chứng từ.',
    },
    effects: { customsDelayDays: 7 },
  },
  {
    key: 'REGULATION_CHANGE',
    title: { en: 'Import regulation change', vi: 'Thay đổi quy định nhập khẩu' },
    description: {
      en: 'The destination market introduces new labelling rules. Update product information and documents.',
      vi: 'Thị trường nhập khẩu áp dụng quy định nhãn mới. Cập nhật thông tin sản phẩm và chứng từ.',
    },
    effects: {},
  },
];

/** Spec 34: leaderboard is not revenue-only. Default weights in percent (total 100). */
export const LEADERBOARD_CRITERIA = [
  'revenue',
  'profit',
  'capitalEfficiency',
  'marketing',
  'serviceQuality',
  'compliance',
  'strategy',
  'teamwork',
] as const;
export type LeaderboardCriterion = (typeof LEADERBOARD_CRITERIA)[number];
export const DEFAULT_LEADERBOARD_WEIGHTS: Readonly<Record<LeaderboardCriterion, number>> = {
  revenue: 20,
  profit: 15,
  capitalEfficiency: 10,
  marketing: 15,
  serviceQuality: 15,
  compliance: 10,
  strategy: 10,
  teamwork: 5,
};

// ---------- AI (phase 8) ----------
export const AI_NEGOTIATION_STYLES = ['FIRM', 'BALANCED', 'FLEXIBLE'] as const;
export type AiNegotiationStyle = (typeof AI_NEGOTIATION_STYLES)[number];

/**
 * Spec 39: illustrative simulated buyers (not real customers, not statements about any country).
 * budgetPct = the buyer's target unit price as a % of the supplier's list price.
 */
export const AI_BUYER_TEMPLATES: readonly {
  key: string;
  name: string;
  company: string;
  country: string;
  language: 'en';
  style: AiNegotiationStyle;
  difficulty: 1 | 2 | 3;
  budgetPct: number;
  focus: I18nText;
  requirements: string;
  certifications: string[];
}[] = [
  {
    key: 'JP_IMPORTER',
    name: 'Kenji Watanabe',
    company: 'Sakura Foods Trading (simulated)',
    country: 'JP',
    language: 'en',
    style: 'FIRM',
    difficulty: 3,
    budgetPct: 85,
    focus: {
      en: 'Quality, consistency, traceability and certification',
      vi: 'Chất lượng, độ ổn định, truy xuất nguồn gốc và chứng nhận',
    },
    requirements:
      'Lot traceability on every carton, certificate of analysis per shipment, Japanese-language labels.',
    certifications: ['HACCP'],
  },
  {
    key: 'US_DISTRIBUTOR',
    name: 'Megan Carter',
    company: 'Pacific Crest Distribution (simulated)',
    country: 'US',
    language: 'en',
    style: 'BALANCED',
    difficulty: 2,
    budgetPct: 80,
    focus: {
      en: 'Large supply capacity, suitable packaging, clear trade terms',
      vi: 'Năng lực cung ứng lớn, bao bì phù hợp, điều khoản thương mại rõ ràng',
    },
    requirements:
      'Monthly volumes, retail-ready packaging with UPC barcodes, FOB or CIF quotes valid 30 days.',
    certifications: [],
  },
  {
    key: 'DE_RETAILER',
    name: 'Anna Schmidt',
    company: 'Grünwald Markt (simulated)',
    country: 'DE',
    language: 'en',
    style: 'FIRM',
    difficulty: 3,
    budgetPct: 90,
    focus: {
      en: 'Environment, quality and complete product documentation',
      vi: 'Môi trường, chất lượng và hồ sơ sản phẩm đầy đủ',
    },
    requirements:
      'Recyclable packaging, full product specification sheet, EU labelling compliance.',
    certifications: ['ISO 22000'],
  },
  {
    key: 'SG_CHAIN',
    name: 'Daniel Tan',
    company: 'Lion City Gourmet (simulated)',
    country: 'SG',
    language: 'en',
    style: 'FLEXIBLE',
    difficulty: 1,
    budgetPct: 88,
    focus: {
      en: 'Samples, delivery lead time and retail margin',
      vi: 'Hàng mẫu, thời gian giao hàng và biên lợi nhuận bán lẻ',
    },
    requirements:
      'Samples before the first order, delivery within 21 days, retail margin of at least 35%.',
    certifications: [],
  },
];

// ---------- marketing, CRM, administration (phase 9) ----------
export const CRM_STAGES = ['LEAD', 'QUALIFIED', 'QUOTATION', 'NEGOTIATION', 'WON', 'LOST'] as const;
export type CrmStage = (typeof CRM_STAGES)[number];
/** Win probability per stage (percent) used for the revenue forecast – an assumption, not data. */
export const CRM_STAGE_PROBABILITY: Readonly<Record<CrmStage, number>> = {
  LEAD: 10,
  QUALIFIED: 25,
  QUOTATION: 50,
  NEGOTIATION: 70,
  WON: 100,
  LOST: 0,
};
export const CUSTOMER_TYPES = [
  'INDIVIDUAL',
  'IMPORTER',
  'DISTRIBUTOR',
  'AGENT',
  'RETAILER',
  'OTHER',
] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
/** Last-click attribution window for sponsored products. */
export const AD_ATTRIBUTION_DAYS = 7;
