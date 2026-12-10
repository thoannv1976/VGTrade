# TASKS – Kế hoạch triển khai & tiến độ

Quy ước: `[x]` = đã có code + test pass; `[ ]` = chưa làm; `[~]` = làm một phần (ghi rõ phần còn thiếu).

## GĐ 0 – Tài liệu & nền móng ✅

- [x] Tài liệu: CLAUDE.md, PRD, ARCHITECTURE, DATABASE, RBAC, API, SECURITY, DEPLOYMENT, TASKS
- [x] Monorepo pnpm + Turborepo, TypeScript strict, ESLint, Prettier
- [x] `@vgtrade/types`: 17 vai trò, 7 chức danh, trạng thái tài khoản/sản phẩm/đơn hàng, Incoterms 2020, tiền tệ (3 test)
- [x] `@vgtrade/permissions`: RBAC + phạm vi, ma trận công ty, tách TRAINING/LIVE (19 test)
- [x] `@vgtrade/validation`: Zod schema (import sinh viên, tiền, văn bản đa ngôn ngữ) (4 test)
- [x] `@vgtrade/shared-utils`: tiền tệ minor units, quy đổi, giá sỉ theo bậc, slug tiếng Việt (6 test)
- [x] API NestJS: `/api/v1`, Swagger `/api/docs`, request id, lỗi chuẩn, guard xác thực Firebase toàn cục, chặn tài khoản bị khóa, chặn LIVE khi chưa bật (9 test e2e)
- [x] Web Next.js: layout, trang chủ, khung Buyer/Seller/Education/Admin, Firebase Auth client, API client (2 test)
- [x] Firebase: firebase.json, emulators, Firestore & Storage Rules deny-by-default (12 test trên emulator)
- [x] GitHub Actions CI: lint, typecheck, test, build, test Security Rules

**Hạn chế đã biết:** chưa có shadcn/ui và next-intl (đưa vào GĐ 1 khi dựng form & giao diện song ngữ);
chưa thêm Firebase vào project `vgtrade` trên cloud (chờ xác nhận region).

## GĐ 1 – Quản lý người dùng & đa tổ chức

- [ ] Đăng ký / đăng nhập (email + Google) / đăng xuất / quên mật khẩu / xác thực email (web)
- [ ] `users`, vòng đời tài khoản + revoke refresh token khi khóa (SEC16)
- [ ] Trường, khoa, học kỳ, môn, lớp (API + màn hình admin/trường)
- [ ] Membership: cấp / thu hồi theo phạm vi, `GET /me/memberships`
- [ ] Custom claims `platformRoles` + script bootstrap SUPER_ADMIN
- [ ] Import sinh viên Excel/CSV: preview, lỗi từng dòng, trùng mã SV/email, lời mời (T01, T21)
- [ ] Audit log, lịch sử đăng nhập (SEC13)
- [ ] Rate limiting (SEC09)
- [ ] shadcn/ui, next-intl (EN/VI)
- [ ] Test: T01, T03, T04, T05, T18, T21, T22 (API trên emulator)

## GĐ 2 – Nhóm, Công ty, Gian hàng

- [ ] Tạo nhóm / tự lập nhóm (4–8 người, cấu hình được)
- [ ] 1 nhóm ↔ 1 công ty + 1 gian hàng; quy trình thành lập 8 bước; giảng viên duyệt kế hoạch
- [ ] Phân công CEO…CTO, kiêm nhiệm, luân chuyển; chỉnh quyền chi tiết
- [ ] Hồ sơ công ty (mục 11.1), gian hàng `/store/{slug}` với trình thiết kế theo mẫu
- [ ] Test: T02 + cô lập công ty qua API
- [ ] ⏸ Điểm dừng duyệt #1

## GĐ 3 → GĐ 10

- [ ] GĐ 3 – Sản phẩm & kho: danh mục, sản phẩm đa ngôn ngữ, SKU, giá sỉ theo bậc, giá vốn tách riêng, quy trình duyệt, nhiều kho, lô/hạn dùng (T06, T07)
- [ ] GĐ 4 – Marketplace công khai: trang chủ, tìm kiếm/lọc, chi tiết sản phẩm, gian hàng, đa tiền tệ
- [ ] GĐ 5 – B2C: giỏ nhiều nhà bán, tách đơn, thanh toán & vận chuyển giả lập, webhook chống trùng, hoàn tiền (T08–T11, T14, T23)
- [ ] GĐ 6 – B2B: RFQ, gợi ý nhà cung cấp, báo giá nhiều phiên bản, Incoterms, PDF, PI, chat (T12, T13)
- [ ] GĐ 7 – Education Center: nhiệm vụ 15 tuần, rubric, chấm điểm, mô phỏng, bảng xếp hạng (T16, T17)
- [ ] GĐ 8 – AI (Gemini): Business Coach, Buyer Simulation, viết/dịch nội dung, quota (T15, T19)
- [ ] GĐ 9 – Dashboard, voucher/quảng cáo ảo, CRM cơ bản, Platform Admin
- [ ] GĐ 10 – Cloud Run, Secret Manager, WIF deploy, seed demo, backup, test tải, rollback (T20, T24, T25)

## Ánh xạ kiểm thử nghiệm thu (T01–T25)

| Mã   | Nội dung                                  | GĐ   | Trạng thái                                                              |
| ---- | ----------------------------------------- | ---- | ----------------------------------------------------------------------- |
| T03  | Sinh viên đăng nhập thấy đúng công ty     | 1    | [ ]                                                                     |
| T04  | Truy cập công ty khác bị từ chối          | 0–2  | [~] tầng permissions + Rules đã test; còn test qua API                  |
| T05  | Trường A truy cập trường B bị từ chối     | 0–1  | [~] tầng permissions đã test                                            |
| T07  | Sản phẩm chưa duyệt không hiện            | 0–4  | [~] Rules đã test; còn API marketplace                                  |
| T18  | Thu hồi quyền                             | 0–1  | [~] permissions + guard đã test; còn revoke token                       |
| T22  | Đổi companyId trên request bị từ chối     | 0–1  | [~] permissions + Rules (không tự cấp membership) đã test; còn test API |
| T23  | Training gọi API thanh toán thật bị chặn  | 0–5  | [~] API không khởi động LIVE khi chưa bật; còn PaymentProvider          |
| Khác | T01, T02, T06, T08–T17, T19–T21, T24, T25 | 1–10 | [ ]                                                                     |
