# Hướng dẫn giảng viên

## 1. Bắt đầu

1. Ở trang đăng nhập, bấm **Được giảng viên mời? Kích hoạt tài khoản**, nhập email trường đã đăng ký cho thầy/cô.
2. Mở thư, đặt mật khẩu (từ 8 ký tự, có chữ thường và chữ số) rồi đăng nhập.
3. Vào **Đào tạo → Lớp của tôi** và mở lớp.

## 2. Đưa sinh viên vào lớp

1. Tab **Import sinh viên → Tải file mẫu CSV**. Cột bắt buộc: Student ID, Full name, Email. Cột Group, Company, Role nên
   điền luôn để hệ thống tự lập nhóm.
2. Chọn file, bấm **Xem trước**. Dòng lỗi được chỉ rõ lý do; dùng **Chỉ hiện dòng lỗi** để xem nhanh.
3. Bấm **Import … sinh viên**. Chỉ dòng hợp lệ được đưa vào.
4. Nhắc sinh viên tự kích hoạt tài khoản bằng đúng email trong danh sách.

Thêm lẻ một người: tab **Thêm thành viên**.

## 3. Lập nhóm và công ty

Tab **Nhóm & công ty**, chọn một trong ba cách:

- **Tạo nhóm theo cột Nhóm khi import**
- **Chia ngẫu nhiên sinh viên chưa có nhóm**
- **Sinh viên tự lập nhóm (mã tham gia)**

Mỗi nhóm có một công ty và một CEO.

## 4. Thiết lập mô phỏng

Tab **Mô phỏng**: vốn ban đầu, ngân sách quảng cáo ảo, thị trường, số vòng, trọng số xếp hạng. Bật **Sinh viên được xem bảng
xếp hạng** khi thầy/cô muốn công khai.

## 5. Duyệt

| Việc                | Ở đâu                                    | Lưu ý                                             |
| ------------------- | ---------------------------------------- | ------------------------------------------------- |
| Kế hoạch kinh doanh | Tab **Nhóm & công ty** → Duyệt / Trả lại | Công ty chỉ hoạt động sau khi kế hoạch được duyệt |
| Sản phẩm            | Tab **Duyệt sản phẩm**                   | Sản phẩm chưa duyệt không hiện trên sàn           |
| Báo cáo vi phạm     | Tab **Báo cáo vi phạm**                  | Chỉ báo cáo liên quan đến lớp mình                |

Khi trả lại, hãy ghi nhận xét để nhóm biết cần sửa gì.

## 6. Nhiệm vụ 15 tuần

1. Tab **Nhiệm vụ**: chọn ngày ở ô **Tuần 1 bắt đầu ngày**, bấm **Tạo kế hoạch 15 tuần**. Các nhiệm vụ ở trạng thái Nháp.
2. Sửa nội dung, hạn nộp, tiêu chí nếu cần, rồi bấm **Giao**. Sinh viên chỉ thấy nhiệm vụ đã giao.
3. Bài nhóm: mỗi công ty nộp một bài. Bài cá nhân: mỗi sinh viên nộp một bài.

## 7. Chấm điểm

1. Tab **Rubric**: chỉnh tiêu chí và trọng số, tổng phải bằng 100%.
2. Mở nhiệm vụ, bấm **Chấm**. Trang chấm hiện bài nộp, file, các phiên bản và **minh chứng trên sàn tại thời điểm nộp**
   (sản phẩm, báo giá, đơn đã thanh toán).
3. Nhập điểm 0–10 theo tiêu chí, nhận xét, và **Mức đóng góp %** của từng thành viên.
4. **Lưu điểm** chưa cho sinh viên thấy. Chỉ khi bấm **Công bố điểm**, sinh viên mới xem được, và bài bị khóa.
5. Tab **Bảng điểm → Xuất CSV (LMS)** để đưa điểm về hệ thống của trường.

Tab **Hoạt động** đếm số thao tác của từng sinh viên. Con số này chỉ để tham khảo, hệ thống không tự đổi nó thành điểm.

## 8. Tạo tình huống và khách hàng AI

- Tab **Tình huống**: chọn từ **Thư viện tình huống** (tỷ giá, cước vận chuyển, đối thủ giảm giá…), áp dụng cho cả lớp hoặc
  vài công ty, bấm **Kết thúc** khi xong.
- Tab **Khách hàng AI**: tạo từ mẫu, chọn phong cách đàm phán và độ khó, rồi **Gửi RFQ** tới công ty trong lớp. Nhóm chốt được
  đơn thì bấm **Mô phỏng thanh toán của khách AI**.
- Tab **Xếp hạng → Chốt vòng** để lưu kết quả một vòng kinh doanh.

Hiện AI chạy ở chế độ **mô phỏng (offline)**: câu trả lời theo mẫu, chưa phải mô hình ngôn ngữ thật.

## 9. Khi sinh viên gặp trục trặc

| Hiện tượng                        | Cách xử lý                                                                |
| --------------------------------- | ------------------------------------------------------------------------- |
| Không nhận được thư kích hoạt     | Kiểm tra mục Spam và đúng email trong tab Thành viên, rồi gửi lại         |
| Không thấy lớp hoặc công ty       | Xem sinh viên đã có trong lớp và nhóm chưa                                |
| Nút bị ẩn hoặc báo không có quyền | Chức danh đó không có quyền. Xem bảng chức danh trong hướng dẫn sinh viên |
| Sinh viên rút môn                 | Tab Thành viên → **Gỡ khỏi lớp**. Quyền ở công ty bị thu hồi cùng lúc     |
