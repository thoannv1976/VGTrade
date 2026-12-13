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

| Môi trường     | GCP/Firebase project | Trạng thái                   |
| -------------- | -------------------- | ---------------------------- |
| Training (edu) | `vgtrade`            | Đang chạy, `asia-southeast1` |
| Live           | `vgtrade-live-prod`  | Chưa tạo – chỉ ở Version 2   |

| Thành phần     | Chi tiết                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Web            | Cloud Run `vgtrade-web` – <https://vgtrade-web-799313675725.asia-southeast1.run.app>                                        |
| API            | Cloud Run `vgtrade-api` – <https://vgtrade-api-799313675725.asia-southeast1.run.app/api/v1> (Swagger tắt)                   |
| Giới hạn       | Mỗi dịch vụ 0–5 instance: rảnh thì không tốn tiền máy chủ, lần mở đầu chậm vài giây                                         |
| Dữ liệu        | Firestore `(default)`: chống xóa, PITR 7 ngày, sao lưu hằng ngày giữ 7 ngày                                                 |
| File           | Storage `vgtrade.firebasestorage.app`                                                                                       |
| Bí mật         | Secret Manager `payment-simulator-secret`                                                                                   |
| Tác vụ định kỳ | Cloud Scheduler `vgtrade-maintenance`, mỗi giờ ở phút 15: hủy đơn chưa trả quá 24 giờ, đóng RFQ hết hạn, nhắc lịch chăm sóc |
| Cảnh báo       | Ngân sách 500.000 đ/tháng (50/90/100%); email khi có lỗi máy chủ (tối đa một thư mỗi giờ)                                   |

Vị trí Firestore **không đổi được** sau khi tạo.

## 3. Tài khoản dịch vụ (không có file khóa nào)

| Tài khoản         | Quyền                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `vgtrade-api`     | `datastore.user`, `firebaseauth.admin`, `storage.objectAdmin` trên đúng bucket, đọc đúng một secret |
| `vgtrade-web`     | Không có quyền dữ liệu                                                                              |
| `vgtrade-jobs`    | Chỉ dùng để Scheduler ký lời gọi vào API                                                            |
| `github-deployer` | `run.developer`, ghi vào Artifact Registry `vgtrade`, dùng hai tài khoản chạy ở trên                |

GitHub Actions đăng nhập bằng Workload Identity Federation, chỉ nhận repo `thoannv1976/VGTrade`, nhánh `main`.

## 4. Deploy

- **Ứng dụng:** push lên `main` → CI xanh → `deploy.yml` tự build image theo mã commit, deploy phiên bản `candidate` chưa nhận
  khách, kiểm tra, rồi mới chuyển lưu lượng. Kiểm tra hỏng thì phiên bản cũ vẫn phục vụ.
- **Rules/indexes/TTL** (làm tay, trước khi push mã cần index mới):
  `npx firebase deploy --only firestore,storage --project vgtrade`. Test tích hợp báo lỗi nếu có truy vấn thiếu index.

## 5. Quản trị viên sàn đầu tiên

Người đó tự đăng ký trên web và xác thực email, sau đó chủ project chạy (một lần):

```bash
gcloud auth application-default login
pnpm --filter @vgtrade/api build
cd apps/api && FIREBASE_PROJECT_ID=vgtrade node dist/scripts/grant-super-admin.js <email>
```

Các quản trị viên sau được cấp trong ứng dụng, có ghi nhật ký.

## 6. Quay lui phiên bản (T25)

```bash
gcloud run revisions list --service vgtrade-api --region asia-southeast1 --project vgtrade
gcloud run services update-traffic vgtrade-api --to-revisions=<revision>=100 --region asia-southeast1 --project vgtrade
# trở lại bản mới nhất đã kiểm tra
gcloud run services update-traffic vgtrade-api --to-tags candidate=100 --region asia-southeast1 --project vgtrade
```

Làm tương tự với `vgtrade-web`. Thử ngày 13/12/2026 trên hệ thống thật: quay lui 10 giây, trở lại 7 giây, 80/80 yêu cầu trong lúc chuyển đều thành công.
Quay lui chỉ đổi mã chạy, không đổi dữ liệu.

## 7. Sao lưu và khôi phục (T20)

Luôn khôi phục sang **database mới**, đối chiếu, rồi mới quyết định chuyển sang dùng:

```bash
# về một phút bất kỳ trong 7 ngày gần nhất
gcloud firestore databases clone --source-database="projects/vgtrade/databases/(default)" \
  --snapshot-time=2026-12-13T03:47:00Z --destination-database=<tên-mới> --project vgtrade
# hoặc từ bản sao lưu hằng ngày
gcloud firestore backups list --project vgtrade
gcloud firestore databases restore --source-backup=<tên đầy đủ> --destination-database=<tên-mới> --project vgtrade
# đối chiếu từng tài liệu với dữ liệu gốc tại thời điểm đó
PROJECT=vgtrade SNAPSHOT=2026-12-13T03:47:00Z RESTORED=<tên-mới> \
  ACCESS_TOKEN=$(gcloud auth print-access-token) node scripts/compare-databases.mjs
```

Diễn tập ngày 13/12/2026: sao chép về thời điểm 03:47 UTC mất 24 phút (mục tiêu RTO ≤ 4 giờ, RPO ≤ 1 giờ); 4.469/4.469 tài liệu giống hệt
bản gốc, không thiếu, không thừa, không sai khác. Chưa thử đường "từ bản sao lưu hằng ngày" vì bản đầu tiên chưa được tạo.

Chưa nằm trong bản sao lưu: tài khoản đăng nhập (Firebase Authentication) và file trong Storage.

## 8. Khi có sự cố

1. Xem lỗi: `gcloud logging read 'resource.type="cloud_run_revision" AND severity>=ERROR' --freshness=1h --project vgtrade`.
   Mỗi lỗi API trả về có `requestId` để tìm trong log.
2. Lỗi bắt đầu sau một lần deploy: quay lui (mục 6).
3. Dữ liệu bị sửa hoặc xóa nhầm: khôi phục (mục 7), chọn thời điểm ngay trước khi xảy ra.

## 9. Test tải (T24)

`scripts/load-test.mjs`: 500 người đồng thời, mỗi người xem trang chủ, tìm kiếm, sản phẩm, thông báo, dashboard, nhiệm vụ,
nghỉ 3–8 giây giữa các trang. Đo từ Việt Nam ngày 13/12/2026 trong 4 phút:

| Chỉ tiêu (mục 56) | Mục tiêu   | Trước tối ưu    | Sau tối ưu |
| ----------------- | ---------- | --------------- | ---------- |
| API đọc, p95      | ≤ 500 ms   | khoảng 2.200 ms | 359 ms     |
| Tìm kiếm, p95     | ≤ 1.000 ms | 2.158 ms        | 380 ms     |
| Yêu cầu lỗi       | < 1%       | 0%              | 0%         |

Lần trước tối ưu cho người vào dồn trong 20 giây, lần sau trong 60 giây, nên mức cải thiện không hoàn toàn do mã. Bài đo chỉ gồm thao tác đọc.

## 10. Dữ liệu demo

`scripts/seed-demo.mjs` tạo dữ liệu qua chính API như người dùng thật, chạy lại được khi bị ngắt. Mật khẩu ngẫu nhiên ghi vào
`demo-accounts.vgtrade.txt` trên máy chạy lệnh (không commit).
