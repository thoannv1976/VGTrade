# API – VGTrade REST API

- Base: `/api/v1`. Tài liệu OpenAPI sinh tự động tại `/api/docs` (Swagger UI), JSON tại `/api/docs-json`.
- Auth: `Authorization: Bearer <Firebase ID token>`.
- Mọi phản hồi có header `x-request-id`.
- Lỗi chuẩn:

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Missing permission products.create",
    "requestId": "..."
  }
}
```

Mã lỗi: `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION_FAILED` 422, `CONFLICT` 409,
`RATE_LIMITED` 429, `LIVE_MODE_DISABLED` 403, `INTERNAL` 500.

- Phân trang: `?limit=20&cursor=<opaque>` → `{ items, nextCursor }`. `limit` tối đa 100.
- Idempotency: các POST tài chính/đơn hàng nhận header `Idempotency-Key`.

## Danh mục endpoint (theo giai đoạn)

| GĐ  | Method         | Endpoint                                                             | Mô tả                          |
| --- | -------------- | -------------------------------------------------------------------- | ------------------------------ |
| 0   | GET            | `/health`                                                            | Kiểm tra sống (không cần auth) |
| 0   | GET            | `/me`                                                                | Hồ sơ người dùng hiện tại      |
| 1   | GET            | `/me/memberships`                                                    | Phạm vi được cấp quyền         |
| 1   | POST           | `/universities`                                                      | Tạo trường                     |
| 1   | POST           | `/universities/:id/faculties`                                        | Tạo khoa                       |
| 1   | POST           | `/semesters`, `/courses`, `/classes`                                 | Học kỳ, môn, lớp               |
| 1   | POST           | `/users/invite`                                                      | Mời người dùng                 |
| 1   | POST           | `/classes/:id/students/import/preview`                               | Xem trước import               |
| 1   | POST           | `/classes/:id/students/import/commit`                                | Thực hiện import               |
| 1   | PATCH          | `/users/:id/status`                                                  | Khóa / mở / lưu trữ            |
| 1   | POST           | `/memberships`, DELETE `/memberships/:id`                            | Cấp / thu hồi quyền            |
| 2   | POST           | `/classes/:id/teams`                                                 | Tạo nhóm                       |
| 2   | POST           | `/companies` · GET/PATCH `/companies/:id`                            | Công ty                        |
| 2   | PUT            | `/companies/:id/members/:userId/roles`                               | Phân công chức danh            |
| 2   | POST           | `/companies/:id/plan/submit` · `/approve`                            | Kế hoạch kinh doanh            |
| 2   | POST/PATCH     | `/stores`, `/stores/:id`                                             | Gian hàng                      |
| 3   | GET/POST/PATCH | `/products`, `/products/:id`                                         | Sản phẩm                       |
| 3   | POST           | `/products/:id/submit` · `/approve` · `/reject` · `/publish`         | Duyệt                          |
| 3   | POST           | `/inventory/transactions`                                            | Nhập/xuất/điều chỉnh kho       |
| 4   | GET            | `/public/products`, `/public/stores/:slug`, `/public/categories`     | Marketplace                    |
| 5   | POST           | `/cart/items` · `/checkout` · GET `/orders/:id`                      | B2C                            |
| 5   | POST           | `/payments/create` · `/webhooks/:provider` · `/refunds`              | Thanh toán                     |
| 5   | POST           | `/shipments` · GET `/shipments/:id/tracking`                         | Vận chuyển                     |
| 6   | POST           | `/rfqs` · `/rfqs/:id/quotations` · `/quotations/:id/accept`          | B2B                            |
| 6   | POST           | `/conversations`, `/conversations/:id/messages`                      | Chat                           |
| 7   | POST           | `/assignments` · `/submissions` · `/assessments` · `/grades/publish` | Đào tạo                        |
| 7   | POST           | `/simulation/scenarios` · `/simulation/rounds/run`                   | Mô phỏng                       |
| 8   | POST           | `/ai/chat` · `/ai/buyer-simulation` · `/ai/translate`                | AI                             |
| 9   | GET            | `/analytics/company/:id`                                             | Phân tích                      |

Bảng này được cập nhật khi mỗi endpoint được triển khai thật (đánh dấu trong `TASKS.md`).

## Đã triển khai (GĐ 0–1)

| Method   | Endpoint                                                  | Quyền                                                      |
| -------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| GET      | `/health`                                                 | công khai                                                  |
| GET      | `/me` · POST `/me/activate`                               | đã đăng nhập (kể cả chưa kích hoạt)                        |
| PATCH    | `/me` · GET `/me/memberships` · GET `/me/login-events`    | ACTIVE                                                     |
| POST     | `/me/login-events`                                        | đã đăng nhập                                               |
| POST/GET | `/universities`                                           | `tenants.manage` / theo membership                         |
| GET      | `/universities/:id`                                       | `university.read` hoặc có membership trong trường          |
| POST/GET | `/universities/:id/faculties` · `/semesters` · `/courses` | `faculties.manage` · `semesters.manage` · `courses.manage` |
| POST/GET | `/universities/:id/classes`                               | `classes.manage` / lọc theo membership                     |
| GET      | `/classes/:id` · PATCH `/classes/:id/status`              | `class.read` · `class.manage`                              |
| GET      | `/classes/:id/members`                                    | `students.read`                                            |
| POST     | `/classes/:id/students/import/preview` · `/:jobId/commit` | `students.import` (lớp ACTIVE)                             |
| POST     | `/memberships` · DELETE `/memberships/:id`                | theo vai trò được cấp (xem `ROLE_GRANT_PERMISSION`)        |
| GET      | `/universities/:id/users` · `/users/:uid`                 | `users.read`                                               |
| PATCH    | `/users/:uid/status`                                      | `users.manage` trên mọi trường của người đó                |
| PUT      | `/admin/users/:uid/platform-roles`                        | `roles.manage`; SUPER_ADMIN cho SUPER_ADMIN                |
| GET      | `/admin/audit-logs?tenantId=`                             | `audit.read`                                               |

## Đã triển khai (GĐ 2)

| Method        | Endpoint                                            | Quyền                                                           |
| ------------- | --------------------------------------------------- | --------------------------------------------------------------- |
| PATCH         | `/classes/:id/settings`                             | `class.manage`                                                  |
| GET           | `/classes/:id/teams`                                | `class.read` (mã tham gia chỉ cho giảng viên / thành viên nhóm) |
| POST          | `/classes/:id/teams`                                | `teams.manage`, hoặc sinh viên của lớp khi lớp ở chế độ SELF    |
| POST          | `/classes/:id/teams/join`                           | sinh viên của lớp, chế độ SELF                                  |
| POST          | `/classes/:id/teams/from-import` · `/auto-split`    | `teams.manage`                                                  |
| GET           | `/teams/:id`                                        | `company.read`                                                  |
| POST / DELETE | `/teams/:id/members` · `/teams/:id/members/:userId` | `teams.manage` / `teams.manage` hoặc `company.members.manage`   |
| GET / PATCH   | `/companies/:id`                                    | `company.read` / `company.update`                               |
| PUT           | `/companies/:id/members/:userId/positions`          | `company.members.manage`                                        |
| PUT           | `/companies/:id/members/:userId/permissions`        | `class.manage` (giảng viên)                                     |
| GET / PUT     | `/companies/:id/plan`                               | `company.read` / `strategy.manage`                              |
| POST          | `/companies/:id/plan/submit`                        | `company.update` (CEO)                                          |
| POST          | `/companies/:id/plan/approve` · `/reject`           | `companies.approve` (không phải thành viên công ty)             |
| GET / PUT     | `/companies/:id/store`                              | `company.read` / `store.design`                                 |
| POST          | `/companies/:id/store/publish` · `/unpublish`       | `store.design`, công ty ACTIVE                                  |
| POST          | `/companies/:id/assets`                             | `store.design` (PNG/JPEG/WebP ≤ 2 MB)                           |
| GET           | `/public/stores/:slug`                              | đã đăng nhập; bản nháp chỉ thành viên                           |

## Đã triển khai (GĐ 3)

| Method       | Endpoint                                                                    | Quyền                                                                                  |
| ------------ | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET          | `/categories` · `/markets`                                                  | đã đăng nhập                                                                           |
| POST / PATCH | `/categories` · `/categories/:id`                                           | `catalog.manage`                                                                       |
| PUT          | `/markets/:code`                                                            | `catalog.manage`                                                                       |
| POST         | `/admin/catalog/bootstrap`                                                  | `catalog.manage` (idempotent)                                                          |
| GET / POST   | `/companies/:id/products`                                                   | `company.read` / `products.create`                                                     |
| POST         | `/companies/:id/products/import`                                            | `products.create` (`dryRun` mặc định true)                                             |
| GET          | `/companies/:id/products/export.csv`                                        | `company.read`                                                                         |
| GET          | `/classes/:id/products?status=`                                             | `products.approve` (hàng đợi duyệt)                                                    |
| GET / PATCH  | `/products/:id`                                                             | `company.read` / nội dung `products.update` (chỉ DRAFT/REJECTED), giá `pricing.manage` |
| PUT          | `/products/:id/cost`                                                        | `pricing.manage`                                                                       |
| POST         | `/products/:id/duplicate` · `/images` · DELETE `/images/:index`             | `products.create` / `products.update`                                                  |
| POST         | `/products/:id/submit` · `/publish` · `/unpublish`                          | `products.submit`                                                                      |
| POST         | `/products/:id/review` · `/approve` · `/reject` · `/suspend` · `/reinstate` | `products.approve` hoặc `products.moderate`, không phải thành viên công ty             |
| POST         | `/products/:id/revise` · `/archive`                                         | `products.update`                                                                      |
| GET / POST   | `/companies/:id/warehouses`                                                 | `company.read` / `inventory.manage`                                                    |
| GET          | `/companies/:id/inventory` · `/inventory/transactions`                      | `company.read`                                                                         |
| POST         | `/companies/:id/inventory/transactions` · `/inventory/reservations`         | `inventory.manage` + header `Idempotency-Key`                                          |
| DELETE       | `/companies/:id/inventory/reservations/:id`                                 | `inventory.manage`                                                                     |

## Đã triển khai (GĐ 4)

Tất cả yêu cầu đăng nhập (sàn thực hành không công khai). `currency` = tiền tệ hiển thị.

| Method       | Endpoint                                                                                                            | Ghi chú                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| GET          | `/public/home?currency=`                                                                                            | danh mục gốc, nổi bật, theo thị trường, nhà cung cấp |
| GET          | `/public/products?q&category&market&currency&minPrice&maxPrice&moqMax&certified&inStock&supplier&sort&limit&offset` | tìm kiếm + facet + `didYouMean`                      |
| GET          | `/public/products/:id?currency=` · `/public/products/:id/similar`                                                   | chỉ sản phẩm `listed`                                |
| GET          | `/public/suggest?q=`                                                                                                | autocomplete                                         |
| GET          | `/public/suppliers?q&industry&market`                                                                               | công ty ACTIVE có gian hàng đã xuất bản              |
| GET          | `/public/exchange-rates`                                                                                            | tỷ giá hiện hành (mặc định: tham khảo mô phỏng)      |
| PUT          | `/admin/exchange-rates`                                                                                             | `catalog.manage`                                     |
| GET / DELETE | `/me/search-history`                                                                                                | lịch sử tìm kiếm của chính người dùng                |

## Đã triển khai (GĐ 5)

| Method     | Endpoint                                                                                   | Quyền / ghi chú                                                     |
| ---------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| GET        | `/cart?currency&country` · POST `/cart/items` · PATCH/DELETE `/cart/items/:productId/:sku` | chủ giỏ                                                             |
| GET        | `/checkout/quote?country&shippingMethod&paymentCurrency`                                   | chủ giỏ                                                             |
| POST       | `/checkout`                                                                                | `Idempotency-Key`; phương thức `*_LIVE` ⇒ 403 `LIVE_MODE_DISABLED`  |
| GET / POST | `/checkouts/:groupId` · `/checkouts/:groupId/cancel`                                       | người mua                                                           |
| GET / POST | `/payments/:id` · `/payments/:id/simulate`                                                 | người mua, chỉ TRAINING                                             |
| POST       | `/webhooks/simulated`                                                                      | công khai; header `x-vgtrade-signature` (HMAC-SHA256 trên raw body) |
| GET        | `/me/orders` · `/companies/:id/orders?status`                                              | người mua / `orders.read`                                           |
| GET        | `/orders/:id` · `/orders/:id/tracking`                                                     | người mua hoặc `orders.read`                                        |
| POST       | `/orders/:id/process`                                                                      | `orders.manage`                                                     |
| POST       | `/orders/:id/ship` · `/orders/:id/shipment/advance`                                        | `logistics.manage` (advance: hoặc `simulation.manage`)              |
| POST       | `/orders/:id/cancel` · `/orders/:id/return-request`                                        | người mua / `orders.manage`                                         |
| POST       | `/orders/:id/refunds`                                                                      | `payments.refund` + `Idempotency-Key`                               |
| POST / GET | `/orders/:id/reviews` · `/public/products/:id/reviews`                                     | người mua sau khi giao / đã đăng nhập                               |

## Đã triển khai (GĐ 6)

| Method     | Endpoint                                                                                       | Quyền / ghi chú                                                             |
| ---------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| GET        | `/incoterms`                                                                                   | hướng dẫn Incoterms® 2020                                                   |
| POST       | `/rfqs`                                                                                        | người dùng đã đăng nhập; trả về danh sách nhà cung cấp được gợi ý (T12)     |
| GET        | `/me/rfqs` · `/rfqs/board` · `/rfqs/:id`                                                       | người mua / bảng công khai (ẩn danh) / người mua hoặc nhà cung cấp được xem |
| GET        | `/companies/:id/rfqs`                                                                          | `company.read` – RFQ phù hợp kèm lý do & trạng thái báo giá                 |
| POST       | `/rfqs/:id/close`                                                                              | người mua                                                                   |
| GET        | `/rfqs/:id/quotations?currency`                                                                | người mua – so sánh quy đổi                                                 |
| PUT        | `/rfqs/:id/quotations/:companyId`                                                              | `quotations.manage` – lưu nháp                                              |
| GET        | `/quotations/:id` · `/companies/:id/quotations`                                                | người mua hoặc `company.read`                                               |
| POST       | `/quotations/:id/send` · `/withdraw`                                                           | `quotations.manage` – gửi tạo phiên bản mới (T13)                           |
| POST       | `/quotations/:id/counter` · `/accept` · `/sample-order`                                        | người mua                                                                   |
| GET        | `/quotations/:id/versions/:v/pdf` · `/documents/:id/pdf`                                       | các bên liên quan – `application/pdf`                                       |
| POST / GET | `/conversations` · `/me/conversations` · `/companies/:id/conversations` · `/conversations/:id` | người mua / `company.read`                                                  |
| POST       | `/conversations/:id/messages`                                                                  | người mua hoặc `customers.manage`/`quotations.manage`                       |
| POST       | `/conversations/:id/messages/:mid/report` · `/block` · `/unblock`                              | các bên                                                                     |
| GET / POST | `/me/notifications` · `/me/notifications/:id/read`                                             | chủ thông báo / thành viên công ty                                          |

## Đã triển khai (GĐ 7)

| Method                | Endpoint                                                                            | Quyền / ghi chú                                                                 |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| GET / PUT             | `/classes/:id/simulation`                                                           | `class.read` / `simulation.manage` – vốn, ngân sách QC, vòng, hiển thị xếp hạng |
| GET                   | `/classes/:id/leaderboard` · `/leaderboard/rounds`                                  | `leaderboard.read`; sinh viên chỉ khi đã công bố, chỉ tiêu chí được công bố     |
| POST                  | `/classes/:id/leaderboard/close-round`                                              | `simulation.manage`                                                             |
| GET                   | `/scenario-library` · `/classes/:id/scenarios`                                      | đã đăng nhập / `class.read` (sinh viên: tình huống áp dụng cho công ty mình)    |
| POST                  | `/classes/:id/scenarios` · `/scenarios/:id/end`                                     | `simulation.manage` của đúng lớp (T16)                                          |
| GET / POST            | `/classes/:id/assignments` · `/assignments/apply-plan`                              | `class.read` / `assignments.manage`                                             |
| PATCH / DELETE / POST | `/assignments/:id` · `/publish` · `/unpublish`                                      | `assignments.manage`                                                            |
| GET                   | `/assignments/:id/my-submission`                                                    | sinh viên của lớp                                                               |
| POST / DELETE         | `/assignments/:id/my-submission/files[/:index]` · `/my-submission/submit`           | sinh viên; file ≤ 5 MB, kiểm tra magic bytes                                    |
| GET                   | `/assignments/:id/submissions` · `/submissions/:id` · `/submissions/:id/file?path=` | `grades.read` hoặc chủ bài                                                      |
| GET / PUT             | `/classes/:id/rubric`                                                               | `class.read` / `grades.manage` (phiên bản)                                      |
| PUT / GET             | `/submissions/:id/grade`                                                            | `grades.manage` (T17) / chủ bài sau khi công bố                                 |
| POST                  | `/assignments/:id/publish-grades`                                                   | `grades.publish`                                                                |
| GET                   | `/classes/:id/my-grades` · `/gradebook` · `/gradebook.csv`                          | sinh viên / `grades.read` / `grades.publish`                                    |
| GET                   | `/classes/:id/activity?days=`                                                       | `students.read`                                                                 |

## Đã triển khai (GĐ 8)

| Method     | Endpoint                                  | Quyền / ghi chú                                                    |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------ |
| GET        | `/companies/:id/ai/usage`                 | `ai.use` – lượt đã dùng / hạn mức / nhà cung cấp                   |
| POST       | `/companies/:id/ai/coach`                 | `ai.use` – `{question, sessionId?}`; chỉ dữ liệu công ty này (T19) |
| GET        | `/companies/:id/ai/sessions[/:sessionId]` | `ai.use`                                                           |
| POST       | `/companies/:id/ai/translate`             | `ai.use` – `{text, to: en\|vi}`                                    |
| POST       | `/products/:id/ai/describe`               | `ai.use` + `products.update` – bản nháp, không lưu                 |
| GET        | `/ai-buyer-templates`                     | đã đăng nhập                                                       |
| GET / POST | `/classes/:id/ai-buyers`                  | `simulation.manage`                                                |
| POST       | `/ai-buyers/:id/rfqs`                     | `simulation.manage` – công ty cùng lớp, RFQ mời đích danh          |
| POST       | `/orders/:id/ai-buyer-payment`            | `simulation.manage` – thanh toán mô phỏng cho đơn của khách AI     |

Lỗi mới: `429 AI_QUOTA_EXCEEDED`, `502 AI_UNAVAILABLE`.

## Đã triển khai (GĐ 9)

| Method             | Endpoint                                                    | Quyền / ghi chú                                        |
| ------------------ | ----------------------------------------------------------- | ------------------------------------------------------ |
| GET                | `/companies/:id/dashboard?months=`                          | `analytics.read`; phần tài chính cần `finance.read`    |
| GET / POST         | `/companies/:id/vouchers`                                   | `analytics.read` / `marketing.manage`                  |
| PUT                | `/vouchers/:id/status`                                      | `marketing.manage`                                     |
| GET                | `/checkout/quote?…&vouchers=A,B`                            | thêm `voucherIssues`, `discountMinor` mỗi nhà bán      |
| POST               | `/checkout` (`voucherCodes[]`)                              | 422 nếu có mã không dùng được                          |
| GET / POST         | `/companies/:id/ad-campaigns`                               | `analytics.read` / `marketing.manage`                  |
| PUT                | `/ad-campaigns/:id/status`                                  | `marketing.manage`                                     |
| GET / POST         | `/public/sponsored` · `/public/sponsored/:token/click`      | đã đăng nhập                                           |
| GET / POST         | `/companies/:id/crm` · `/crm/customers` · `/crm/leads`      | đọc: bán hàng hoặc giảng viên; ghi: `customers.manage` |
| GET / PATCH / POST | `/leads/:id` · `/leads/:id/stage` · `/leads/:id/activities` | `customers.manage` (ghi)                               |
| GET                | `/admin/dashboard`                                          | `platform.manage` hoặc `finance.platform`              |
| GET / POST         | `/admin/companies` · `/admin/companies/:id/status`          | `platform.manage`                                      |
| GET                | `/admin/products?status=` · `/admin/reports?status=`        | `products.moderate`                                    |
| GET                | `/classes/:id/reports`                                      | `class.manage`                                         |
| POST               | `/reports/:id/resolve`                                      | kiểm duyệt viên hoặc giảng viên của lớp                |
| POST               | `/public/products/:id/report`                               | đã đăng nhập, mỗi người một báo cáo mở                 |

## Đã triển khai (GĐ 10)

| Method | Đường dẫn                    | Quyền                                               |
| ------ | ---------------------------- | --------------------------------------------------- |
| POST   | `/internal/jobs/maintenance` | Chỉ Cloud Scheduler (token OIDC của `vgtrade-jobs`) |

Giới hạn mặc định 300 request/phút cho mỗi người dùng. Swagger tắt ở production trừ khi đặt `ENABLE_API_DOCS`.
