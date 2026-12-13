# Hướng dẫn quản trị

## 1. Hai cấp quản trị

| Cấp             | Làm được gì                                                                     | Vào từ                        |
| --------------- | ------------------------------------------------------------------------------- | ----------------------------- |
| Quản trị sàn    | Tạo trường, danh mục, thị trường, tỷ giá; kiểm duyệt; đình chỉ công ty; nhật ký | **Quản trị**                  |
| Quản trị trường | Khoa, học kỳ, môn, lớp, giảng viên, người dùng của trường mình                  | **Đào tạo → Quản trị trường** |

Người quản trị sàn đầu tiên do người vận hành hệ thống cấp (xem [DEPLOYMENT](../DEPLOYMENT.md), mục 5). Người đó
phải tự đăng ký tài khoản và xác thực email trước.

## 2. Mở một trường mới (quản trị sàn)

1. **Quản trị → Danh mục sàn**: nếu danh mục còn trống, bấm **Tạo danh mục & thị trường mặc định**. Chỉ làm một lần.
2. **Quản trị → Trường đại học → Thêm trường**: nhập tên, tên viết tắt, slug.
3. Mở trường vừa tạo, vào tab **Quản trị viên → Cấp quyền quản trị**, nhập email người phụ trách trường.

## 3. Chuẩn bị học kỳ (quản trị trường)

Làm theo thứ tự, vì bước sau dùng dữ liệu của bước trước:

1. **Khoa / Viện**
2. **Học kỳ** (ngày bắt đầu, ngày kết thúc)
3. **Môn học**
4. **Lớp học phần** (chọn môn và học kỳ)
5. Mở lớp, chọn **Phân công giảng viên** và nhập email giảng viên.

Giảng viên mới bấm **Được giảng viên mời? Kích hoạt tài khoản** ở trang đăng nhập để tự đặt mật khẩu. Quản trị viên
không đặt và không biết mật khẩu của người khác.

## 4. Vận hành hằng tuần (quản trị sàn)

- **Tổng quan toàn sàn**: số trường, lớp, công ty, sản phẩm đang bán, GMV mô phỏng, lượt AI trong tháng.
- **Kiểm duyệt → Báo cáo vi phạm**: với mỗi báo cáo, chọn Bỏ qua, Gỡ tin nhắn, Chặn cuộc trò chuyện hoặc Đình chỉ sản phẩm,
  kèm ghi chú quyết định.
- **Công ty**: đình chỉ hoặc khôi phục một công ty. Bắt buộc ghi lý do.
- **Danh mục sàn**: tỷ giá tham khảo, danh mục, thị trường. Mỗi lần đổi tỷ giá đều được lưu lịch sử.
- **Nhật ký**: ai làm gì, lúc nào.

## 5. Khóa người dùng

Trường → tab **Người dùng → Khóa**. Người bị khóa mất quyền ở ngay thao tác kế tiếp. **Mở khóa** để khôi phục.

## 6. Dữ liệu demo

Bộ demo gồm 3 trường, 10 lớp, 300 sinh viên, 60 công ty; email đều có đuôi `@example.test` nên không nhận được thư.
Mật khẩu ngẫu nhiên nằm trong file `demo-accounts.vgtrade.txt` trên máy người vận hành, không nằm trong mã nguồn.
Trước khi đưa lớp thật vào, hãy đổi hoặc khóa các tài khoản demo có quyền quản trị.
