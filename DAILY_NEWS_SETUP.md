# Cấu hình bản tin theo ngày

Tính năng dùng Firebase Realtime Database để lưu bài và một Cloudflare Worker miễn phí để đọc RSS VnExpress. Không cần bật Firebase Cloud Functions hoặc gửi mật khẩu/private key cho người khác.

## 1. Cấu hình Firebase

1. Trong Firebase Console, mở project hiện có và xác nhận cấu hình Web app đã khớp với `firebase-init.js`.
2. Không đưa service-account JSON hoặc private key vào trình duyệt.
3. Vào **Authentication → Sign-in method**, bật **Email/Password**.
4. Trong Authentication settings, thêm domain website đang host vào **Authorized domains**.

Đã điền UID admin bạn cung cấp vào `app-config.js` và file `database.rules.json`. Trong Firebase Console → Realtime Database → **Rules**, chỉ dán nội dung JSON của file `database.rules.json` vào editor rồi nhấn **Publish**. Không dán nội dung tài liệu hướng dẫn này hoặc các dấu ``` trong Markdown. Quy tắc cho phép mọi người đọc tin, nhưng chỉ UID admin được ghi bài.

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
4. Kiểm tra trang `daily.html`; thử thêm tin đơn vị với vài URL ảnh, sau đó lưu/đăng.
5. Mở Firebase Database Rules simulator để xác nhận UID khác không thể ghi vào `articles` hoặc `dailyNews`.

Nội dung tin tự động là tiêu đề và đoạn mô tả ngắn có trong RSS, ảnh được RSS cung cấp (nếu có), kèm liên kết về bài gốc. Feed/ảnh có thể thay đổi hoặc tạm gián đoạn theo nhà xuất bản; Worker trả lỗi rõ ràng và không lưu bản tin thiếu một trong ba mục.
