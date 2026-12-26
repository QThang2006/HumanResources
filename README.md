# TalentHunt — Enterprise Agentic HR & ATS Platform

> **Hệ sinh thái Quản trị Nhân sự & Tuyển dụng thông minh tích hợp AI (Gemini), RAG và Tự động hóa Quy trình (n8n)** — triển khai thực tế với kiến trúc Docker 2 tầng, Cloudflare Tunnel HTTPS và quy trình DevSecOps CI/CD khép kín.

| Kênh truy cập | Địa chỉ Production |
| :--- | :--- |
| **Ứng dụng Web & API** | https://jobmanager.cv |
| **Cổng việc làm công khai** | https://jobmanager.cv/careers |
| **Tra cứu hồ sơ ứng viên** | https://jobmanager.cv/track |
| **Health Check API** | https://jobmanager.cv/api/health |
| **n8n Automation Engine** | https://n8n.jobmanager.cv |

---

## 1. Công nghệ sử dụng (Tech Stack)

| Tầng | Công nghệ |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 5, Tailwind CSS, React Router v7, Axios, Lucide Icons (Enterprise ATS Blue Design System) |
| **Backend** | NestJS 10, TypeScript, TypeORM (23 Entities chuẩn hóa), MySQL 8.0 (`utf8mb4_unicode_ci`, `timezone: 'Z'`) |
| **AI & RAG** | Google Gemini API (Sinh JD, Chấm điểm CV, Gợi ý câu hỏi PV, Phân tích Skill Gap, Agentic Copilot RAG + Vector Embedding) |
| **Automation** | n8n (Webhook + Cron Workflows, Telegram Bot, SMTP Email, Google Calendar, Outbox Pattern `pending_webhooks`) |
| **Hạ tầng & DevSecOps** | Docker (Multi-Stage + Hardened Images), 2-Layer Docker Compose, Nginx Reverse Proxy, Cloudflare Named Tunnel (`systemd`), GitHub Actions CI/CD, Oxlint, Gitleaks, Trivy, Jira Scrum |

---

## 2. Kiến trúc hệ thống & Hạ tầng Production

```text
                       [ Người dùng / Trình duyệt ]
                                    │
                   HTTPS (SSL tự động + Bảo vệ DDoS)
                                    ▼
                        [ Cloudflare Edge DNS ]
                     (jobmanager.cv & n8n.jobmanager.cv)
                                    │
                 Encrypted Outbound Tunnel (cloudflared systemd)
              (VPS không mở port 80/443/5678/3307 ra Internet)
                                    ▼
┌──────────────────────────── MÁY CHỦ VPS (Linux) ─────────────────────────────┐
│                                                                              │
│  ┌─ n8n.jobmanager.cv ────────────────────────────────────┐                  │
│  │                                                        ▼                  │
│  │  jobmanager.cv ──▶ [ Host Nginx Reverse Proxy :80 ]    │                  │
│  │                     ├─ /         ──▶ 127.0.0.1:8080 ───┼──▶ [hr_frontend] │
│  │                     ├─ /api/*    ──▶ 127.0.0.1:3001 ───┼──▶ [hr_backend]  │
│  │                     └─ /webhook/ ──▶ 127.0.0.1:5678 ───┼──▶ [hr_n8n]      │
│  │                                                        │                  │
│  │  ══════════ TẦNG ỨNG DỤNG (docker-compose.app.yml) ════╪══════════════    │
│  │   • hr_frontend (nginx:alpine, 127.0.0.1:8080 -> 80)   │                  │
│  │   • hr_backend  (node:20-alpine hardened, host :3001)  │                  │
│  │        │  ▲                                            │                  │
│  │        │  └──── gọi nội bộ 127.0.0.1:5678 ─────────────┤                  │
│  │        ▼        gọi nội bộ 127.0.0.1:3307              │                  │
│  │  ══════════ TẦNG DỮ LIỆU (docker-compose.yml) ═════════╪══════════════    │
│  │   • hr_mysql (mysql:8.0, 3307->3306, volume mysql_data)│                  │
│  │   • hr_n8n   (n8n,       5678->5678, volume n8n_data)  ◄──────────────────┘
│  └───────────────────────────────────────────────────────────────────────────┘
```

### Điểm nhấn kiến trúc hạ tầng
- **Tách đôi tầng Stateful & Stateless:** `docker-compose.yml` giữ `hr_mysql` và `hr_n8n` gắn **Docker Named Volumes** (`mysql_data`, `n8n_data`) chạy liên tục 24/7; `docker-compose.app.yml` chạy `hr_backend` và `hr_frontend` để CI/CD deploy/rollback mà **không bao giờ ảnh hưởng dữ liệu hay workflow**.
- **Nginx Reverse Proxy:** Một cổng vào duy nhất (Same-Origin không lỗi CORS), hỗ trợ upload tới `25MB` cho CV/tài liệu RAG, `proxy_read_timeout 120s` cho tác vụ AI và forward header IP thật (`X-Real-IP`, `X-Forwarded-For`).
- **Docker Hardening (Multi-Stage):** Ảnh `hr-backend` chạy trên `node:20-alpine` đã gỡ bỏ `build-deps` và xóa sạch `npm`/`npx`/`yarn`/`corepack` ở stage runtime; ảnh `hr-frontend` dùng `nginx:alpine` siêu nhẹ (~25MB) tối ưu cho React SPA.

---

## 3. Tính năng toàn hệ thống theo Vai trò (RBAC)

### Cổng Công khai (Public — Không cần đăng nhập)
- **Cổng việc làm (`/careers`, `/careers/:id`):** Tìm kiếm/lọc vị trí `OPEN` còn hạn nộp theo lịch Việt Nam, xem JD chi tiết và nộp CV (PDF/DOCX) nhận ngay mã tra cứu `APP-...`.
- **Tra cứu tiến độ hồ sơ (`/track`, `/track/:code`):** Ứng viên tự theo dõi 4 mốc tuyển dụng và lịch phỏng vấn sắp tới (không lộ ghi chú nội bộ).
- **Phản hồi Thư mời nhận việc (`/offers/:token`):** Xem chi tiết Offer và xác nhận Chấp nhận / Từ chối trước thời hạn.
- **Xác thực & Bảo mật (`/login`, `/forgot-password`, `/reset-password`):** Đăng nhập JWT, Quên/Đặt lại mật khẩu qua token SHA-256 dùng 1 lần (hạn 15 phút), chống Brute-Force theo tổ hợp `(IP + Cookie httpOnly hr_device_id + Email)` + Progressive Delay lưu MySQL + Hard IP Limit.

### 4 Vai trò Nội bộ (Kèm Chuông thông báo & Hồ sơ cá nhân / Đổi mật khẩu)

| Vai trò | Phạm vi & Tính năng chính |
| :--- | :--- |
| **`SUPERADMIN`** *(Quản trị hệ thống & IT Ops)* | **Độc quyền:** Quản trị người dùng/phòng ban/RBAC (đồng bộ Trưởng phòng & Quản lý trực tiếp theo Transaction, cấm tự xóa/hạ quyền SuperAdmin gốc, cấp lại mật khẩu tạm), Cấu hình tích hợp nóng Gemini AI & n8n (`backend/.env` + test kết nối + nút mô phỏng sự cố 500 AI Debugger), Nhật ký kiểm toán tự động (**Audit Logs**), Mở khóa IP bị chặn.<br>**Giám sát toàn công ty:** Dashboard Tổng quan HR + Xuất 3 báo cáo CSV (UTF-8 BOM + chống CSV Injection), Kho tri thức RAG, Đào tạo/KPI/Offboarding, Tuyển dụng & Đội ngũ/Mood. |
| **`HR`** *(Nhân sự & Talent Acquisition)* | **Bàn Tuyển dụng ATS (`/admin/recruitment`):** Sidebar vị trí thu gọn/mở rộng kèm lọc Phòng ban/Địa điểm/Tiến độ/Sắp xếp, AI sinh JD, Kanban kéo-thả 3 cột, AI chấm điểm CV (0–100), Xếp/Đổi/Hủy lịch PV (chặn trùng ±45p), Gửi/Phát hành lại Offer, Từ chối kèm email, **1-Click Hire** (tự tạo tài khoản + 10 task Onboarding + khóa học bắt buộc + tự đóng job đủ chỉ tiêu).<br>**Dashboard & Xuất CSV (`/admin/dashboard`)**, **Kho tri thức RAG** (upload & phân quyền tài liệu), **Đào tạo L&D + AI phân tích Skill Gap**, **Đánh giá KPI**, **Quy trình Thôi việc (Offboarding)** (wizard đơn lẻ/hàng loạt, điều phối 4 kênh n8n, checklist bàn giao 3 hạng mục, chặn đóng sớm & tự động vô hiệu hóa tài khoản), **Giám sát Onboarding 30 ngày & Team Mood toàn công ty**. |
| **`MANAGER`** *(Trưởng phòng chuyên môn)* | Giới hạn chặt trong **phòng ban / nhân sự trực thuộc**: Góc phỏng vấn chuyên môn (xem CV, AI gợi ý câu hỏi PV, chấm Đạt/Không đạt & nhận xét), Quản lý tiến độ thử việc 30 ngày (CRUD nhiệm vụ & mẫu Checklist), Giám sát Team Mood & xử lý cảnh báo Burnout 1-on-1, Phân tích Skill Gap & Đánh giá KPI định kỳ, Đọc & hỏi đáp Kho tri thức RAG. |
| **`EMPLOYEE`** *(Nhân viên)* | **Không gian cá nhân (`/employee/workspace`):** Check-in cảm xúc hằng ngày (1 lần/ngày theo lịch VN, phát hiện Burnout ≥3 ngày `STRESSED` liên tiếp) + biểu đồ nhịp 7 ngày, Checklist thử việc 30 ngày, Khóa học & hạn hoàn thành, Lịch sử đánh giá KPI cá nhân, **Trợ lý AI Copilot (Agentic RAG)** hỏi đáp chính sách kèm trích dẫn và thực thi hành động trực tiếp (hoàn thành task, check-in mood) đồng bộ real-time + lưu lịch sử chat. |

---

## 4. Tự động hóa n8n (Automation Workflows)

Toàn bộ các workflow vận hành cốt lõi của TV1 (`workflows/tv1_core_security/`) tuân thủ nguyên tắc **Zero Direct DB Access** — chỉ giao tiếp qua REST API của Backend được bảo vệ bởi `AutomationSecretGuard` (`x-automation-secret`):

- **TV1 — An ninh & Vận hành (12 node/workflow):**
  - `01_bruteforce_defense_firewall.json`: Phát hiện Brute-Force ≥ 5 lần → khóa IP (`/api/auth/block-ip`) → Gemini AI phân loại rủi ro → cảnh báo Telegram/Email → ghi Audit Log (`/api/system-config/audit-logs`).
  - `02_db_health_automated_backup.json`: Cron `02:00 AM` kiểm tra `/api/system-config/health` & `/api/system-config/db-metrics` → nén backup `.sql.gz` (`/api/system-config/trigger-backup`) → báo cáo Telegram/Email → dọn Audit Log > 90 ngày (`/api/system-config/audit-logs/cleanup`).
  - `03_system_incident_ai_debugger.json`: Bắt sự cố `500` → bóc Stack Trace + khử trùng → Gemini AI phân tích nguyên nhân gốc rễ & Playbook sửa lỗi → điều phối Telegram DBA/Dev + Email + ghi Audit Log.
- **TV2 — Tuyển dụng:** Tự động gửi email xác nhận nhận CV (`APP-...`), tạo Google Calendar & gửi thư mời phỏng vấn, gửi Offer Letter, email từ chối và Welcome Email khi Hire.
- **TV3 — Hội nhập & Burnout:** Tự động cảnh báo Burnout (≥ 3 ngày `STRESSED`) qua Telegram/Email tới Manager & HR.
- **TV4 — Đào tạo, KPI & Offboarding:** Nhắc học khóa bắt buộc sắp/quá hạn (cooldown 20h), nhắc lịch đánh giá KPI định kỳ, điều phối thôi việc đa kênh (IT, Tài chính, Nhân viên, Telegram) có cơ chế gửi bù (Retry) theo từng kênh.

---

## 5. Quy trình Quản trị Dự án & DevSecOps CI/CD

Pipeline tự động tại [`.github/workflows/docker-ci.yml`](.github/workflows/docker-ci.yml):
1. **Jira Cloud + GitHub:** Tạo nhánh/commit/PR gắn mã `SCRUM-XX` để tự động chuyển trạng thái thẻ (`To Do → In Progress → In Review → Done`).
2. **CI Gate trên mọi Pull Request (chạy song song 3 job):**
   - `ci-backend`: Validate deploy scripts → `oxlint` → `tsc --noEmit` → Build & **154 Backend Unit Tests**.
   - `ci-frontend`: `oxlint` → **71 Frontend Unit Tests** → `tsc -b && vite build`.
   - `security-check`: **Gitleaks** (chặn tuyệt đối rò rỉ secret/API key) + **Trivy Filesystem Scan** (đẩy báo cáo SARIF lên GitHub Security).
3. **CD khi Merge vào `main`:**
   - Build & Push ảnh Docker gắn tag theo **Git Commit SHA** + `latest` lên Docker Hub (`nqbap/hr-backend`, `nqbap/hr-frontend`) + quét **Trivy Docker Image Scan**.
   - Đóng gói và stream qua SSH (có cơ chế tự xoay vòng IP proxy dự phòng) lên VPS → `docker compose -f docker-compose.app.yml up -d` → **Health Check `200 OK`**.
   - **Rollback < 30 giây:** Trỏ `IMAGE_TAG` về Commit SHA ổn định trước đó và chạy `docker compose -f docker-compose.app.yml up -d`.

---

## 6. Cấu trúc thư mục dự án

```text
HumanResources/
├── .github/workflows/
│   └── docker-ci.yml                # Pipeline CI/CD (Lint, Test, Gitleaks, Trivy, Docker, Deploy VPS)
├── docker-compose.yml               # Tầng Stateful: MySQL 8.0 (3307->3306) & n8n (5678)
├── docker-compose.app.yml           # Tầng Stateless: hr_backend (host:3001) & hr_frontend (127.0.0.1:8080)
├── backend/                         # NestJS 10 REST API + TypeORM + Gemini AI + n8n Dispatcher
│   ├── Dockerfile                   # Multi-stage build + Hardening (xóa npm/npx/yarn ở runtime)
│   ├── src/
│   │   ├── common/                  # Guards (JWT, Roles, AutomationSecret), Interceptors, Filters
│   │   ├── entities/                # 23 TypeORM Entities chuẩn hóa (Users, Jobs, Moods, AuditLogs...)
│   │   └── modules/                 # auth, users, jobs, applications, onboarding, training,
│   │                                # offboarding, documents, dashboard, audit-log, notifications,
│   │                                # system-config, health, core (ai + automation)
│   └── test/                        # 154 Backend Unit & Security Tests
├── frontend/                        # React 19 + TypeScript + Vite 5 + Tailwind CSS
│   ├── Dockerfile                   # Multi-stage build -> nginx:alpine (~25MB)
│   ├── src/
│   │   ├── api/                     # Axios client (JWT interceptor) & domain APIs
│   │   ├── components/              # Navbar (Demo Switcher + NotificationBell), Modals, Panels
│   │   ├── features/                # recruitment (ATS Kanban, Filters), team-mood, team-onboarding
│   │   └── pages/                   # Careers, JobDetail, Tracking, OfferResponse, Login,
│   │                                # Forgot/ResetPassword, RecruitmentAdmin, EmployeeWorkspace,
│   │                                # ExecutiveDashboard, AdminSettings
│   └── test/                        # 71 Frontend Unit Tests
├── workflows/                       # Bộ workflow n8n phân theo TV1, TV2, TV3, TV4
└── docs/                            # Báo cáo chuẩn hóa UI, Quy trình Jira/GitHub/CI-CD & Tài liệu TV1–TV4
```

---

## 7. Hướng dẫn cài đặt & chạy cục bộ (Local Development)

### Bước 1: Khởi động hạ tầng Docker (MySQL & n8n)
```bash
docker compose up -d
```
- MySQL 8.0 chạy tại `127.0.0.1:3307` (`hr_enterprise_db`)
- n8n chạy tại `http://localhost:5678`

### Bước 2: Cấu hình & khởi chạy Backend
```bash
cd backend
cp .env.example .env   # Cập nhật GEMINI_API_KEY, N8N_AUTOMATION_SECRET nếu cần
npm ci
npm run start:dev
```
- API chạy tại `http://localhost:3001/api` (Health Check: `http://localhost:3001/api/health`).

### Bước 3: Khởi chạy Frontend
```bash
cd frontend
cp .env.example .env   # Đặt VITE_DEMO_MODE=true để bật nút chuyển nhanh 4 vai Demo
npm ci
npm run dev
```
- Giao diện chạy tại `http://localhost:5173`.

### Chạy bộ kiểm thử tự động (Lint, Test & Build)
```bash
# Backend (Lint + Typecheck + 154 Tests + Build)
cd backend && npm run lint && npm run typecheck && npm test

# Frontend (Lint + 71 Tests + Production Build)
cd frontend && npm run lint && npm test && npm run build
```

---

## 8. Tài khoản Demo mặc định (4 Vai trò RBAC)

Mật khẩu mặc định cho tất cả tài khoản demo: **`admin123`** *(hoặc bấm chọn trực tiếp 1 trong 4 thẻ Demo tại `/login` và menu **`Chuyển vai Demo ▾`** trên Navbar khi bật `VITE_DEMO_MODE=true`)*.

| Vai trò | Email | Họ và tên | Màn hình khởi đầu |
| :--- | :--- | :--- | :--- |
| **`SUPERADMIN`** | `superadmin@company.com` | Nguyễn Văn Quản Trị | `/admin/settings` |
| **`HR`** | `hr@company.com` | Lê Thị Thu Thảo | `/admin/recruitment` |
| **`MANAGER`** | `manager@company.com` | Trần Văn Minh | `/admin/recruitment` |
| **`EMPLOYEE`** | `employee@company.com` | Phạm Hồng Quân | `/employee/workspace` |

---

## 9. Phân công thành viên & Tài liệu liên quan

- **Thành viên 1 (Trưởng nhóm — Core, Security & DevSecOps):** Kiến trúc lõi NestJS/React, xác thực JWT/RBAC, chống Brute-Force đa tầng, Quản lý mật khẩu, Executive Dashboard & Xuất CSV, Audit Logs, Notifications, 3 workflow n8n vận hành (Zero-Direct-DB), Docker Multi-stage/Hardening, VPS/Nginx/Cloudflare Tunnel, Jira Scrum & GitHub Actions CI/CD.
- **Thành viên 2 (Tuyển dụng ATS):** Cổng việc làm công khai, nộp CV & tra cứu mã `APP-...`, AI sinh JD & chấm điểm CV, Kanban ứng viên, lịch phỏng vấn, Offer Letter 48h, 1-Click Hire đồng bộ Onboarding & Đào tạo.
- **Thành viên 3 (Hội nhập & Sức khỏe đội ngũ):** Lộ trình thử việc 30 ngày (CRUD & Templates), Daily Mood Check-in chuẩn lịch Việt Nam, phát hiện & can thiệp Burnout 1-on-1, Trợ lý Agentic AI Copilot RAG.
- **Thành viên 4 (Quản trị nhân sự, Tri thức, L&D & Offboarding):** Quản trị User & đồng bộ Quản lý trực tiếp, Kho tri thức RAG phân quyền tài liệu kèm trích dẫn bằng chứng, Đào tạo & AI phân tích Skill Gap, Lịch & lịch sử đánh giá KPI, Quy trình thôi việc Offboarding đa kênh & Checklist bàn giao.

### Tài liệu bổ sung trong `docs/`
- [Hướng dẫn quy trình Jira, GitHub & CI/CD](docs/HUONG_DAN_QUY_TRINH_JIRA_GITHUB_CICD.md)
- [Chuẩn hóa giao diện toàn hệ thống TV1–TV4](docs/BAO_CAO_CHUAN_HOA_UI_TOAN_HE_THONG_TV1_TV4.md)
- [Hướng dẫn triển khai & vận hành VPS](docs/HUONG_DAN_SETUP_LINUX_VA_DEMO_CHI_TIET.md)
- [Tài liệu Workflow n8n TV1](workflows/tv1_core_security/GIAI_THICH_CHI_TIET_CAC_NODE_N8N_TV1.md)
