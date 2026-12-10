# DEPLOYMENT – Triển khai

## 1. Chạy cục bộ (không cần tài khoản cloud)

Yêu cầu: Node ≥ 24, pnpm 10, Java 21+ (Firebase Emulator). `firebase-tools` đã nằm trong devDependencies.

```bash
pnpm install
pnpm build
pnpm emulators          # terminal 1 – Auth :9098, Firestore :8085, Storage :9198, UI http://localhost:4001
pnpm seed:dev           # terminal 2 – dữ liệu demo; mật khẩu ngẫu nhiên → demo-accounts.local.txt (không commit)
pnpm --filter @vgtrade/api start   # terminal 2 – http://localhost:8081/api/v1 (Swagger: /api/docs)
pnpm --filter @vgtrade/web dev     # terminal 3 – http://localhost:3000
```

- Project `demo-vgtrade` chỉ nói chuyện với emulator, không đụng cloud. Email (đặt mật khẩu, xác thực) xem trong
  Emulator UI → Authentication.
- `pnpm emulators:resume` khởi động lại với dữ liệu đã lưu ở `.emulator-data/`.
- Cổng dev khác cổng mặc định của Firebase để không đụng các dự án khác trên cùng máy; bộ test dùng
  `firebase.test.json` (cổng 18080/19099/19199).

## Kiểm thử

```bash
pnpm test         # unit + e2e (không cần emulator)
pnpm test:rules   # Firestore/Storage rules trên emulator
pnpm test:int     # API tích hợp trên emulator (T01, T03, T04, T05, T18, T21, T22…)
```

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
