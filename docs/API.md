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
