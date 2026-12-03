# SCRUM-30 — PDF ảnh scan và quyền tài liệu

## Hành vi

HR/Super Admin mở Kho tri thức → Tài liệu, chọn PDF và **Ai được xem tài liệu?**, rồi tải lên. Danh sách hiển thị phạm vi đọc, trạng thái xử lý và lý do nếu thất bại. Manager chỉ đọc, không có nút tải lên/xóa. Khi đổi tài khoản hoặc vai trò, phần giao diện được tạo lại để không giữ câu trả lời/tài liệu của phiên trước.

| Phạm vi | Employee | Manager | HR/Super Admin |
|---|---|---|---|
| `ALL_EMPLOYEES` | Đọc | Đọc | Đọc và quản lý |
| `MANAGERS_ONLY` | Không | Đọc | Đọc và quản lý |
| `HR_ADMIN_ONLY` | Không | Không | Đọc và quản lý |

Quyền đọc được kiểm tra bằng vai trò từ JWT đã đối chiếu database, không nhận vai trò do client gửi. Áp dụng cho danh sách, tìm kiếm, câu trả lời RAG và Copilot. API `rag-answer` lấy lại chữ/tên tài liệu từ chunk được phép trong database, không tin nội dung client gửi. Nếu không kiểm tra được quyền truy xuất, endpoint tra cứu của ứng dụng trả lỗi thay vì bỏ qua kiểm tra để gọi workflow.

Copilot giữ cơ chế hội thoại và timeout SCRUM-29. Chỉ các tài liệu được phép mới vào bước xếp hạng và ngữ cảnh dự phòng. Câu trả lời cũ có nguồn đã bị thu hồi quyền hoặc đã xóa được che khi đọc lịch sử và khi dùng cho lượt chat mới; không xóa lịch sử gốc. Vì SCRUM-29 lưu nguồn theo tên, nếu nhiều tài liệu trùng tên nhưng khác quyền, hệ thống chọn cách che câu trả lời cũ để bảo vệ nội dung.

## Xử lý PDF

- Giữ giới hạn 10 MB và kiểm tra chữ ký PDF.
- PDF có văn bản: đọc và lập chỉ mục như trước. Truyền bản sao `Uint8Array` cho PDF.js để tránh đọc sai vùng nhớ của Node Buffer ở lần upload đầu.
- PDF ít/không có chữ: thử OCR qua Gemini đa phương thức hiện có. Chỉ chấp nhận kết quả đủ nội dung, không tạo nội dung minh họa. OCR có giới hạn chờ 40 giây.
- Thiếu cấu hình AI, không đọc đủ, hết thời gian hoặc file hỏng: lưu `FAILED` và lỗi có hướng khắc phục. Không báo `READY` khi không có đoạn nội dung.
- Nếu lập chỉ mục lỗi giữa chừng, tài liệu không được tìm kiếm; các chunk dở dang được dọn.

Không sửa Gemini dùng chung, workflow n8n hoặc các luồng tuyển dụng/onboarding. Phần tích hợp trong OnboardingService chỉ lọc quyền tài liệu và lịch sử nguồn cho Copilot.

## Database và tương thích

Migration: `backend/migrations/20261202_tv4_document_access.sql` thêm `visibility`, `processing_error`, `extraction_method`. Khi `synchronize` tắt, sao lưu rồi chạy migration một lần trước khi bật backend mới.

Tài liệu cũ mặc định `ALL_EMPLOYEES` để giữ phạm vi truy cập trước đó. HR cần rà soát và tải lại tài liệu nhạy cảm với phạm vi phù hợp; đợt này chưa có chức năng đổi quyền sau upload. Tài liệu scan từng được lập chỉ mục rỗng ở bản cũ cần tải lại, migration không giả lập nội dung hoặc tự đánh dấu OCR thành công.

## Kiểm thử và demo

```bash
cd backend
npm test
npm run typecheck
npm run lint
TV4_LOCAL_MYSQL_TEST=1 npm run test:document-access:mysql

cd ../frontend
npm test
npm run build
npm run lint
```

Unit test kiểm tra ma trận vai trò, lọc trước AI, chống giả mạo chunk, lịch sử sau đổi quyền, OCR đầy đủ/thiếu/lỗi/timeout và lỗi lập chỉ mục. Frontend kiểm tra nhãn/phạm vi mặc định, multipart payload và các nút quản lý theo vai trò.

Bộ HTTP/MySQL dùng bảng có tiền tố QA và fixture PDF thật, xác thực đăng nhập/JWT thật, thử upload scan, quyền đọc theo vai trò, giả mạo dữ liệu và migration. Gemini/embedding là adapter giả trong kiểm thử; không gửi tài liệu hay thông báo thật, không kiểm chứng chất lượng OCR của Gemini trực tiếp. Bảng và file QA được dọn, dữ liệu chính được đối chiếu không thay đổi.

Kết quả trên nhánh SCRUM-30 từ `main` tại `ed28255`: 23 tệp test backend, 18 tệp test frontend và 6 kiểm thử HTTP/MySQL đều đạt. Typecheck, lint và build đạt; các file giao diện SCRUM-30 không có cảnh báo lint mới. Bộ kiểm tra thiết kế không phát hiện lỗi cơ học trên hai component đã sửa. MySQL đã dọn 20 bảng QA; database chính không thay đổi.

Demo sau khi cập nhật database local: HR tải một tài liệu chung và một tài liệu chỉ HR; Manager/Employee tra cứu cùng nội dung để kiểm chứng tài liệu chỉ HR không xuất hiện. Với PDF scan, dùng Gemini đã cấu hình để thử nhận dạng; khi AI chưa cấu hình, kiểm chứng thông báo lỗi và bản ghi `FAILED`.

## Demo thực tế trên local

Đã khởi động website tại `http://localhost:5173` và backend tại cổng 3001 với code hiện tại. Database local đã được sao lưu riêng ngoài Git, áp dụng các thay đổi schema bổ sung từ main/SCRUM-30/31 và đối chiếu giá trị dữ liệu cũ không đổi.

Đã chạy **38 ca kiểm tra thực tế qua HTTP**, đều đạt, trên backend/MySQL và Gemini thật:

- Đăng nhập bốn vai trò; upload PDF thường theo ba mức quyền và PDF chỉ chứa ảnh.
- OCR đọc đúng mã nhận diện và hạn 12 ngày từ ảnh; lần thử mất khoảng 3,7 giây. Bốn chunk kiểm tra không dùng vector dự phòng.
- Danh sách/tìm kiếm lọc theo vai trò; giả mạo nội dung đối chiếu không làm Manager/Employee đọc được tài liệu HR.
- Gemini trả câu trả lời có căn cứ với `aiGenerated: true`, đúng mã HR, khoảng 2,3 giây trong lần thử.
- Copilot trả đúng câu hỏi được phép, không tiết lộ mã HR cho Employee; lịch sử được che sau khi tài khoản HR bị hạ quyền.
- Từ chối đúng upload/xóa của Manager/Employee, người chưa đăng nhập, thiếu file, sai MIME, giả PDF, quyền không hợp lệ, quá 10 MB và câu hỏi trống. PDF giả được lưu FAILED với lỗi rõ; không có tài liệu thử READY/zero chunks. HR xóa thành công.

Các PDF và tài khoản demo chứa dữ liệu QA tự tạo. Đã dọn toàn bộ tài khoản/tài liệu/phòng ban thử, đối chiếu dữ liệu cũ không đổi. Kết nối n8n được cô lập trong tiến trình lúc kiểm tra, sau đó khởi động lại backend bằng cấu hình `.env` bình thường; không sửa n8n/host hoặc gửi thông báo nhóm.

**Giới hạn đánh giá UI:** Browser Use hiển thị bị giới hạn bởi tổ chức/khu vực, nên chưa tự bấm hoặc đánh giá trực quan giao diện trong trình duyệt. Kiểm thử frontend gồm render component, payload, quyền hiển thị, build và kiểm tra mã giao diện; kết quả HTTP không thay thế cho đánh giá trực quan.

## Tham khảo thiết kế và kỹ thuật

- [Carbon File uploader](https://v10.carbondesignsystem.com/components/file-uploader/usage/): trạng thái tải lên và lỗi gắn với tài liệu.
- [GOV.UK Error message](https://design-system.service.gov.uk/components/error-message/): giải thích cách sửa lỗi và giữ dữ liệu đã nhập.
- [Gemini Document understanding](https://ai.google.dev/gemini-api/docs/document-processing): xử lý PDF có nội dung ảnh. Tích hợp tiếp tục dùng adapter Gemini hiện có của dự án.
