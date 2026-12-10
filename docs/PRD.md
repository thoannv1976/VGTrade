# PRD – VGTrade (Vietnam Global Trade Marketplace)

> Tóm tắt từ bản đặc tả "Mô tả sàn xuất khẩu ECOM100" v1.0. Đây là tài liệu yêu cầu sản phẩm dùng cho phát triển.

## 1. Tầm nhìn

Sàn TMĐT xuyên biên giới giúp doanh nghiệp Việt Nam xuất khẩu, đồng thời là môi trường thực hành
cho sinh viên: **mỗi nhóm sinh viên quản trị một công ty** trong một lớp học phần, tự chọn ngành hàng
và thị trường, vận hành từ nghiên cứu thị trường → gian hàng → bán hàng → thanh toán → logistics → phân tích.

## 2. Hai chế độ vận hành (yêu cầu kiến trúc quan trọng nhất)

|                    | TRAINING               | LIVE              |
| ------------------ | ---------------------- | ----------------- |
| Doanh nghiệp       | Giả lập                | Pháp nhân đã KYB  |
| Khách hàng         | Sinh viên, AI, giả lập | Thật              |
| Thanh toán         | Tiền ảo / sandbox      | Qua PSP được phép |
| Logistics          | Giả lập                | Đối tác thật      |
| Công khai Internet | Không mặc định         | Có                |

Không chuyển gian hàng thực hành thành thật bằng một trường trạng thái; phải qua quy trình xác minh,
tạo dữ liệu mới trong môi trường thương mại. **LIVE tắt trong MVP.**

## 3. Người dùng & phân quyền

- Cây tổ chức: Nền tảng → Trường → Khoa → Học kỳ → Môn → Lớp học phần → Nhóm → Công ty → Gian hàng.
- 17 vai trò hệ thống (xem `RBAC.md`), 7 chức danh trong công ty sinh viên (CEO, CMO, CSO, COO, CFO, CPO, CTO).
- Một tài khoản nhiều membership ở nhiều phạm vi.
- Vòng đời: `INVITED → PENDING_VERIFICATION → ACTIVE → SUSPENDED → ARCHIVED`.
- Import sinh viên Excel/CSV: xem trước, lỗi từng dòng, phát hiện trùng.
- Cô lập tuyệt đối dữ liệu giữa công ty, giữa lớp, giữa trường.

## 4. Phân hệ

1. **Public Marketplace** – trang chủ, danh mục, tìm kiếm/lọc, chi tiết sản phẩm, nhà cung cấp, gian hàng, RFQ.
2. **Buyer Center** – giỏ hàng, đơn hàng, RFQ, báo giá nhận được, tin nhắn, đánh giá.
3. **Seller Center** – 30 module (SC01–SC30), MVP tập trung: dashboard, hồ sơ công ty, nhân sự, store builder,
   sản phẩm/SKU, kho, giá, thị trường, đơn hàng, RFQ, báo giá, chat, thanh toán giả lập, logistics giả lập.
4. **Education Center** – EDU01–EDU20: lớp, import SV, nhóm, công ty, vai trò, vốn ảo, nhiệm vụ 15 tuần,
   rubric, chấm điểm, tình huống mô phỏng, khách hàng AI, bảng xếp hạng.
5. **Platform Admin** – AD01–AD30: người dùng, vai trò, trường, danh mục, kiểm duyệt, thị trường, tỷ giá, nhật ký.

## 5. Nghiệp vụ chính

- **Sản phẩm:** đa ngôn ngữ, SKU/biến thể, giá lẻ, giá sỉ theo bậc, MOQ, giá mẫu, HS code, Incoterms,
  chứng nhận, thị trường được bán. Duyệt: `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED → PUBLISHED`
  (+ REJECTED, SUSPENDED, OUT_OF_STOCK, ARCHIVED).
- **Kho:** nhiều kho, giao dịch kho, giữ hàng, lô/hạn dùng, FEFO; không bán vượt tồn.
- **B2C:** giỏ nhiều nhà bán → tách đơn theo nhà bán; trạng thái đơn / thanh toán / vận chuyển độc lập.
- **B2B:** RFQ → gợi ý nhà cung cấp → báo giá (phiên bản, Incoterms 2020) → mẫu thử → PI → PO/hợp đồng.
- **Thanh toán:** lớp `PaymentProvider`; webhook xác minh chữ ký, chống trùng, đối soát.
- **Logistics:** lớp `LogisticsProvider`; mô phỏng khi chưa có API.
- **AI:** Business Coach, Buyer Simulation, viết/dịch nội dung; gắn nhãn mô phỏng; không truy cập công ty khác.

## 6. Phạm vi MVP

Đa trường/đa lớp, tài khoản sinh viên, mỗi nhóm một công ty, gian hàng, sản phẩm & kho, marketplace B2C,
RFQ & báo giá, thanh toán giả lập, logistics giả lập, dashboard, nhiệm vụ & rubric, AI khách hàng giả lập.
Ngôn ngữ MVP: Anh + Việt.

**Ngoài MVP:** thanh toán & logistics thật, LIVE + KYB, Moodle LTI 1.3, 20 AI agent, 10 ngôn ngữ,
affiliate, livestream, mobile native.

## 7. Tiêu chí nghiệm thu

Bộ test T01–T25 trong đặc tả (ánh xạ vào `TASKS.md`). Module chỉ được nghiệm thu khi kết nối backend,
lưu dữ liệu thật trong môi trường tương ứng và qua test.

## 8. Phi chức năng (mục tiêu MVP)

500 người dùng đồng thời; API đọc p95 ≤ 500 ms; LCP ≤ 2,5 s; responsive; WCAG 2.2 AA hướng tới;
backup tự động; RPO ≤ 1 h, RTO ≤ 4 h.
