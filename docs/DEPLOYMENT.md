# DEPLOYMENT – Triển khai

## 1. Chạy cục bộ (không cần tài khoản cloud)

Yêu cầu: Node ≥ 24, pnpm 10, Java 21 (cho Firebase Emulator), firebase CLI.

```bash
pnpm install
pnpm build
pnpm emulators            # Auth :9099, Firestore :8080, Storage :9199, UI :4000
pnpm --filter @vgtrade/api dev   # http://localhost:8081/api/v1  (Swagger: /api/docs)
pnpm --filter @vgtrade/web dev   # http://localhost:3000
```

Sao chép `.env.example` thành `apps/api/.env` và `apps/web/.env.local` khi cần đổi cấu hình.

## 2. Môi trường cloud

| Môi trường     | GCP/Firebase project | Trạng thái                                     |
| -------------- | -------------------- | ---------------------------------------------- |
| Training (edu) | `vgtrade`            | Billing đã bật; Firebase chưa thêm vào project |
| Live           | `vgtrade-live-prod`  | Chưa tạo – chỉ ở Version 2                     |

Region đề xuất: `asia-southeast1`. Vị trí Firestore **không đổi được** sau khi tạo.

## 3. Các bước chuẩn bị project `vgtrade` (GĐ 10, cần chủ project xác nhận)

1. Thêm Firebase: `firebase projects:addfirebase vgtrade`.
2. Tạo Firestore (Native) ở region đã chọn; bật Authentication (Email/Password, Google); tạo Storage bucket.
3. Bật API: `run`, `artifactregistry`, `secretmanager`, `cloudbuild`, `iamcredentials`, `aiplatform`, `cloudtasks`.
4. Tạo Artifact Registry `vgtrade` (Docker) ở region đã chọn.
5. Service account:
   - `vgtrade-api@vgtrade.iam.gserviceaccount.com`: `datastore.user`, `firebaseauth.admin`, `storage.objectAdmin` (bucket), `secretmanager.secretAccessor`, `aiplatform.user`.
   - `vgtrade-web@...`: không quyền dữ liệu.
   - `github-deployer@...`: `run.admin`, `artifactregistry.writer`, `iam.serviceAccountUser` – dùng qua Workload Identity Federation (không tạo key JSON).
6. Workload Identity Pool cho GitHub repo `thoannv1976/VGTrade` (chỉ nhánh `main`).
7. Cảnh báo ngân sách; Cloud Run `max-instances` giới hạn.

## 4. Deploy

- Rules/indexes: `firebase deploy --only firestore,storage --project vgtrade`
- Ứng dụng: GitHub Actions workflow `deploy.yml` (thêm ở GĐ 10) build Docker → Artifact Registry → Cloud Run.

## 5. Rollback

Cloud Run giữ các revision: `gcloud run services update-traffic vgtrade-api --to-revisions=<rev>=100 --project vgtrade --region asia-southeast1`.

## 6. Backup

Firestore scheduled export hằng ngày sang bucket `gs://vgtrade-backups` (GĐ 10), kiểm thử restore định kỳ.
