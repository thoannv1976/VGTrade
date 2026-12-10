# RBAC – Phân quyền theo vai trò và phạm vi

Nguồn sự thật: `packages/permissions/src/index.ts` (bảng dưới được sinh từ code; khi sửa code phải cập nhật bảng).

## 1. Mô hình

- **Membership** = (người dùng, **phạm vi**, vai trò[], quyền cấp thêm[], quyền thu hồi[], mode, trạng thái).
- **Phạm vi:** `PLATFORM` ⊃ `UNIVERSITY(tenantId)` ⊃ `FACULTY(facultyId)` ⊃ `CLASS(classId)` ⊃ `COMPANY(companyId)`.
- Một membership **phủ** tài nguyên khi id phạm vi trùng với id lưu trên tài nguyên (id thiếu không bao giờ khớp).
- `can(principal, permission, resource)` trả `true` chỉ khi:
  1. tài khoản `ACTIVE`;
  2. tồn tại membership `ACTIVE` phủ tài nguyên;
  3. `mode` của membership và tài nguyên khớp (TRAINING không chạm LIVE);
  4. quyền có trong (quyền của vai trò ∪ cấp thêm) − thu hồi.
- Vai trò chỉ có hiệu lực ở phạm vi cho phép (vd. `COMPANY_CEO` chỉ ở `COMPANY`, `LECTURER` chỉ ở `CLASS`, vai trò sàn chỉ ở `PLATFORM`).
- Vai trò sàn (`SUPER_ADMIN`, `PLATFORM_ADMIN`, `MODERATOR`, `PLATFORM_FINANCE`, `SUPPORT_AGENT`) nằm trong Firebase custom claim `platformRoles`; quyền chi tiết khác nằm trong collection `memberships`.
- **Quyền nhạy cảm** (`payments.refund`, `contracts.commit`, `payout.manage`): ở chế độ **LIVE** không bao giờ suy ra từ chức danh, chỉ khi được cấp riêng (`grantedPermissions`).

## 2. Ma trận công ty sinh viên (mặc định, mục 9.1 đặc tả)

Giảng viên có thể điều chỉnh từng thành viên bằng `grantedPermissions` / `revokedPermissions`.

| Quyền                    | CEO | CMO | CSO | COO | CFO | CPO | CTO |
| ------------------------ | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `company.read`           |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |
| `products.read`          |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |
| `orders.read`            |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |
| `analytics.read`         |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |
| `ai.use`                 |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |  ✓  |
| `company.update`         |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |
| `company.members.manage` |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |
| `strategy.manage`        |  ✓  |  ✓  |  ✓  |  —  |  ✓  |  —  |  —  |
| `products.create`        |  ✓  |  —  |  —  |  ✓  |  —  |  ✓  |  —  |
| `products.update`        |  ✓  |  —  |  —  |  ✓  |  —  |  ✓  |  —  |
| `products.submit`        |  ✓  |  —  |  —  |  ✓  |  —  |  ✓  |  —  |
| `pricing.manage`         |  ✓  |  —  |  ✓  |  —  |  ✓  |  ✓  |  —  |
| `marketing.manage`       |  ✓  |  ✓  |  —  |  —  |  —  |  —  |  —  |
| `customers.manage`       |  ✓  |  ✓  |  ✓  |  —  |  —  |  —  |  —  |
| `quotations.manage`      |  ✓  |  —  |  ✓  |  —  |  —  |  —  |  —  |
| `orders.manage`          |  ✓  |  —  |  ✓  |  ✓  |  —  |  —  |  —  |
| `inventory.manage`       |  ✓  |  —  |  —  |  ✓  |  —  |  —  |  —  |
| `logistics.manage`       |  ✓  |  —  |  —  |  ✓  |  —  |  —  |  —  |
| `finance.read`           |  ✓  |  —  |  —  |  —  |  ✓  |  —  |  —  |
| `store.design`           |  ✓  |  ✓  |  —  |  —  |  —  |  ✓  |  ✓  |
| `payments.refund` ⚠      |  ✓  |  —  |  —  |  —  |  ✓  |  —  |  —  |
| `contracts.commit` ⚠     |  ✓  |  —  |  —  |  —  |  —  |  —  |  —  |

⚠ = chỉ áp dụng ở TRAINING (giao dịch mô phỏng). Ở LIVE phải cấp riêng.

## 3. Vai trò hệ thống

| Vai trò                             | Phạm vi    | Quyền                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SUPER_ADMIN                         | PLATFORM   | `*`                                                                                                                                                                                                                                                                                   |
| PLATFORM_ADMIN                      | PLATFORM   | platform.manage, tenants.manage, users.read/manage, roles.manage, catalog.manage, products.moderate, audit.read, university.read, class.read, company.read, products.read, orders.read, analytics.read                                                                                |
| MODERATOR                           | PLATFORM   | products.moderate, products.read, company.read                                                                                                                                                                                                                                        |
| PLATFORM_FINANCE                    | PLATFORM   | finance.platform, finance.read, orders.read, company.read                                                                                                                                                                                                                             |
| SUPPORT_AGENT                       | PLATFORM   | support.tickets, users.read, orders.read, company.read                                                                                                                                                                                                                                |
| UNIVERSITY_ADMIN                    | UNIVERSITY | university.read/manage, faculties/semesters/courses/classes.manage, users.read/manage, audit.read, class.read/manage, students.read/import, teams.manage, leaderboard.read, grades.read, company.read, products.read, orders.read, analytics.read                                     |
| FACULTY_ADMIN                       | FACULTY    | university.read, semesters/courses/classes.manage, users.read, class.read/manage, students.read/import, teams.manage, leaderboard.read, grades.read, company/products/orders/analytics.read                                                                                           |
| LECTURER                            | CLASS      | university.read, class.read/manage, students.read/import, teams.manage, companies.create/approve, company.members.manage, products.approve, assignments.manage, grades.read/manage/publish, simulation.manage, leaderboard.read, finance.read, company/products/orders/analytics.read |
| TEACHING_ASSISTANT                  | CLASS      | class.read, students.read, grades.read, leaderboard.read, company/products/orders/analytics.read                                                                                                                                                                                      |
| STUDENT                             | CLASS      | class.read, assignments.submit, leaderboard.read (dữ liệu công ty chỉ qua membership COMPANY)                                                                                                                                                                                         |
| COMPANY_OWNER                       | COMPANY    | toàn bộ quyền công ty + payout.manage (doanh nghiệp thật, V2)                                                                                                                                                                                                                         |
| COMPANY_STAFF                       | COMPANY    | company/products/orders/analytics.read, ai.use                                                                                                                                                                                                                                        |
| B2C_BUYER                           | PLATFORM   | cart.manage, orders.place, reviews.create (chỉ trên tài nguyên của chính mình)                                                                                                                                                                                                        |
| B2B_BUYER                           | PLATFORM   | cart.manage, orders.place, rfq.create, reviews.create                                                                                                                                                                                                                                 |
| LOGISTICS_PARTNER, AFFILIATE, GUEST | PLATFORM   | (chưa có quyền – bổ sung ở V2/V3)                                                                                                                                                                                                                                                     |

## 4. Quy tắc quản lý thành viên công ty

- Chức danh do **CEO** (`company.members.manage`) hoặc **giảng viên** phân công; công ty luôn phải còn ít nhất 1 CEO.
- Quyền chi tiết (`grantedPermissions` / `revokedPermissions`) chỉ **giảng viên/quản trị lớp** (`class.manage`) chỉnh,
  trong danh sách `ADJUSTABLE_COMPANY_PERMISSIONS`.
- Người duyệt kế hoạch (`companies.approve`) không được là thành viên của chính công ty đó.
- Gỡ sinh viên khỏi lớp ⇒ membership công ty bị thu hồi cùng lúc.

## 5. Bảo đảm được kiểm thử

`packages/permissions/src/index.test.ts` (19 test): cô lập công ty (T04, T22), cô lập trường (T05), giảng viên
chỉ duyệt trong lớp mình, khóa tài khoản / thu hồi membership (T18), tách TRAINING/LIVE, quyền nhạy cảm ở LIVE,
quyền cấp thêm / thu hồi chi tiết, vai trò sai phạm vi không có hiệu lực.
