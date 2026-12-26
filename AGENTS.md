# AGENTS.md — kz-suv

Entrypoint chuẩn cho agent làm việc trong repo này. Giữ ngắn; quy trình chi tiết nằm trong tài liệu được link.

## Policy bắt buộc

- Policy SLP trong [HC_OCHESTRATOR.md](HC_OCHESTRATOR.md) và kế hoạch [brief-orchestration](docs/plans/brief-orchestration.md) điều chỉnh delegation, review và acceptance. Nếu file này mâu thuẫn với chúng, chúng thắng và file này phải được sửa.
- Human sở hữu mục tiêu, quyết định dành riêng và chấp nhận cuối cùng. Lead sở hữu brief, integration và chấp nhận kỹ thuật. Peer sở hữu điều tra, triển khai hoặc review độc lập trong phạm vi. Supervisor chỉ đạo và escalate; không thay thế Peer review độc lập.
- Hoàn thành task, tài liệu hoặc test xanh **không** có nghĩa capability đã được chấp nhận cho production. Xem [kz31-evidence.md](docs/discovery/kz31-evidence.md) và [tasks/COVERAGE.md](tasks/COVERAGE.md) trước khi dựa vào một capability.
- Không khẳng định deployment live, client smoke test, hay hành vi client đã quan sát trừ khi đã chạy và giữ bằng chứng. Nếu không, ghi `[INFERENCE]` hoặc nêu là chưa kiểm chứng.
- Không commit, restart daemon đang chạy, đổi credential, đổi feature flag hoặc cài service trừ khi phân công nêu rõ.

## Bất biến về identity, quyền và evidence

- Chuỗi reference không phải capability token. Mọi drill-down đều được server kiểm tra quyền truy cập task và thành viên.
- Giữ tách biệt identity: intake/task ID, revision, execution (lượt đã admit), candidate/artifact, check và review. Không suy ra cái này từ timestamp hay tên của cái khác.
- Unknown không phải absent. Báo `unknown`, `chưa xuất`, `thiếu attribution` hoặc `bằng chứng không đủ` đúng như vậy; không biến gap thành "không có" hay "đạt".
- Tự khai của agent không phải review độc lập. Không coi một file instruction là đã load chỉ vì tên là `AGENTS.md`; chỉ ghi nhận khi có quan sát load.
- Evidence ghi dưới revision cũ vẫn thuộc revision đó sau khi revise.
- Không gửi lại hành động có kết quả không chắc chắn; đối chiếu trước.
- Output audit và dashboard có phạm vi riêng tư. Không dán prompt, token, đường dẫn socket hay telemetry thô vào báo cáo, commit hoặc docs.

## Token và credential

- Operator token chỉ nằm trong `<data-dir>/runtime/policy.operator.json`. IPC token là token riêng. Không ghi cả hai vào code, docs, config, log hay chat.
- Cấu hình MCP và client chỉ tham chiếu command và data directory, không chứa token. Xem [runtime/docs/agent-workflow.md](runtime/docs/agent-workflow.md), mục 2.

## Làm việc trong repo

- Mã runtime nằm trong `runtime/` (Node.js 24.15.0, TypeScript). Build bằng `npm run build` trong `runtime/`. Không build đầy đủ hay chạy full suite trừ khi phân công nêu rõ.
- Dùng `lsp` references trước khi đổi bất kỳ exported symbol nào.
- Tái sử dụng pattern hiện có. Không thêm convention thứ hai cho config, IPC hay shape của evidence.
- Chỉ chạy check có phạm vi: test cho code đã đổi và caller trực tiếp. Ghi kết quả thực tế của lệnh đã chạy; không đưa ra lệnh giả định.
- Docs: chỉ sửa khi hành vi được tài liệu hoặc hành vi người dùng thấy được đã thay đổi. Dùng ngôn ngữ và thuật ngữ hiện có của repo.

## Quy trình và runbook

- Quy trình đầy đủ (thiết lập, guard capability, `/kz-suv-continue`, revision, candidate, check, review, ranh giới Human): [runtime/docs/agent-workflow.md](runtime/docs/agent-workflow.md).
- Lifecycle cục bộ, start/stop daemon, recovery: [runtime/docs/runtime-cli.md](runtime/docs/runtime-cli.md).
- Dashboard vận hành và lần chạy đầu: [README.md](README.md).
- Policy gateway và ranh giới IPC/authority: [runtime/docs/policy-gateway.md](runtime/docs/policy-gateway.md), [runtime/docs/local-ipc.md](runtime/docs/local-ipc.md).
- Giới hạn đã biết và gap: [kz31-evidence.md](docs/discovery/kz31-evidence.md), [kz31-acceptance-register.md](docs/discovery/kz31-acceptance-register.md).

## Bắt đầu phiên

1. Đọc file này và tài liệu workflow một lần mỗi phiên.
2. Đọc task record và kế hoạch của phần được giao trước khi sửa.
3. Chạy preflight chỉ đọc trong tài liệu workflow trước mọi thao tác theo task.
4. Nếu môi trường khác với tài liệu, tin repo và báo sự lệch.
