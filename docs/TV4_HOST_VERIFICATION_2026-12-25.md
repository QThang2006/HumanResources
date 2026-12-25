# TV4 — Kiểm tra vận hành trên Host (25/12/2026)

- **Backend & Database (`https://jobmanager.cv/api/health`):** HTTP 200 OK (`database: connected`).
- **Frontend Admin (`https://jobmanager.cv/admin/settings`):** HTTP 200 OK.
- **n8n Host (`https://n8n.jobmanager.cv/healthz`):** HTTP 200 OK (`{"status":"ok"}`).

## Trạng thái 4 Workflow TV4 trên `https://n8n.jobmanager.cv/home/workflows`

| Workflow | Trạng thái | Ghi chú kiểm tra |
|---|---|---|
| `TV4 - 01 Trả lời Kho tri thức có dẫn nguồn` | Published | Webhook `POST /webhook/tv4-knowledge-rag` đã đăng ký. |
| `[TV4] WF-02: Mandatory Training Reminder & Escalation` | Published | Hiển thị trên danh sách workflow của host. |
| `[TV4] WF-03: Monthly KPI Review Cycle & Follow-up` | Published | Hiển thị trên danh sách workflow của host. |
| `[TV4] WF-04: Offboarding Coordination & Delivery Recovery` | Published | Webhook `POST /webhook/tv4-offboarding` đã đăng ký. |

- **Tổng quan `Executions` trên host:** 4,750 lượt chạy production, tỷ lệ lỗi 0% (2 lượt lỗi tổng thể).
