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

## GĐ 1 – Quản lý người dùng & đa tổ chức ✅

- [x] Web: đăng ký, đăng nhập email/mật khẩu, đăng xuất, quên mật khẩu, kích hoạt tài khoản được mời, xác thực email
- [~] Đăng nhập Google: đã có nút + luồng Firebase; chưa test tự động (cần bật provider Google trên project thật)
- [x] Hồ sơ `users`, vòng đời `INVITED → PENDING_VERIFICATION → ACTIVE → SUSPENDED → ARCHIVED`; khóa = vô hiệu hóa Firebase user + thu hồi refresh token (SEC16)
- [x] Trường, khoa, học kỳ, môn, lớp học phần – API + màn hình quản trị trường
- [x] Membership theo phạm vi: cấp (mời bằng email) / thu hồi, chống leo thang đặc quyền, `GET /me/memberships`
- [x] Vai trò sàn qua custom claims (`PUT /admin/users/:uid/platform-roles`, chỉ SUPER_ADMIN cấp SUPER_ADMIN)
- [~] Tạo SUPER_ADMIN đầu tiên: có trong `seed:dev` (emulator); project cloud dùng `grant-super-admin` (DEPLOYMENT mục 5), chờ người quản trị đăng ký
- [x] Import sinh viên .csv/.xlsx: tiêu đề Anh/Việt, xem trước, lỗi từng dòng, trùng trong file, trùng mã SV/email với dữ liệu có sẵn, kiểm tra mã lớp, commit lại có kiểm tra lại, không ghi đè tài khoản có sẵn
- [~] Lời mời: hệ thống KHÔNG tự gửi email; sinh viên vào `/activate` nhập email → Firebase gửi link đặt mật khẩu (Firebase gửi email này khi chạy trên cloud)
- [x] Audit log theo trường (`GET /admin/audit-logs`), lịch sử đăng nhập (`/me/login-events`) (SEC13)
- [x] Rate limiting toàn cục + giới hạn riêng cho import (SEC09)
- [x] shadcn/ui, giao diện song ngữ EN/VI (next-intl) cho toàn bộ màn hình GĐ 0–1
- [x] `pnpm seed:dev`: dữ liệu demo trên emulator (1 trường, 1 lớp, 30 SV, tài khoản admin/trường/giảng viên/3 SV, mật khẩu ngẫu nhiên)
- [x] Test tích hợp API trên emulator: 22 test (T01, T03, T04, T05, T18, T21, T22 + leo thang đặc quyền, vai trò sàn, audit)

**Hạn chế đã biết:** thông báo lỗi chi tiết từ API (vd. lỗi từng dòng import) hiện bằng tiếng Anh; nội dung song ngữ
của sản phẩm làm ở GĐ 3–4; MFA cho vai trò nhạy cảm để V2.

## GĐ 2 – Nhóm, Công ty, Gian hàng ✅

- [x] Cấu hình lớp: giảng viên chia nhóm hoặc sinh viên tự lập nhóm (mã tham gia), quy mô nhóm min–max
- [x] Tạo nhóm từ cột Nhóm/Công ty/Vai trò khi import (T02), chia ngẫu nhiên sinh viên chưa có nhóm, tạo nhóm thủ công
- [x] Mỗi nhóm ↔ 1 công ty + 1 kế hoạch kinh doanh + 1 gian hàng; một sinh viên chỉ thuộc 1 nhóm/lớp (khóa giao dịch)
- [x] Quy trình thành lập 8 bước, hiển thị dạng checklist; nộp kế hoạch (CEO) → giảng viên duyệt/trả lại kèm nhận xét → công ty ACTIVE → xuất bản gian hàng
- [x] Phân công CEO…CTO, kiêm nhiệm, luân chuyển (CEO hoặc giảng viên); luôn giữ ít nhất 1 CEO
- [x] Giảng viên cấp thêm / thu hồi quyền chi tiết cho từng thành viên
- [x] Hồ sơ công ty (mục 11.1); chứng nhận chỉ là "tự khai", công ty gắn nhãn SIMULATED
- [x] Kế hoạch kinh doanh: Business Model Canvas 9 ô + kế hoạch xuất khẩu
- [x] Trình thiết kế gian hàng theo mẫu: 3 template, màu, logo/banner (kiểm tra ảnh bằng magic bytes), câu giới thiệu & nội dung song ngữ, bật/tắt và sắp xếp 9 khối
- [x] Trang gian hàng `/store/{slug}` (chỉ người đã đăng nhập; bản nháp chỉ thành viên xem trước), địa chỉ duy nhất
- [x] Gỡ sinh viên khỏi lớp ⇒ mất quyền công ty ngay; lớp LOCKED ⇒ dữ liệu công ty chỉ đọc
- [x] Web: tab "Nhóm & công ty" cho giảng viên, khung "Nhóm của tôi" cho sinh viên, Seller Center (5 tab), trang gian hàng
- [x] Test tích hợp: 19 test (T02, T03, T04, T22 cấp công ty, ma trận chức danh qua API, tự lập nhóm, tải ảnh, khóa lớp)
- [x] ⏸ Điểm dừng duyệt #1 – thầy đã duyệt (10/12/2026)

**Hạn chế đã biết:** "Sản phẩm nổi bật" trên gian hàng là chỗ giữ chỗ cho GĐ 3 (nút "Yêu cầu báo giá" đã hoạt động từ GĐ 6);
chưa có kéo-thả tự do (dùng sắp xếp lên/xuống theo mẫu); video chỉ hiển thị dạng liên kết.

## GĐ 3 – Sản phẩm & Kho ✅

- [x] Danh mục đa cấp không giới hạn (quản trị sàn), cờ "bắt buộc số lô" và "hàng có điều kiện" kế thừa từ danh mục cha; tạo sẵn 10 ngành + 32 danh mục con theo đặc tả
- [x] Thị trường (16 mặc định) với tiền tệ, ngôn ngữ, bật/tắt
- [x] Sản phẩm đa ngôn ngữ (EN bắt buộc, VI), SKU duy nhất trong công ty, biến thể (≤ 50), giá lẻ, giá sỉ theo bậc (kiểm tra không tăng giá theo số lượng), MOQ, giá mẫu, HS code, khối lượng, thời gian chuẩn bị, thị trường, Incoterms, chứng nhận, video
- [x] Giá vốn lưu riêng `productCosts` – chỉ CEO/CFO/CSO/CPO (và giảng viên) xem; tiền tệ luôn là số nguyên minor units
- [x] Phân quyền theo chức danh: tạo/sửa nội dung (CEO, COO, CPO), giá (CEO, CSO, CFO, CPO), gửi duyệt/xuất bản (CEO, COO, CPO), kho (CEO, COO)
- [x] Quy trình `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED → PUBLISHED` (+ REJECTED, SUSPENDED, OUT_OF_STOCK, ARCHIVED); giảng viên duyệt/trả lại/đình chỉ kèm nhận xét; công ty chưa ACTIVE không được bán; "sửa nội dung" đưa sản phẩm về nháp
- [x] Ảnh sản phẩm (≤ 8, kiểm tra magic bytes), sao chép sản phẩm
- [x] Import CSV có chạy thử, lỗi từng dòng; export CSV chống chèn công thức (formula injection)
- [x] Kho: nhiều kho, nhập/xuất/điều chỉnh/hàng lỗi/hàng trả, lô + ngày SX + hạn dùng, xuất FEFO, giữ hàng/bỏ giữ, cảnh báo tồn thấp & sắp hết hạn, nhật ký giao dịch kho
- [x] Không bán vượt tồn: mọi thao tác kho chạy trong transaction + Idempotency-Key; tự chuyển OUT_OF_STOCK ↔ PUBLISHED
- [x] Web: tab Sản phẩm (danh sách, import/export), trình soạn sản phẩm, tab Kho, tab Duyệt sản phẩm của giảng viên, trang Danh mục sàn, thẻ sản phẩm trên gian hàng
- [x] Test tích hợp: 20 test (T06, T07, T09 ở mức kho, FEFO, idempotency, ma trận quyền, CSV)

**Hạn chế đã biết:** tìm kiếm toàn văn chưa có (GĐ 4); biến thể dùng chung kho theo SKU riêng nhưng giá vốn biến thể
chỉ nhập qua API; chưa có upload ảnh hàng loạt.

## GĐ 10 – Triển khai, kiểm thử, hướng dẫn ✅

- [x] Hạ tầng `asia-southeast1`: Firestore, Auth, Storage, Cloud Run, Artifact Registry, Secret Manager, tài khoản dịch vụ quyền tối thiểu, cảnh báo ngân sách và lỗi
- [x] CI build container; deploy tự động không dùng khóa (Workload Identity Federation), kiểm tra phiên bản mới trước khi chuyển lưu lượng
- [x] Tác vụ mỗi giờ: hủy đơn chưa trả, đóng RFQ hết hạn, nhắc lịch chăm sóc
- [x] Dữ liệu demo trên cloud: 3 trường, 10 lớp, 10 giảng viên, 300 sinh viên, 60 công ty (20 công ty mẫu mục 60), 40 sản phẩm, đơn hàng, RFQ, báo giá – tất cả là mô phỏng
- [x] T24: 500 người đồng thời, p95 đọc 359 ms, tìm kiếm 380 ms, không lỗi (DEPLOYMENT mục 9)
- [x] T25: quay lui trên hệ thống thật trong 10 giây, không mất yêu cầu nào (DEPLOYMENT mục 6)
- [x] T20: khôi phục theo thời điểm sang database riêng trong 24 phút, 4.469 tài liệu giống hệt bản gốc (DEPLOYMENT mục 7)
- [x] Test tích hợp báo lỗi khi truy vấn thiếu composite index (emulator không kiểm tra điều này)
- [x] Hướng dẫn sử dụng cho quản trị, giảng viên, sinh viên, người mua (`docs/guides/`)

**Hạn chế đã biết:** đăng nhập Google chờ bật provider trong Firebase console; AI đang ở chế độ mô phỏng (chưa có khóa Gemini);
sao lưu chưa gồm tài khoản đăng nhập và file Storage; test tải chỉ gồm thao tác đọc; chưa đo LCP và chưa kiểm tra WCAG đầy đủ.

## GĐ 9 – Dashboard, marketing, CRM, quản trị sàn ✅

- [x] Seller Dashboard (mục 17): doanh thu và đơn 30 ngày so với 30 ngày trước, 6 tháng (giờ VN), theo thị trường, sản phẩm bán chạy, RFQ; giá vốn và lợi nhuận gộp chỉ trả về cho người có `finance.read`; kho, marketing, CRM theo quyền tương ứng
- [x] Một công thức kinh tế đơn hàng (`commerce/economics.ts`) dùng chung cho dashboard, CRM và bảng xếp hạng: sau voucher và hoàn tiền, giá vốn theo biến thể, dòng chưa có giá vốn tạm tính 60% và được đếm riêng; chi quảng cáo ảo trừ vào lợi nhuận trên bảng xếp hạng
- [x] Voucher (mục 28): giảm % hoặc số tiền, đơn tối thiểu, giảm tối đa, giới hạn tổng lượt và lượt mỗi người, theo sản phẩm, thời hạn; server tính giảm giá và nêu lý do từ chối mã; lượt dùng trừ trong transaction, trả lại khi hủy checkout hoặc thanh toán thất bại
- [x] Quảng cáo CPC (mục 28.1) bằng ngân sách ảo giảng viên cấp: giá thầu, ngân sách, từ khóa, thị trường, thời gian; luôn gắn nhãn "Quảng cáo", tách khỏi kết quả tìm kiếm; không hiện cho chính công ty; tối đa một lượt nhấp tính tiền mỗi người xem/chiến dịch/ngày; quy gán lượt nhấp cuối 7 ngày; CTR, CPC, ROAS
- [x] CRM (mục 29): phễu Lead → Qualified → Quotation → Negotiation → Won/Lost tự cập nhật theo RFQ và báo giá thật (không tự đánh dấu Won); khách nhập tay, phân công, lịch chăm sóc, nhật ký trao đổi, chấm điểm, tỷ lệ chuyển đổi, dự báo doanh thu kèm giả định; danh sách khách đã mua không lộ thông tin liên hệ
- [x] Quản trị sàn (mục 40–41): tổng quan (GMV mô phỏng tách GMV thật), hàng đợi báo cáo tin nhắn/sản phẩm cho kiểm duyệt viên và giảng viên của lớp, gỡ tin nhắn (giữ bản gốc làm bằng chứng), chặn hội thoại, đình chỉ sản phẩm, đình chỉ/khôi phục công ty (ẩn và trả lại đúng sản phẩm), nhật ký
- [x] Test: 18 test tích hợp (gồm hai người tranh lượt voucher cuối) + 7 unit test; test Security Rules cho dữ liệu mới

**Hạn chế đã biết:** nhắc lịch chăm sóc chỉ hiển thị "quá hạn", đã gửi tự động từ GĐ 10;
doanh thu quy gán quảng cáo không trừ hoàn tiền về sau; Flash Sale, bundle, email marketing, affiliate, KYB,
đối soát và CMS (các mục còn lại của 28 và 40) chưa làm.

## GĐ 8 – AI: trợ lý kinh doanh, khách hàng AI, nội dung & dịch ✅

- [x] Lớp `AiProvider`: Gemini (`generateContent`, khóa trong header, dữ liệu gửi dưới dạng khối ngữ cảnh tách biệt) và bộ giả lập offline xác định (mặc định – dev/test không cần khóa, không tốn phí); `AI_PROVIDER=gemini` bắt buộc có `GEMINI_API_KEY`
- [x] Hạn mức AI theo công ty mỗi tháng (lớp có thể đặt riêng `aiQuotaPerCompany`), vượt hạn mức trả 429 `AI_QUOTA_EXCEEDED`; nhật ký `aiRequests`, thống kê `aiUsage`
- [x] AI Business Coach (AI20): ngữ cảnh chỉ gồm dữ liệu của chính công ty, gắn nhãn nguồn (doanh nghiệp cung cấp / mô phỏng trên sàn / mô phỏng / thị trường đã kiểm chứng = không có); quy tắc chống prompt injection; lưu phiên hội thoại cho cả nhóm (T19)
- [x] AI viết mô tả sản phẩm EN/VI (AI06) – chỉ trả bản nháp để sửa, không tự đăng; cảnh báo chứng nhận không có trong hồ sơ sản phẩm; AI dịch Anh ↔ Việt (AI07)
- [x] Khách hàng AI (EDU15, mục 39): 4 hồ sơ mẫu + giảng viên tự tạo (phong cách, độ khó, ngân sách); gửi RFQ mời đích danh công ty trong lớp (không lên bảng RFQ công khai), mở chat, trả lời tin nhắn, đề nghị lại / chấp nhận / từ chối báo giá theo quy tắc giá xác định; không bao giờ tự thanh toán hay ký kết – đơn của khách AI chờ giảng viên mô phỏng thanh toán (T15)
- [x] Web: tab Trợ lý AI trong không gian công ty (coach + dịch + lượt dùng), nút "AI: viết mô tả" trong trình sửa sản phẩm, tab Khách hàng AI trong lớp, nhãn & nút thanh toán mô phỏng trên đơn của khách AI
- [x] Test: 11 test tích hợp (T15, T19, hạn mức) + 5 unit test (quy tắc đàm phán, phát hiện chứng nhận, gọi Gemini với fetch giả); test Security Rules cho dữ liệu AI

**Hạn chế đã biết:** chưa bật Gemini thật (cần khóa API – đưa vào Secret Manager ở GĐ 10); 16 agent còn lại của mục 37
(nghiên cứu thị trường, SEO, logistics…) dùng chung Coach; AI tạo ảnh (AI08) và AI hỗ trợ chấm điểm (EDU18) chưa làm.

## GĐ 7 – Education Center: nhiệm vụ, rubric, chấm điểm, mô phỏng, xếp hạng ✅

- [x] Kế hoạch 15 tuần mẫu (đặc tả mục 32) → tạo nhiệm vụ nháp theo tuần, hạn nộp Chủ nhật 23:59 giờ VN; giảng viên sửa / giao / thu hồi / tạo nhiệm vụ riêng (EDU11)
- [x] Nộp bài nhóm (mỗi công ty một bài) hoặc cá nhân: nội dung, liên kết, tối đa 5 file minh chứng (PDF, ảnh, DOCX/XLSX/PPTX ≤ 5 MB, kiểm tra magic bytes, lưu `private/` trên Storage, tải qua API có kiểm tra quyền); nộp lại tạo phiên bản mới, lưu lịch sử; đánh dấu nộp muộn
- [x] Minh chứng tự động khi nộp: gian hàng, kế hoạch, sản phẩm, báo giá, đơn đã thanh toán của công ty + thao tác của sinh viên (đặc tả mục 35)
- [x] Rubric theo CLO/PLO: mặc định 10 tiêu chí và trọng số của đặc tả; giảng viên sửa, mỗi lần lưu là một phiên bản (EDU17)
- [x] Chấm điểm (T17): điểm 0–10 theo tiêu chí áp dụng cho nhiệm vụ, tổng 0–100 tính ở server; điểm cá nhân = điểm nhóm × mức đóng góp; lưu kèm bản chụp rubric, phiên bản bài nộp và minh chứng; đổi rubric sau đó không làm thay đổi điểm đã chấm; lịch sử chấm (EDU19)
- [x] Công bố điểm theo nhiệm vụ; sinh viên chỉ thấy điểm đã công bố và phần đóng góp của mình; bài đã chấm + công bố bị khóa; bảng điểm và xuất CSV cho LMS (UTF-8 BOM, chống công thức Excel) (EDU20)
- [x] Mô phỏng lớp: vốn ảo, ngân sách quảng cáo (nằm trong vốn), số tuần, số vòng, thị trường, mức cạnh tranh; cấp vốn cho mọi công ty trong lớp (EDU08–10)
- [x] Tình huống kinh doanh (T16): thư viện 9 tình huống của đặc tả; áp dụng cho cả lớp hoặc một số công ty của đúng lớp đó; thông báo cho công ty; "chi phí vận chuyển tăng" tự động tăng phí vận chuyển khi thanh toán của nhà bán thuộc lớp; giá nguyên liệu tăng ảnh hưởng lợi nhuận trên bảng xếp hạng (EDU14)
- [x] Bảng xếp hạng đa tiêu chí (doanh thu, lợi nhuận, hiệu quả vốn, marketing, chất lượng phục vụ, tuân thủ, chiến lược, làm việc nhóm) với trọng số cấu hình được; giảng viên chọn công bố và chọn tiêu chí sinh viên được xem; chốt vòng lưu kết quả (EDU16, mục 34)
- [x] Theo dõi hoạt động sinh viên (EDU13) – kèm ghi chú: số thao tác không phải căn cứ duy nhất để đánh giá
- [x] Web: tab Nhiệm vụ, Bảng điểm, Rubric, Mô phỏng, Tình huống, Xếp hạng, Hoạt động cho giảng viên; Nhiệm vụ, Điểm của tôi, Tình huống, Xếp hạng, Rubric cho sinh viên; trang nộp bài / chấm bài
- [x] Test tích hợp: 18 test (T16, T17, phân quyền chéo lớp, minh chứng, công bố, CSV, xếp hạng); test Security Rules cho các collection giáo dục

**Hạn chế đã biết:** AI hỗ trợ đánh giá (EDU18) và khách hàng AI (EDU15) ở GĐ 8; LTI 1.3 / đồng bộ Moodle chưa làm (hiện xuất CSV);
chưa có đánh giá chéo giữa thành viên (mức đóng góp do giảng viên nhập); ngân sách quảng cáo mới là hạn mức, chi tiêu quảng cáo ở GĐ 9.

## GĐ 6 – Giao dịch B2B: RFQ, báo giá, Incoterms, chat ✅

- [x] RFQ: loại thông thường / hàng mẫu / OEM / ODM / nhãn riêng; thông số, chất lượng, giá mục tiêu, nước & cảng đến, phương thức vận chuyển, Incoterm mong muốn, chứng nhận, hạn giao; số `RFQ-YYYY-NNNNNN`; hết hạn sau N ngày
- [x] Gợi ý nhà cung cấp (T12): công ty ACTIVE có gian hàng PUBLISHED và sản phẩm cùng danh mục / danh mục cha, cộng điểm nếu bán sang nước đến và có chứng nhận; loại trừ công ty của chính người mua; thông báo cho nhà cung cấp phù hợp
- [x] RFQ mời đích danh một nhà cung cấp (từ trang sản phẩm); bảng RFQ công khai (ẩn danh người mua); nhà cung cấp tự chọn báo giá từ bảng
- [x] Báo giá: nhiều dòng hàng, cước / bảo hiểm / chi phí phát triển, Incoterms® 2020 + địa điểm, điều khoản thanh toán, thời gian sản xuất, hiệu lực, hàng mẫu; chỉ CEO/CSO soạn (`quotations.manage`); bản nháp không lộ cho người mua
- [x] Phiên bản bất biến (T13): mỗi lần gửi tạo `quotationVersions/{id}-vN`; người mua đề nghị lại → nhà cung cấp gửi phiên bản mới; chỉ chấp nhận phiên bản mới nhất, chưa hết hiệu lực
- [x] Hướng dẫn Incoterms 2020 (11 điều kiện) + cảnh báo không ràng buộc (ví dụ CIF/CIP thiếu bảo hiểm, nhóm F có cước)
- [x] So sánh báo giá quy đổi về một tiền tệ; chấp nhận → RFQ AWARDED, báo giá khác NOT_SELECTED, tạo hóa đơn chiếu lệ `PI-…` + đơn B2B (thanh toán T/T giả lập qua cổng GĐ 5)
- [x] Đặt hàng mẫu theo giá mẫu trong báo giá (+ cước chuyển phát nhanh)
- [x] Xuất PDF báo giá và hóa đơn chiếu lệ (pdfkit + font DejaVu hỗ trợ tiếng Việt, watermark TRAINING)
- [x] Chat người mua ↔ nhà cung cấp: CEO/CMO/CSO trả lời, thành viên khác chỉ đọc; tự ẩn email / số điện thoại; giới hạn tốc độ; báo cáo tin nhắn (tạo `reports` cho kiểm duyệt); chặn / bỏ chặn
- [x] Thông báo trong ứng dụng (chuông trên header): RFQ phù hợp, báo giá mới, đề nghị lại, chấp nhận, tin nhắn
- [x] Web: form RFQ, RFQ của tôi + so sánh + đàm phán + chấp nhận, tab B2B trong Seller Center (yêu cầu phù hợp, bảng RFQ, tin nhắn), trình soạn báo giá kèm hướng dẫn Incoterm, chat, thông tin B2B + tải PI trên trang đơn hàng
- [x] Test tích hợp: 16 test (T12, T13, phân quyền, so sánh, PDF, chấp nhận, hàng mẫu, chat); test Security Rules cho các collection B2B

**Hạn chế đã biết:** chat dùng polling 10 giây (dữ liệu chat chỉ đi qua API, chưa realtime); chưa đính kèm file trong chat
(dự kiến dùng Storage ở GĐ 7 cùng chứng từ); RFQ hết hạn được đóng mỗi giờ từ GĐ 10;
hợp đồng / L/C chưa mô phỏng (GĐ 7).

## GĐ 5 – Bán lẻ B2C, thanh toán & vận chuyển giả lập ✅

- [x] Giỏ hàng nhiều nhà bán: giá tính lại ở server theo bậc số lượng và biến thể; cảnh báo không còn bán / không đủ hàng / không bán sang nước nhận; chặn mua của chính công ty mình
- [x] Checkout: địa chỉ quốc tế, vận chuyển Tiêu chuẩn/Nhanh (bảng giá theo vùng, theo kg), chọn tiền tệ thanh toán, tách mỗi nhà bán một đơn, lưu tỷ giá + thời điểm vào đơn; quyết toán cho nhà bán bằng USD, phí sàn 5% (mô phỏng); Idempotency-Key
- [x] Giữ hàng khi checkout, hoàn tác nếu một dòng thiếu hàng (T09); hàng đặt trước được giữ âm
- [x] Lớp `PaymentProvider` + cổng giả lập: webhook ký HMAC-SHA256, kiểm tra số tiền & tiền tệ, chống xử lý trùng theo event id (T10, T11); chặn PayPal/thẻ thật ở TRAINING (T23); PayPal sandbox chưa cấu hình
- [x] Trạng thái đơn / thanh toán / vận chuyển độc lập; thanh toán thất bại ⇒ hủy đơn, trả hàng về kho; người mua hủy checkout chưa trả tiền
- [x] Người bán: xử lý (CEO/CSO/COO) → giao hãng (CEO/COO, xuất kho FEFO từ hàng đã giữ, mã vận đơn) → tracking mô phỏng (nhà bán hoặc giảng viên) → hoàn tất
- [x] Hủy đơn đã thanh toán (người mua trước khi xử lý, nhà bán trước khi giao) kèm hoàn tiền tự động; yêu cầu trả hàng; hoàn tiền một phần/toàn bộ có kiểm tra quyền (CEO/CFO) và số tiền, Idempotency-Key (T14); sổ cái SALE / PLATFORM_FEE / REFUND
- [x] Đánh giá sau khi giao (một lần/sản phẩm/đơn, ẩn danh một phần), điểm trung bình trên sản phẩm
- [x] Web: giỏ hàng (biểu tượng trên header), checkout, cổng thanh toán giả lập, Đơn của tôi, chi tiết đơn (người mua & người bán), tab Đơn hàng trong Seller Center, nút Thêm vào giỏ / Mua ngay
- [x] Test tích hợp: 16 test (T08, T09, T10, T11, T14, T23, vòng đời đơn, đánh giá, hủy, thanh toán thất bại)

**Hạn chế đã biết:** đơn chưa thanh toán tự hủy sau 24 giờ (từ GĐ 10);
thuế/phí nhập khẩu chưa mô phỏng; chưa có ví tiền ảo cho người mua (cổng giả lập thay thế); PayPal sandbox cần tài khoản developer.

## GĐ 4 – Sàn giao dịch ✅

- [x] Trang chủ sàn: ô tìm kiếm có gợi ý, danh mục, sản phẩm nổi bật, sản phẩm theo thị trường (US, JP, EU, SG), nhà cung cấp
- [x] Tìm kiếm: theo tên EN/VI (không dấu), SKU, nhà cung cấp; lọc danh mục (gồm danh mục con), thị trường, khoảng giá (mọi tiền tệ), MOQ tối đa, có chứng nhận, còn hàng/đặt trước; sắp xếp phù hợp/giá/mới nhất; facet; phân trang
- [x] Gợi ý từ khóa (autocomplete), "Có phải bạn muốn tìm…" (sửa lỗi chính tả), lịch sử tìm kiếm riêng của người dùng (xóa được)
- [x] Chi tiết sản phẩm: ảnh, bảng giá sỉ (quy đổi + giá gốc), MOQ, giá mẫu, biến thể, thông số, thị trường, Incoterms, chứng nhận (ghi rõ tự khai), nhà cung cấp, sản phẩm tương tự; nút mua/RFQ chờ GĐ 5–6
- [x] Trang nhà cung cấp, trang tất cả danh mục
- [x] Đa tiền tệ: người mua chọn tiền tệ hiển thị; giá quy đổi bằng số nguyên (BigInt) qua bảng tỷ giá USD; quản trị/giảng viên cập nhật tỷ giá (công cụ mô phỏng biến động), lưu lịch sử tỷ giá
- [x] Chỉ sản phẩm đã duyệt & đang bán xuất hiện (cờ `listed`); sàn thực hành yêu cầu đăng nhập; không lộ giá vốn/dữ liệu nội bộ
- [x] Test tích hợp: 14 test (T07 cấp sàn, tìm kiếm, bộ lọc, quy đổi tiền tệ, gợi ý, lịch sử, nhà cung cấp, tỷ giá)

**Hạn chế đã biết:** tìm kiếm MVP quét tối đa 500 ứng viên/truy vấn rồi xếp hạng trong bộ nhớ – đủ cho quy mô lớp học;
cần search engine riêng (Typesense/Algolia) khi vượt ~10.000 sản phẩm. Chưa có tìm bằng hình ảnh/ngữ nghĩa (V2).
Sàn chưa SEO công khai vì chế độ TRAINING không công khai trên Internet.

## Ánh xạ kiểm thử nghiệm thu (T01–T25)

| Mã  | Nội dung                                              | GĐ  | Trạng thái                    |
| --- | ----------------------------------------------------- | --- | ----------------------------- |
| T01 | Import 300 sinh viên                                  | 1   | [x] API + emulator            |
| T02 | Chia nhóm, mỗi nhóm một công ty                       | 2   | [x]                           |
| T03 | Sinh viên đăng nhập thấy đúng công ty/vai trò         | 1–2 | [x]                           |
| T04 | Truy cập công ty khác bị từ chối                      | 2   | [x]                           |
| T05 | Trường A truy cập trường B bị từ chối                 | 1   | [x]                           |
| T06 | Công ty tạo sản phẩm, lưu đúng dữ liệu                | 3   | [x]                           |
| T07 | Sản phẩm chưa duyệt không hiện trên marketplace       | 3–4 | [x]                           |
| T08 | Khách thêm vào giỏ                                    | 5   | [x]                           |
| T09 | Hai người đặt sản phẩm cuối cùng                      | 3–5 | [x]                           |
| T10 | Thanh toán sandbox ghi nhận đúng                      | 5   | [x] cổng giả lập + webhook ký |
| T11 | Webhook gửi trùng                                     | 5   | [x]                           |
| T12 | RFQ được gợi ý đúng nhà cung cấp                      | 6   | [x]                           |
| T13 | Báo giá lưu phiên bản và thông báo                    | 6   | [x]                           |
| T14 | Hoàn tiền kiểm tra quyền & số tiền                    | 5   | [x]                           |
| T15 | AI tạo khách hàng mô phỏng – không ảnh hưởng sàn thật | 8   | [x]                           |
| T16 | Giảng viên tạo tình huống – áp dụng đúng lớp          | 7   | [x]                           |
| T17 | Chấm điểm – lưu đúng rubric và minh chứng             | 7   | [x]                           |
| T18 | Thu hồi quyền                                         | 1   | [x]                           |
| T19 | AI truy cập dữ liệu công ty khác bị từ chối           | 8   | [x]                           |
| T20 | Backup và restore                                     | 10  | [x]                           |
| T21 | Import file lỗi không làm hỏng dữ liệu                | 1   | [x]                           |
| T22 | Đổi companyId/scope trên request bị từ chối           | 1–2 | [x]                           |
| T23 | Training gọi API thanh toán thật bị chặn              | 0–5 | [x]                           |
| T24 | Kiểm thử tải 500 người đồng thời                      | 10  | [x] thao tác đọc              |
| T25 | Deploy có khả năng rollback                           | 10  | [x]                           |
