# CLAUDE.md – VGTrade Platform

Hướng dẫn cho Claude Code (và lập trình viên) khi làm việc trong repo này.

## Dự án

VGTrade – Vietnam Global Trade Marketplace: sàn TMĐT xuyên biên giới B2B + B2C, multi-tenant
(nhiều trường → lớp → nhóm sinh viên → công ty), kèm Education Center. Đặc tả gốc: `docs/PRD.md`.
Kế hoạch & tiến độ: `docs/TASKS.md`.

## Cấu trúc

```
apps/web        Next.js (App Router) – marketplace, buyer, seller, edu, admin (route groups)
apps/api        NestJS REST API /api/v1 – modular monolith
packages/types        Enum, kiểu domain, state machine (không phụ thuộc runtime)
packages/permissions  RBAC + kiểm tra phạm vi (scope) – nguồn sự thật duy nhất cho quyền
packages/validation   Zod schema dùng chung client/server
packages/shared-utils Tiền tệ (minor units), slug, id
firebase/       firestore.rules, storage.rules, indexes, seed
tests/security  Test Security Rules trên Firebase Emulator
docs/           PRD, ARCHITECTURE, DATABASE, RBAC, API, SECURITY, DEPLOYMENT, TASKS, guides/
```

## Lệnh

- `pnpm install` – cài đặt
- `pnpm build | lint | typecheck | test` – qua Turborepo
- `pnpm test:rules` – test Security Rules trên emulator (cần Java)
- `pnpm test:int` – test tích hợp API trên emulator (cổng riêng trong `firebase.test.json`)
- `pnpm emulators` – Firebase Emulator Suite cho dev (project `demo-vgtrade`, cổng 9098/8085/9198, UI 4001)
- `pnpm seed:dev` – dữ liệu demo trên emulator dev; mật khẩu → `demo-accounts.local.txt` (git-ignored)
- `pnpm --filter @vgtrade/api start` (sau build), `pnpm --filter @vgtrade/web dev`

## Quy tắc bắt buộc

1. **Quyền kiểm tra ở backend.** Mọi endpoint được bảo vệ phải xác thực Firebase ID token và gọi
   `@vgtrade/permissions`. Admin SDK bỏ qua Security Rules → backend phải tự kiểm tra trước mọi thao tác.
2. **Client không quyết định** `tenantId`, `companyId`, giá cuối cùng, quyền. Backend suy ra từ membership
   và tính lại từ dữ liệu tin cậy.
3. **Firestore/Storage Rules deny-by-default.** Client chỉ đọc dữ liệu công khai + hồ sơ của chính mình; mọi
   ghi đi qua API.
4. **Tách TRAINING / LIVE.** Mọi bản ghi nghiệp vụ có `mode`. `LIVE` bị khóa (`LIVE_MODE_ENABLED=false`)
   cho tới khi có phê duyệt pháp lý/thanh toán. Không bao giờ gọi provider thanh toán thật trong TRAINING.
5. **Tiền tệ** lưu số nguyên minor units (`amountMinor`) + mã tiền tệ; không dùng float cho tính toán tài chính.
6. **Thao tác tài chính/tồn kho** dùng Firestore transaction + idempotency key.
7. **Dữ liệu công khai tách khỏi dữ liệu nội bộ** (giá vốn ở `productCosts`, hồ sơ KYB riêng).
8. **Dữ liệu mô phỏng/AI** luôn gắn `simulated: true`, không lẫn vào số liệu thương mại thật.
9. **Không commit bí mật.** Repo GitHub là PUBLIC. Secret ở Secret Manager / `.env` cục bộ (bị ignore).
10. Không đánh dấu hoàn thành trong `docs/TASKS.md` khi chưa có backend + lưu trữ + test pass.

## Mẫu module API

Controller parse body bằng Zod (`parse(Schema, body)`) → service gọi `authz.assert(principal, permission, scope)`
với scope lấy từ **bản ghi trong DB** → ghi dữ liệu → `audit.log(...)`. Thêm test tích hợp vào
`apps/api/test/integration/` cho mọi đường đi phân quyền mới.

## Quy ước code

- TypeScript strict. Không `any` trừ khi có chú thích lý do.
- Tên collection Firestore: camelCase số nhiều (`companies`, `memberships`).
- Mã lỗi API chuẩn: `{ error: { code, message, requestId } }`.
- Commit: tiếng Anh, dạng `feat(api): ...`, `chore: ...`.
