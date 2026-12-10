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

| Nhóm           | Collection                                                                             | GĐ  | Ghi chú                                |
| -------------- | -------------------------------------------------------------------------------------- | --- | -------------------------------------- |
| Tài khoản      | `users`                                                                                | 1   | id = Firebase uid                      |
|                | `invitations`, `loginEvents`                                                           | 1   |                                        |
| Phân quyền     | `memberships`                                                                          | 1   | quyền theo phạm vi                     |
| Tổ chức        | `universities` (tenant), `faculties`, `semesters`, `courses`, `classes`, `enrollments` | 1   |                                        |
|                | `importJobs`                                                                           | 1   | import SV Excel/CSV, kết quả từng dòng |
| Nhóm & công ty | `teams`, `companies`, `companyPlans`                                                   | 2   | 1 team ↔ 1 company chính               |
| Gian hàng      | `stores` (+ `stores/{id}/pages`)                                                       | 2   | `slug` duy nhất                        |
| Danh mục       | `categories`, `markets`                                                                | 3   | công khai                              |
| Sản phẩm       | `products`, `productVariants`, `productCosts`                                          | 3   |                                        |
| Kho            | `warehouses`, `inventory`, `inventoryTransactions`                                     | 3   |                                        |
| B2C            | `carts`, `orders` (+ `orderItems` nhúng), `reviews`                                    | 5   |                                        |
| Thanh toán     | `payments`, `paymentEvents`, `refunds`, `ledgerEntries`                                | 5   |                                        |
| Logistics      | `shipments`, `trackingEvents`                                                          | 5   |                                        |
| B2B            | `rfqs`, `quotations` (+ `versions`), `contracts`, `tradeDocuments`                     | 6   |                                        |
| Hội thoại      | `conversations` (+ `messages`)                                                         | 6   |                                        |
| Đào tạo        | `assignments`, `submissions`, `rubrics`, `assessments`, `grades`                       | 7   |                                        |
| Mô phỏng       | `simulations`, `scenarios`, `simulationEvents`                                         | 7   |                                        |
| AI             | `aiAgents`, `aiSessions`, `aiUsage`                                                    | 8   |                                        |
| Marketing/CRM  | `campaigns`, `promotions`, `leads`                                                     | 9   |                                        |
| Hệ thống       | `auditLogs`, `notifications`, `settings`, `exchangeRates`, `idempotencyKeys`           | 0–1 |                                        |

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

Khai báo trong `firebase/firestore.indexes.json`, bổ sung theo từng giai đoạn cùng truy vấn tương ứng.
Mọi truy vấn danh sách phải có `limit` + phân trang bằng cursor.
