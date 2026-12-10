/** Default categories (spec 5) and markets (spec 6). Admins can extend both without limit. */
export interface DefaultCategory {
  slug: string;
  en: string;
  vi: string;
  requiresLot?: boolean;
  restricted?: boolean;
  children?: { slug: string; en: string; vi: string }[];
}

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  {
    slug: 'agri-coffee-tea',
    en: 'Agriculture, Coffee & Tea',
    vi: 'Nông sản, cà phê, trà',
    requiresLot: true,
    children: [
      { slug: 'coffee', en: 'Coffee', vi: 'Cà phê' },
      { slug: 'tea', en: 'Tea', vi: 'Trà' },
      { slug: 'rice', en: 'Rice', vi: 'Gạo' },
      { slug: 'nuts-cashew', en: 'Nuts & cashew', vi: 'Hạt điều, hạt' },
      { slug: 'spices', en: 'Spices', vi: 'Gia vị' },
      { slug: 'dried-fruit', en: 'Dried fruit', vi: 'Trái cây sấy' },
    ],
  },
  {
    slug: 'processed-food',
    en: 'Processed food',
    vi: 'Thực phẩm chế biến',
    requiresLot: true,
    children: [
      { slug: 'snacks', en: 'Snacks', vi: 'Đồ ăn vặt' },
      {
        slug: 'chocolate-confectionery',
        en: 'Chocolate & confectionery',
        vi: 'Chocolate, bánh kẹo',
      },
      { slug: 'sauces-condiments', en: 'Sauces & condiments', vi: 'Nước chấm, gia vị chế biến' },
      { slug: 'honey', en: 'Honey', vi: 'Mật ong' },
      { slug: 'coconut-products', en: 'Coconut products', vi: 'Sản phẩm dừa' },
      { slug: 'beverages', en: 'Beverages', vi: 'Đồ uống' },
    ],
  },
  {
    slug: 'handicrafts',
    en: 'Handicrafts',
    vi: 'Thủ công mỹ nghệ',
    children: [
      { slug: 'bamboo-rattan', en: 'Bamboo & rattan', vi: 'Mây tre đan' },
      { slug: 'lacquerware', en: 'Lacquerware', vi: 'Sơn mài' },
      { slug: 'embroidery', en: 'Embroidery', vi: 'Thêu' },
    ],
  },
  {
    slug: 'wood-furniture',
    en: 'Wood & furniture',
    vi: 'Gỗ và nội thất',
    children: [
      { slug: 'furniture', en: 'Furniture', vi: 'Nội thất' },
      { slug: 'home-decor', en: 'Home décor', vi: 'Trang trí nhà cửa' },
    ],
  },
  {
    slug: 'textiles-fashion',
    en: 'Textiles & fashion',
    vi: 'Dệt may, thời trang',
    children: [
      { slug: 'apparel', en: 'Apparel', vi: 'Quần áo' },
      { slug: 'silk', en: 'Silk', vi: 'Lụa' },
      { slug: 'leather-goods', en: 'Leather goods', vi: 'Sản phẩm da' },
      { slug: 'bags-accessories', en: 'Bags & accessories', vi: 'Túi, phụ kiện' },
    ],
  },
  {
    slug: 'cosmetics',
    en: 'Cosmetics',
    vi: 'Mỹ phẩm',
    requiresLot: true,
    restricted: true,
    children: [
      { slug: 'skincare', en: 'Skincare', vi: 'Chăm sóc da' },
      { slug: 'natural-cosmetics', en: 'Natural cosmetics', vi: 'Mỹ phẩm thiên nhiên' },
    ],
  },
  {
    slug: 'ceramics',
    en: 'Ceramics',
    vi: 'Gốm sứ',
    children: [
      { slug: 'tableware', en: 'Tableware', vi: 'Đồ dùng bàn ăn' },
      { slug: 'decor-ceramics', en: 'Decorative ceramics', vi: 'Gốm trang trí' },
    ],
  },
  {
    slug: 'industrial-electronics',
    en: 'Industrial & electronics',
    vi: 'Công nghiệp, điện tử',
    restricted: true,
    children: [
      { slug: 'electronics', en: 'Electronics', vi: 'Điện tử' },
      { slug: 'components', en: 'Components', vi: 'Linh kiện' },
    ],
  },
  {
    slug: 'green-products',
    en: 'Green products',
    vi: 'Sản phẩm xanh',
    children: [
      { slug: 'eco-packaging', en: 'Eco packaging', vi: 'Bao bì xanh' },
      { slug: 'reusable-products', en: 'Reusable products', vi: 'Sản phẩm tái sử dụng' },
    ],
  },
  { slug: 'other', en: 'Other', vi: 'Khác' },
];

export const DEFAULT_MARKETS: {
  code: string;
  en: string;
  vi: string;
  currency: string;
  languages: string[];
}[] = [
  { code: 'US', en: 'United States', vi: 'Hoa Kỳ', currency: 'USD', languages: ['en'] },
  {
    code: 'EU',
    en: 'European Union',
    vi: 'Liên minh châu Âu',
    currency: 'EUR',
    languages: ['en', 'de', 'fr'],
  },
  { code: 'DE', en: 'Germany', vi: 'Đức', currency: 'EUR', languages: ['de', 'en'] },
  { code: 'FR', en: 'France', vi: 'Pháp', currency: 'EUR', languages: ['fr'] },
  { code: 'IT', en: 'Italy', vi: 'Ý', currency: 'EUR', languages: ['it'] },
  { code: 'JP', en: 'Japan', vi: 'Nhật Bản', currency: 'JPY', languages: ['ja'] },
  { code: 'KR', en: 'South Korea', vi: 'Hàn Quốc', currency: 'KRW', languages: ['ko'] },
  { code: 'CN', en: 'China', vi: 'Trung Quốc', currency: 'CNY', languages: ['zh'] },
  { code: 'GB', en: 'United Kingdom', vi: 'Vương quốc Anh', currency: 'GBP', languages: ['en'] },
  { code: 'AU', en: 'Australia', vi: 'Australia', currency: 'AUD', languages: ['en'] },
  { code: 'SG', en: 'Singapore', vi: 'Singapore', currency: 'SGD', languages: ['en', 'zh'] },
  { code: 'TH', en: 'Thailand', vi: 'Thái Lan', currency: 'THB', languages: ['th'] },
  { code: 'PH', en: 'Philippines', vi: 'Philippines', currency: 'USD', languages: ['en'] },
  { code: 'CA', en: 'Canada', vi: 'Canada', currency: 'CAD', languages: ['en', 'fr'] },
  { code: 'AE', en: 'United Arab Emirates', vi: 'UAE', currency: 'AED', languages: ['ar', 'en'] },
  { code: 'VN', en: 'Vietnam', vi: 'Việt Nam', currency: 'VND', languages: ['vi'] },
];
