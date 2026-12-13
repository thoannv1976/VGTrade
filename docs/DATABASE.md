# DATABASE – Mô hình dữ liệu Firestore

## 1. Nguyên tắc

- Mọi tài liệu có phạm vi tổ chức mang `tenantId` (trường), và khi phù hợp `facultyId`, `classId`, `companyId`.
- Mọi tài liệu nghiệp vụ có `mode: "TRAINING" | "LIVE"`; dữ liệu mô phỏng/AI có `simulated: true`.
- Tiền: `{ amountMinor: integer, currency: "USD" }`. Không dùng float.
- Thời gian: `createdAt`, `updatedAt` = server timestamp; `createdBy`, `updatedBy` = uid.
- Dữ liệu công khai tách khỏi dữ liệu nội bộ: `products` (công khai khi PUBLISHED) vs `productCosts` (nội bộ).
- Client SDK chỉ đọc collection công khai; ghi qua API (Admin SDK) – xem `SECURITY.md`.
- Thao tác tồn kho / tài chính: transaction + `idempotencyKeys/{key}`.

## 2. Collections (giai đoạn đưa vào)

| Nhóm           | Collection                                                                                                                 | GĐ  | Ghi chú                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------- |
| Tài khoản      | `users`                                                                                                                    | 1   | id = Firebase uid                             |
|                | `invitations`, `loginEvents`                                                                                               | 1   |                                               |
| Phân quyền     | `memberships`                                                                                                              | 1   | quyền theo phạm vi                            |
| Tổ chức        | `universities` (tenant), `faculties`, `semesters`, `courses`, `classes`, `enrollments`                                     | 1   |                                               |
|                | `importJobs`                                                                                                               | 1   | import SV Excel/CSV, kết quả từng dòng        |
| Nhóm & công ty | `teams`, `companies`, `companyPlans`                                                                                       | 2   | 1 team ↔ 1 company chính                      |
| Gian hàng      | `stores` (+ `stores/{id}/pages`)                                                                                           | 2   | `slug` duy nhất                               |
| Danh mục       | `categories`, `markets`                                                                                                    | 3   | công khai                                     |
| Sản phẩm       | `products`, `productVariants`, `productCosts`                                                                              | 3   |                                               |
| Kho            | `warehouses`, `inventory`, `inventoryTransactions`                                                                         | 3   |                                               |
| B2C            | `carts`, `orderGroups`, `orders` (dòng hàng nhúng), `reviews`                                                              | 5   | giá & tỷ giá chụp lại trong đơn               |
| Thanh toán     | `payments`, `paymentEvents`, `refunds`, `ledgerEntries`                                                                    | 5   |                                               |
| Logistics      | `shipments` (sự kiện tracking nhúng)                                                                                       | 5   | mô phỏng                                      |
| B2B            | `rfqs`, `rfqMatches`, `quotations`, `quotationVersions`, `tradeDocuments`                                                  | 6   | phiên bản đã gửi bất biến; `contracts` ở GĐ 7 |
| Hội thoại      | `conversations` (+ `messages`), `reports`                                                                                  | 6   | id = `{buyerUid}-{companyId}`                 |
| Đào tạo        | `assignments`, `submissions` (+ `submissionVersions`), `rubrics` (+ `rubricVersions`), `grades` (+ `gradeHistory`)         | 7   | điểm lưu bản chụp rubric + minh chứng         |
| Mô phỏng       | `classSimulations`, `companyFinance`, `scenarios`, `leaderboardSnapshots`                                                  | 7   | `simulated: true`                             |
| AI             | `aiSessions`, `aiUsage`, `aiRequests`, `aiBuyers` (+ hồ sơ `users/aib_…` không có tài khoản đăng nhập)                     | 8   | `simulated: true`                             |
| Marketing      | `vouchers`, `voucherUsage`, `voucherRedemptions`, `adCampaigns`, `adEvents`, `adClicks`, `adAttributions`, `adConversions` | 9   | id xác định → chống dùng/tính tiền trùng      |
| CRM            | `leads` (`l_{rfqId}-{companyId}` khi đến từ sàn), `leadActivities`                                                         | 9   | bước theo trạng thái báo giá                  |
| Hệ thống       | `auditLogs`, `notifications`, `settings`, `exchangeRates`, `idempotencyKeys`                                               | 0–1 |                                               |

## 3. Mẫu tài liệu chính

### users/{uid}

```json
{
  "email": "student@example.edu.vn",
  "fullName": "Nguyen Van A",
  "studentId": "K65SV001",
  "status": "ACTIVE",
  "platformRoles": [],
  "preferredLanguage": "vi",
  "createdAt": "<ts>",
  "updatedAt": "<ts>"
}
```

### memberships/{id}

```json
{
  "userId": "uid",
  "scopeType": "COMPANY",
  "tenantId": "uni_a",
  "facultyId": "fac_1",
  "classId": "class_1",
  "companyId": "co_1",
  "roles": ["STUDENT", "COMPANY_CEO"],
  "grantedPermissions": [],
  "revokedPermissions": [],
  "mode": "TRAINING",
  "status": "ACTIVE"
}
```

### companies/{id}

```json
{
  "tenantId": "uni_a",
  "classId": "class_1",
  "teamId": "team_1",
  "name": "Vietnam Global Coffee",
  "nameVi": "Cà phê Toàn cầu Việt Nam",
  "slug": "vietnam-global-coffee",
  "mode": "TRAINING",
  "verificationStatus": "SIMULATED",
  "industry": "coffee",
  "targetMarkets": ["JP", "US"],
  "baseCurrency": "USD",
  "status": "ACTIVE"
}
```

### products/{id}

```json
{
  "tenantId": "uni_a",
  "classId": "class_1",
  "companyId": "co_1",
  "storeId": "st_1",
  "mode": "TRAINING",
  "categoryId": "coffee",
  "name": { "en": "Vietnamese Premium Drip Coffee", "vi": "Cà phê túi lọc cao cấp" },
  "sku": "VGC-DRIP-001",
  "countryOfOrigin": "VN",
  "currency": "USD",
  "retailPriceMinor": 1200,
  "wholesaleTiers": [{ "minQty": 100, "unitPriceMinor": 800 }],
  "moq": 100,
  "allowedMarkets": ["US", "JP"],
  "keywords": ["coffee", "drip", "vietnam"],
  "status": "PUBLISHED"
}
```

### orders/{ord_…} (GĐ 5–6)

```json
{
  "number": "VG-2026-000001",
  "type": "B2C | B2B | B2B_SAMPLE",
  "buyerUid": "uid",
  "companyId": "co_…",
  "items": [
    { "productId": "…", "sku": "…", "quantity": 50, "unitPriceMinor": 525, "quoteCurrency": "USD" }
  ],
  "paymentCurrency": "USD",
  "totalMinor": 32750,
  "status": "PENDING | CONFIRMED | PROCESSING | SHIPPED | COMPLETED | CANCELLED | …",
  "paymentStatus": "UNPAID | PAID | PARTIALLY_REFUNDED | REFUNDED | FAILED",
  "shippingStatus": "NOT_READY | PREPARING | PICKED_UP | IN_TRANSIT | CUSTOMS_CLEARANCE | DELIVERED",
  "fx": { "rates": { "USD": 1000000 }, "capturedAt": "<iso>" },
  "settlement": { "currency": "USD", "totalMinor": 32750, "platformFeeMinor": 1500 },
  "quotationId": "rfq_…-co_…",
  "quotationVersion": 2,
  "proformaInvoiceId": "doc_…",
  "incoterm": "CIF",
  "mode": "TRAINING",
  "simulated": true
}
```

### quotationVersions/{rfqId}-{companyId}-v{N} (GĐ 6, bất biến)

```json
{
  "quotationId": "rfq_…-co_…",
  "version": 2,
  "currency": "USD",
  "items": [{ "description": "…", "quantity": 5000, "unit": "bag", "unitPriceMinor": 165 }],
  "freightMinor": 65000,
  "insuranceMinor": 9000,
  "incoterm": "CIF",
  "namedPlace": "Los Angeles",
  "incotermsVersion": "2020",
  "paymentTerms": "TT_30_70",
  "validUntil": "2026-12-31",
  "subtotalMinor": 825000,
  "totalMinor": 929000,
  "warnings": [],
  "sentAt": "<iso>",
  "sentBy": "uid"
}
```

## 3b. Collection kỹ thuật (khóa duy nhất)

| Collection         | Khóa                     | Mục đích                                                |
| ------------------ | ------------------------ | ------------------------------------------------------- |
| `studentIdKeys`    | `{tenantId}:{STUDENTID}` | Mã SV duy nhất trong một trường                         |
| `enrollments`      | `{classId}-{uid}`        | Nhóm/công ty/vai trò ghi nhận từ file import            |
| `classTeamMembers` | `{classId}-{uid}`        | Một sinh viên chỉ thuộc một nhóm mỗi lớp                |
| `storeSlugs`       | `{slug}`                 | Địa chỉ gian hàng duy nhất                              |
| `companyPlans`     | `{companyId}`            | Kế hoạch kinh doanh (nội bộ, tách khỏi hồ sơ công khai) |
| `importJobs`       | `imp_…`                  | Bản xem trước import, hết hạn sau 24 giờ                |

Membership công ty: id `company-{companyId}-{uid}`, `roles = ['STUDENT', 'COMPANY_CEO', …]`.

## 4. Index

Khai báo trong `firebase/firestore.indexes.json`, bổ sung cùng truy vấn tương ứng; `index-guard.ts` làm test tích hợp thất bại khi thiếu index.
`adEvents` tự xóa theo TTL (`expireAt`).
Mọi truy vấn danh sách phải có `limit` + phân trang bằng cursor.
