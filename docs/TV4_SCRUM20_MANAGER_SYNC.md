# SCRUM-20 — Quản lý trực tiếp và trưởng phòng

## Phạm vi

Chỉ cập nhật quản lý người dùng TV4. Giữ nguyên quyền API: SUPERADMIN tạo/sửa tài khoản; quyền đọc của HR/Manager theo main của nhóm. Không sửa n8n, tuyển dụng hoặc phân hệ TV3. Không thêm cột hay migration: `User.managerId` và `Department.managerId` đã tồn tại.

- **Trưởng phòng**: người được gán vào `Department.managerId` qua chức năng phòng ban hiện có của nhóm.
- **Quản lý trực tiếp**: người phụ trách một nhân viên, lưu trong `User.managerId`. Có thể chọn khác trưởng phòng, kể cả khác phòng ban.
- Manager và HR đang hoạt động được chọn làm quản lý. HR được giữ tương thích vì chức năng bổ nhiệm trưởng phòng của nhóm đã hỗ trợ HR. Không cho tự chọn chính mình, Super Admin, Employee hoặc tài khoản đã vô hiệu hóa.

## Quy tắc API

`POST /api/users` và `PATCH /api/users/:id` nhận thêm `managerId?: number | null`:

| Giá trị | Khi tạo | Khi cập nhật |
|---|---|---|
| Không gửi `managerId` | Lấy trưởng phòng đang hoạt động của phòng được chọn | Đổi phòng thực sự thì lấy trưởng phòng mới; chỉ sửa trường khác hoặc gửi lại cùng phòng thì giữ quản lý cũ |
| ID hợp lệ | Dùng người được chỉ định | Dùng người được chỉ định, ưu tiên hơn trưởng phòng |
| `null` | Không gán quản lý trực tiếp | Bỏ quản lý trực tiếp, kể cả khi đồng thời đổi phòng |

Không có trưởng phòng hợp lệ thì mặc định `null`. Trưởng phòng chuyển vào phòng do chính mình phụ trách không được tự gán mình làm quản lý. Các ID dạng chuỗi, số không hợp lệ, người đã khóa hoặc tự trỏ đều bị từ chối trước khi có thay đổi được commit.

Khi vô hiệu hóa hoặc hạ quyền trưởng phòng, mọi phòng ban đang trỏ tới người đó được gỡ `managerId` trong cùng transaction với cập nhật tài khoản. Đường dẫn đổi vai trò cũ `/users/:id/role` dùng chung xử lý này. Nâng Manager thành HR vẫn giữ vị trí trưởng phòng hợp lệ; hạ HR thành Manager hoặc Manager thành Employee sẽ gỡ vị trí trưởng phòng. Không tự bổ nhiệm người thay thế hoặc tự chuyển toàn bộ nhân viên sang quản lý khác.

Khóa giao dịch bảo vệ việc chọn quản lý khỏi thay đổi đồng thời. Chỉ deadlock MySQL đã rollback mới được thử lại, tối đa ba lần; các lỗi ghi khác được trả về ngay. Các bảo vệ Super Admin và tự đổi quyền/trạng thái vẫn được giữ nguyên.

## Giao diện

- Thêm **Quản lý trực tiếp** vào form tạo người dùng và tab Thông tin nhân sự của drawer.
- Ba lựa chọn: tự động theo trưởng phòng, không có quản lý, hoặc chọn Manager/HR đang hoạt động.
- Khi đổi phòng, ô quản lý chuyển về chế độ tự động và hiển thị tên trưởng phòng hiện tại. Có thể chọn lại người khác trước khi lưu.
- Người đang được gán nhưng không còn hợp lệ được hiển thị để đối chiếu, không xuất hiện như một lựa chọn mới hợp lệ.
- Sau lưu, tải lại dữ liệu chuẩn từ backend để không giữ giá trị managerId suy đoán ở frontend.
- Hộp xác nhận khóa/hạ quyền cảnh báo các phòng ban sẽ bị gỡ trưởng phòng.

## Kiểm thử

```bash
cd backend
npm test
npm run typecheck
npm run lint
npm run test:user-manager
TV4_LOCAL_MYSQL_TEST=1 npm run test:user-management:http

cd ../frontend
npm test
npm run build
npm run lint
```

Bộ HTTP/MySQL dùng tài khoản ứng dụng localhost và các bảng tiền tố ngẫu nhiên, không yêu cầu root. Chỉ đồng bộ và dọn những bảng thử này. Các ca bao gồm quyền API, mặc định/ghi đè quản lý, chuyển phòng, null, người không hợp lệ, bảo vệ root, gỡ trưởng phòng, rollback và thao tác đồng thời. Bộ department-manager của nhóm được giữ nguyên và chạy lại.

Đã kiểm tra thao tác trên `localhost:5173` bằng ba tài khoản QA và hai phòng ban QA: chuyển phòng tự cập nhật quản lý, chọn người riêng và khóa trưởng phòng. Dữ liệu QA được dọn sau kiểm tra, đối chiếu các trường tài khoản và trưởng phòng gốc trước/sau. Không gửi email/Telegram.

## Lưu ý database khi chuyển nhánh phát triển

Main hiện bật TypeORM `synchronize: true`. Khi backend vẫn chạy lúc chuyển từ nhánh có schema mới về main chưa merge, nó có thể tự bỏ cột chỉ tồn tại trên nhánh kia. Trong phiên kiểm tra ngày 27/11/2026, cột `offboarding_cases.finalized_at` của SCRUM-17 đã không còn sau khi chuyển nhánh; SCRUM-20 không tự tạo lại hay suy đoán các mốc thời gian đã mất. Các dòng tài khoản và trạng thái hồ sơ vẫn còn.

Dừng backend trước khi chuyển nhánh có thay đổi entity. Dùng database kiểm thử tách riêng hoặc đợi schema tương ứng được merge trước khi khởi động lại bản chính. Khi quay lại bản gộp SCRUM-17, kiểm tra schema và dữ liệu cũ theo tài liệu của task đó. Không coi bản SCRUM-20 độc lập là bản bao gồm SCRUM-17.
