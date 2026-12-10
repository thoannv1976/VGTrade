# ARCHITECTURE – VGTrade

## 1. Tổng quan

Cloud-native, API-first, multi-tenant, **modular monolith** cho MVP.

```
            ┌───────────────────────────── Browser ─────────────────────────────┐
            │  Next.js web (SSR)   ── Firebase Auth SDK (đăng nhập, ID token) ──┐ │
            └──────────┬─────────────────────────────────────────────────────┬─┘ │
                       │ HTTPS + Bearer ID token                             │   │
                       ▼                                                     │   │
            ┌──────────────────────┐   Admin SDK   ┌──────────────────────┐  │   │
            │ Cloud Run: vgtrade-api│─────────────▶│ Firestore / Storage  │◀─┘   │
            │ NestJS /api/v1        │               │ (Rules deny-default) │ đọc công khai
            │  auth → permissions   │               └──────────────────────┘
            │  → module → repo      │──▶ Secret Manager, Vertex AI (Gemini),
            └──────────────────────┘    Cloud Tasks (mô phỏng, batch)
            ┌──────────────────────┐
            │ Cloud Run: vgtrade-web│  Next.js (marketplace, buyer, seller, edu, admin)
            └──────────────────────┘
```

## 2. Thành phần

| Lớp     | Công nghệ                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------- |
| Web     | Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, next-intl, React Hook Form + Zod, Recharts |
| API     | NestJS, firebase-admin, Swagger/OpenAPI, Zod validation                                                    |
| Dữ liệu | Cloud Firestore (Native mode), Cloud Storage for Firebase                                                  |
| Auth    | Firebase Authentication (email/password, Google)                                                           |
| Hạ tầng | Cloud Run, Artifact Registry, Secret Manager, Cloud Tasks, Cloud Logging/Monitoring                        |
| CI/CD   | GitHub Actions (+ Workload Identity Federation khi deploy)                                                 |
| Test    | Vitest, @firebase/rules-unit-testing, Firebase Emulator Suite, Playwright                                  |

## 3. Module backend (apps/api/src/modules)

`health`, `auth` (verify token, current user), `tenancy` (universities, faculties, semesters, courses, classes),
`users` (invite, import, lifecycle), `memberships`, `teams`, `companies`, `stores`, `catalog` (categories,
products), `inventory`, `cart`, `orders`, `rfq`, `quotations`, `payments` (PaymentProvider), `logistics`
(LogisticsProvider), `education` (assignments, rubrics, grades), `simulation`, `ai` (AIProvider), `audit`.

Mỗi module: controller (HTTP, DTO validate) → service (nghiệp vụ + kiểm tra quyền) → repository (Firestore).
Module không truy cập repository của module khác trực tiếp; gọi qua service export.

## 4. Luồng xác thực & phân quyền

1. Web đăng nhập Firebase Auth → lấy ID token.
2. Gọi API với `Authorization: Bearer <token>`.
3. `FirebaseAuthGuard` verify token (kiểm tra revoked), nạp `users/{uid}` + `memberships` đang ACTIVE.
4. Service gọi `can(principal, permission, scope)` từ `@vgtrade/permissions`. Từ chối mặc định.
5. Custom claims chỉ chứa `platformRoles` (vd SUPER_ADMIN) – gọn và ổn định.

## 5. Môi trường

| Môi trường     | Project                        | Ghi chú                                                  |
| -------------- | ------------------------------ | -------------------------------------------------------- |
| local          | `demo-vgtrade` (Emulator)      | Không cần credentials, không đụng cloud                  |
| training (edu) | `vgtrade`                      | Môi trường thực hành chính thức của MVP                  |
| live           | `vgtrade-live-prod` (chưa tạo) | Chỉ tạo ở Version 2, project/credentials riêng hoàn toàn |

Biến `APP_MODE=TRAINING|LIVE`, `LIVE_MODE_ENABLED=false`. API từ chối khởi động nếu `APP_MODE=LIVE` mà
`LIVE_MODE_ENABLED` chưa bật.

## 6. Quyết định kiến trúc (ADR rút gọn)

- **ADR-01:** Một app Next.js với route groups thay vì 5 app – giảm chi phí deploy, vẫn tách theo thư mục.
- **ADR-02:** Mọi ghi dữ liệu qua API (Admin SDK); client SDK chỉ đọc dữ liệu công khai → Rules đơn giản, an toàn.
- **ADR-03:** Tìm kiếm MVP bằng API + Firestore (keywords array, filter); search engine riêng ở V2.
- **ADR-04:** Packages build bằng tsup (CJS + ESM) để dùng chung cho NestJS (CJS) và Next.js (ESM).
- **ADR-05:** Region `asia-southeast1` (đề xuất, cần xác nhận trước khi tạo Firestore).
