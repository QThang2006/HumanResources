# SCRUM-24 — Lịch sử đánh giá KPI của nhân viên

## Phạm vi

Nhân viên mở `/employee/workspace`, xem **Đánh giá của tôi** dưới phần khóa học. Mỗi kỳ hiển thị điểm trên 100, xếp loại, người đánh giá, ngày ghi nhận và nhận xét. Kỳ mới nhất đứng trước và có nhãn **Kỳ gần nhất**. Nội dung chỉ đọc; không thêm quyền chấm điểm cho Employee.

Không đổi luồng chấm điểm hiện có, schema database, n8n hoặc dữ liệu người dùng. File workspace chỉ thêm import và vị trí hiển thị widget; các chức năng mood, onboarding và copilot giữ nguyên.

## API

`GET /api/performance-reviews/my`

- Dùng JWT hiện có; lấy `userId` từ người dùng đã xác thực, không nhận ID nhân viên qua query/body/path.
- Mở quyền Employee riêng cho endpoint này. Các API pending, calendar và submit tiếp tục giữ quyền cũ. Super Admin vẫn có quyền vượt cấp theo RolesGuard chung; không sửa guard.
- Đọc `performance_reviews` với `userId` tương ứng, sắp xếp `reviewPeriod DESC`, `createdAt DESC`, `id DESC`.
- Trả danh sách gồm `id`, `reviewPeriod`, `kpiScore` dạng số, `ratingRank`, `managerComment`, `createdAt`, `reviewer: { id, fullName } | null`.
- Không trả email, mật khẩu, thông tin nội bộ hoặc toàn bộ hồ sơ của người đánh giá. Không có đánh giá thì trả `[]`.
- `createdAt` được ghi nhãn **Ghi nhận**, không gọi là ngày cập nhật vì dữ liệu hiện chưa có `updatedAt`.

API dùng TransformInterceptor chung của ứng dụng. API client frontend bóc lớp phản hồi như các API hiện có.

## Kiểm thử tự động

```bash
cd backend
npm test
npm run typecheck
npm run lint
npm run test:kpi-history
TV4_LOCAL_MYSQL_TEST=1 npm run test:kpi-history:mysql

cd ../frontend
npm test
npm run build
npm run lint
```

- Unit: lọc theo danh tính, thứ tự truy vấn, whitelist dữ liệu, điểm 0, lịch sử trống và thiếu thông tin.
- HTTP: dùng JwtStrategy/JwtAuthGuard/RolesGuard thật, khóa JWT ngẫu nhiên và repository giả trong máy chủ loopback tạm thời. Kiểm tra không đăng nhập, token sai/hết hạn, tài khoản không còn hoạt động, thử đổi ID qua query, quyền đọc và quyền chấm điểm. Không kết nối hoặc sửa database thật.
- MySQL local thực: đăng nhập bằng AuthModule, quản lý lưu hai kỳ đánh giá qua HTTP, Employee đọc đúng thứ tự và dữ liệu, sửa cùng kỳ không tạo bản ghi trùng, chặn xem chéo và chấm điểm trái quyền. Dùng tài khoản ứng dụng và 18 bảng có tiền tố ngẫu nhiên; đã dọn hết sau kiểm tra. Dấu vân tay dữ liệu gốc users/departments/performance_reviews/offboarding_cases trước và sau giống nhau. Không sửa schema bảng gốc.
- Frontend: render đủ trường, ngày theo giờ Việt Nam, nhận xét nhiều dòng, escape HTML, trạng thái loading/error/empty và hủy request khi rời màn hình.
- Các bộ test mặc định backend/frontend, build frontend, typecheck backend và lint đều đã chạy đạt. Lint còn các cảnh báo có sẵn ngoài phần bổ sung.
- Ngày 01/12/2026 đã kiểm tra giao diện trực tiếp trên localhost:5173 bằng tài khoản QA: chấm tháng 11 và tháng 10 qua form quản trị, nhân viên xem đúng thứ tự, sửa 85 thành 93 và hiển thị Xuất sắc, nút Làm mới hoạt động, tài khoản khác không thấy lịch sử. Không có lỗi console trong lượt thử; widget không tràn ngang ở viewport 1280px và 375px.

## Kiểm tra thủ công trước khi demo

1. Chạy backend và frontend của nhánh SCRUM-24, không chạy đồng thời backend ở nhánh có schema khác trên cùng database.
2. Dùng Manager/HR có quyền phụ trách để lưu đánh giá cho một nhân viên ở màn hình Đánh giá định kỳ hiện có.
3. Đăng nhập nhân viên đó, mở workspace và kiểm tra điểm, xếp loại, người đánh giá, nhận xét.
4. Nếu có nhiều kỳ, kiểm tra kỳ mới nhất đứng đầu. Đăng nhập nhân viên khác để xác nhận không thấy đánh giá của người trước.
5. Bấm **Làm mới** để lấy thay đổi sau khi người phụ trách sửa điểm. Nhân viên không có nút sửa/chấm điểm.

Không cần sửa workflow hay cấu hình lịch nhắc KPI để dùng tính năng này.

## Trạng thái chạy local khi kiểm thử ngày 30/11/2026

Đã sao lưu MySQL local ra file SQL gzip có quyền truy cập hạn chế ngoài repository, xác minh giải nén, nội dung schema và SHA-256. Áp dụng migration SCRUM-17 hiện có để thêm `offboarding_cases.finalized_at DATETIME NULL`; kiểm tra schema không còn thay đổi bổ sung nào trước khi khởi động backend.

Backend 3001, frontend 5173 và MySQL local đang chạy. Đã kiểm thử qua proxy frontend thực và backend chính: đăng nhập ba tài khoản QA, quản lý lưu hai kỳ, nhân viên đọc đúng trường/thứ tự, sửa 85,5 thành 93 không tạo bản ghi trùng, chặn xem chéo và quyền chấm điểm Employee, xác nhận 401 khi chưa đăng nhập. Dọn ba tài khoản, một phòng ban và hai đánh giá QA; đối chiếu toàn bộ dữ liệu users/departments/performance_reviews gốc trước/sau giống nhau. Không gửi email/Telegram.

Hai hồ sơ thôi việc cũ #2 và #3 đều đã COMPLETED, tài khoản tương ứng đã vô hiệu hóa và không phụ trách phòng ban trước khi khởi động. Worker SCRUM-17 ghi `finalized_at` mới lúc 20:15:49 ngày 30/11/2026 theo giờ Việt Nam. Đây là mốc xử lý mới sau khi bổ sung cột, không phải khôi phục ngày đóng cũ đã mất. Không sửa trạng thái các tài khoản gốc hoặc dữ liệu host.

Kiểm thử API/MySQL và render tự động đã đạt. Hạn chế trình duyệt của lượt 30/11 đã được gỡ ở lượt 01/12; kiểm thử giao diện trực tiếp đã hoàn tất như mô tả phía trên.

## Kiểm thử giao diện ngày 01/12/2026

Dùng hai tài khoản Employee và một phòng ban QA tạm. Chấm điểm tháng 11 (85) và tháng 10 (78) qua form quản trị bằng Super Admin; đăng nhập QA A qua form thật, kiểm tra lịch sử, nhận xét nhiều dòng, thông tin người đánh giá và ngày Việt Nam. Sửa tháng 11 lên 93 qua form quản trị, xác nhận phía nhân viên hiển thị Xuất sắc, vẫn đúng hai kỳ và nút Làm mới tải thành công. QA B chưa được đánh giá hiển thị trạng thái trống, không thấy dữ liệu A. Kiểm tra desktop/mobile và console đã đạt.

Đã dọn toàn bộ tài khoản/phòng ban QA và dữ liệu phát sinh riêng cho QA (đánh giá, checklist hội nhập, khóa học tự gán). Đối chiếu toàn bộ dữ liệu gốc users/departments/performance_reviews/onboarding_tasks/employee_trainings/employee_moods trước và sau giống nhau. Trả phiên trình duyệt về Super Admin và bỏ viewport override. Không chỉnh source ngoài tài liệu trong lượt kiểm tra này.
