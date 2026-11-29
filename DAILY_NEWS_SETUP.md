# Cấu hình bản tin theo ngày, tuần và tháng

Tính năng dùng Firebase Realtime Database để lưu bài và một Cloudflare Worker miễn phí để đọc RSS VnExpress. Không cần bật Firebase Cloud Functions hoặc gửi mật khẩu/private key cho người khác.

## 1. Cấu hình Firebase

1. Trong Firebase Console, mở project hiện có và xác nhận cấu hình Web app đã khớp với `firebase-init.js`.
2. Không đưa service-account JSON hoặc private key vào trình duyệt.
3. Vào **Authentication → Sign-in method**, bật **Email/Password**.
4. Trong Authentication settings, thêm domain website đang host vào **Authorized domains**.

Đã điền UID admin bạn cung cấp vào `app-config.js` và file `database.rules.json`. Trong Firebase Console → Realtime Database → **Rules**, chỉ dán nội dung JSON của file `database.rules.json` vào editor rồi nhấn **Publish**. Không dán nội dung tài liệu hướng dẫn này hoặc các dấu ``` trong Markdown. Quy tắc cho phép mọi người đọc tin, nhưng chỉ UID admin được ghi bài, gồm các bản tin ở `dailyNews` và `newsEditions`.

Không bật quyền `.write` ở root. Màn hình admin cũng kiểm tra UID, nhưng Database Rules mới là lớp bảo vệ dữ liệu.

## 2. Deploy Cloudflare Worker lấy RSS

1. Tạo tài khoản Cloudflare miễn phí, mở **Workers & Pages**, chọn **Create Worker**.
2. Mở phần sửa mã Worker, thay nội dung mẫu bằng toàn bộ `daily-rss-worker.js`, rồi Deploy.
3. Sao chép URL Worker có dạng `https://ten-worker.ten-tai-khoan.workers.dev`.
4. Điền URL đó vào `dailyRssWorkerUrl` trong `app-config.js`.

Worker chỉ cho phép ba danh mục RSS đã định sẵn (Thế giới, Thời sự, Thể thao); không nhận URL tùy ý. Kiểm tra bằng cách mở URL Worker kèm `?category=world`, `?category=domestic` hoặc `?category=sports`; phản hồi phải là RSS XML.

## 3. Kiểm tra hoạt động

1. Mở trang qua HTTPS hoặc localhost, không chạy trực tiếp bằng `file://`.
2. Đăng nhập bằng email/mật khẩu Firebase của admin.
3. Trong trang admin, chọn ngày hôm nay và bấm **Tự động cập nhật & đăng**.
4. Chọn **Từ ngày** và **Đến ngày**, sau đó bấm **Tạo & đăng bản tin tuần** hoặc **Tạo & đăng bản tin tháng**. Mỗi mục lấy 2 bài trong khoảng ngày đã chọn; URL đã xuất hiện trong bản tin tuần/tháng khác sẽ bị loại. Nếu không đủ tin mới, hệ thống báo lỗi và không đăng kỳ đó. Các kỳ đã đăng trước bản cập nhật không bị tự sửa; tạo lại kỳ đó để áp dụng lọc trùng nếu RSS còn tin phù hợp.
5. Mở `daily.html`, chọn Tuần hoặc Tháng để xem các kỳ đã đăng dưới dạng thẻ; chọn một thẻ để đọc toàn bộ bản tin của kỳ và khoảng ngày tương ứng.
6. Thử thêm tin đơn vị vào bản tin ngày bằng vài URL ảnh, sau đó lưu/đăng.
7. Mở Firebase Database Rules simulator để xác nhận UID khác không thể ghi vào `articles`, `dailyNews` hoặc `newsEditions`.

Tin tổng hợp dùng tiêu đề, đoạn RSS tối đa 700 ký tự (ưu tiên phần `content:encoded` nếu nguồn có), ảnh nguồn và liên kết bài gốc. Giao diện hiển thị tối đa 3 dòng trích đoạn. Trang không sao chép toàn văn; người đọc mở liên kết để xem bài đầy đủ từ nhà xuất bản. Nếu RSS chỉ cung cấp một câu ngắn, hệ thống không thể tự thêm nội dung chưa có trong nguồn. Feed/ảnh có thể thay đổi hoặc tạm gián đoạn; hệ thống không đăng khi thiếu đủ 2 tin mới ở từng mục.
