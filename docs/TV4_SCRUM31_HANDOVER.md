# SCRUM-31 — Xác nhận bàn giao thực tế

Theo Jira SCRUM-31, chỉ bổ sung checklist bàn giao trong hồ sơ thôi việc TV4. Không sửa workflow n8n, tuyển dụng, TV1/TV3 hoặc quy tắc đóng hồ sơ của SCRUM-17.

## Luồng sử dụng

HR/Super Admin vào Hồ sơ thôi việc → Xem hồ sơ → Bàn giao thực tế. Ba hạng mục:

1. IT đã thu hồi tài sản và quyền truy cập.
2. Kế toán đã hoàn tất quyết toán.
3. Đã bàn giao công việc và tài liệu.

Đánh dấu chỉ tạo lựa chọn tạm; **Lưu xác nhận** mới ghi database. **Bỏ chọn** hủy các lựa chọn chưa lưu. Tiến độ 0/3 → 3/3 chỉ tính dữ liệu đã lưu. Mỗi mục có ngày giờ xác nhận theo giờ Việt Nam. Xác nhận đã lưu không bị bỏ chọn hoặc ghi đè thời gian đầu tiên qua API; gửi lại sau lỗi mạng an toàn và không tạo thông báo.

Checklist nằm riêng trước Kết quả thông báo. Email/Telegram gửi thành công không tự hoàn thành bàn giao. Đủ 3/3 không tự đóng hồ sơ, không khóa tài khoản. Chức năng đóng hồ sơ/thời hạn và worker SCRUM-17 giữ nguyên. Hồ sơ đã đóng vẫn có thể bổ sung xác nhận bàn giao thực tế; hồ sơ đã hủy chỉ đọc và giữ các mốc cũ để đối chiếu.

## API và dữ liệu

`PATCH /api/offboarding/:id/handover` — JWT, chỉ HR/SUPERADMIN như các thao tác hồ sơ hiện có.

```json
{
  "itHandoverConfirmed": true,
  "financeSettled": true,
  "workHandoverConfirmed": true
}
```

Có thể gửi một hoặc nhiều mục. Chỉ nhận giá trị boolean `true`; body trống, trường lạ, `false` hoặc thời gian do client gửi đều bị từ chối. Server ghi thời gian xác nhận. Cập nhật nằm trong transaction với khóa user rồi case, cùng thứ tự SCRUM-17 để tránh mất cập nhật khi có nhiều người lưu đồng thời.

Entity thêm ba cột nullable: `it_handover_confirmed_at`, `finance_settled_at`, `work_handover_confirmed_at`. API đọc và cập nhật trả `handover` gồm ba timestamp, `completedCount` và `totalCount: 3`. Dữ liệu cũ mặc định null/0, không suy diễn bàn giao từ trạng thái gửi thư.

Migration chạy một lần khi dùng `synchronize: false`:

`backend/migrations/20261201_tv4_offboarding_handover.sql`

## Kiểm thử

```bash
cd backend
npm test
npm run typecheck
npm run lint
TV4_LOCAL_MYSQL_TEST=1 npm run test:offboarding-handover:mysql

cd ../frontend
npm test
npm run build
npm run lint
```

- Unit backend: 0→1→3, độc lập thông báo/tài khoản, giữ thời gian đầu tiên, payload không hợp lệ, hồ sơ hủy/đóng, not found và rollback.
- HTTP/MySQL: Auth/JWT/guards thật; HR/Admin được lưu, Manager/Employee/anonymous bị chặn; đồng thời không mất dữ liệu; tải lại còn timestamp; rollback toàn batch; xác nhận không ảnh hưởng callback n8n hoặc đóng hồ sơ SCRUM-17. Migration được thử trên bảng QA có dữ liệu cũ; các timestamp mới null, thông tin cũ giữ nguyên.
- Frontend: trạng thái cũ/đủ/hủy/chỉ đọc, dữ liệu đã lưu và thời gian Việt Nam, chỉ gửi mục đã chọn, chống nhấp lặp, giữ lựa chọn khi lỗi.
- Bộ test mặc định backend/frontend, typecheck, lint và build frontend đã đạt. Lint còn cảnh báo có sẵn ngoài phần bổ sung.
- Đã kiểm chứng lại trên nhánh SCRUM-31 từ `main` tại `0bb3ed7` (đã có SCRUM-20/24/29): 21 tệp test backend, 17 tệp test frontend và 7 kiểm thử HTTP/MySQL đều đạt. Bộ test MySQL đã dọn 20 bảng QA và đối chiếu dữ liệu chính không thay đổi.
- Trình duyệt: đã thử trực tiếp ứng dụng đầy đủ trong môi trường QA cô lập ở localhost:5174: Super Admin lưu mục IT; HR lưu tiếp hai mục; 0/3→1/3→3/3; đóng/mở và tải lại còn dữ liệu. Kiểm tra desktop 1024px và mobile 375px không tràn vùng checklist. Phiên đăng nhập QA mới không có lỗi console. Khi khởi động lại môi trường QA, token cũ bị từ chối đúng cơ chế xác thực; đã đăng nhập lại trước kiểm tra.

Toàn bộ kiểm thử dùng các bảng có tiền tố riêng và tài khoản ứng dụng MySQL. Không gửi Gmail/Telegram thật. Đã dọn bảng QA, đối chiếu dữ liệu chính khi dọn không thay đổi.

## Triển khai và database

Sao lưu database và chạy migration SCRUM-31 trước khi khởi động bản ứng dụng mới nếu môi trường tắt `synchronize`. Ba cột mới nullable; migration không sửa trạng thái hồ sơ hoặc suy đoán thời gian bàn giao của dữ liệu cũ.

Database chính của môi trường local chưa được áp dụng migration trong đợt kiểm thử QA. Kiểm thử MySQL chỉ tạo và dọn các bảng có tiền tố riêng. Dừng backend trước khi stash/chuyển nhánh có entity khác để tránh `synchronize` tự bỏ cột.
