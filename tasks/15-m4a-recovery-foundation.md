# KZ-15 — Transport/terminal recovery và workflow restore primitives

- Trạng thái: **done, scoped**. Main `t1tb` chấp nhận kỹ thuật candidate `c2` sau Peer review độc lập và kiểm tra lại trên checkout tích hợp. Chưa runtime acceptance.
- Milestone: M4a.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §9.2; §5.3; companion §7.
- Dependencies: [KZ-09](09-m2-canonical-identity.md), [KZ-10](10-m2-herdr-observation.md), [KZ-11](11-m2-output-capture.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md)
- GAP liên quan: G03,G06,G08,G11,G19.
- Scenario liên quan: T03,T06,T07,T16,T17.

## Phạm vi và công việc

Implement domain-specific recovery states: reconnect/negotiate/resubscribe/refetch, verify terminal/process survival, restore checkpoints/ownership/context. Keep/new shell, planned restart survival và OSC7577 khác native resume.

## Deliverables

Recovery state machine với per-domain evidence/confidence và manual/degraded gates.

## Acceptance

Preserve existing terminal, create_replacement false default; không terminate unknown process; không fake provider recovery từ terminal survival; uncertain commands chặn retry.

## Evidence và authority gate

Human yêu cầu tiếp tục KZ-15 theo grant triển khai `tasks/` hiện hành. Một writer (`t1vt`) trong worktree riêng; Main `t1tb` điều phối và là accepting Lead. Peer độc lập chỉ review candidate đã đóng băng. Không cấp quyền live Core/provider, fault injection, cleanup hoặc publication.

Candidate `c1`: tác giả `t1vt`, worktree `task/kz-15-recovery`, base `24e7f58`; SHA-256 manifest runtime `40e0440c82008250b5ce022b5f7c2549a663118e957ef41630f6510a807146fe`, được Main xác minh trước tích hợp. Kết luận cuối của Peer `t1vx`: **ACCEPTABLE WITH COVERAGE LIMITS** (`/tmp/kz15-peer-c1.md`).

Correction `c2` (`t1vy`), SHA-256 manifest runtime `7a9e4c378d10eafefbda5675ec1c8a7265a82e11563359150d924bf3c5f7f196`: giữ watermark document được chấp nhận cuối cùng đến khi bắt đầu epoch mới, độc lập với trạng thái projection. T17 xác nhận v10 → lỗi envelope/decode → v9 cùng epoch vẫn stale; v10/v12 cùng epoch và v9 ở epoch mới được chấp nhận. Peer độc lập `t1w0`: **ACCEPTABLE** (`/tmp/kz15-peer-c2.md`). Sau tích hợp delta: TypeScript build PASS; `recovery.test.ts` và `observation.test.ts`: 29 PASS, không skip.

Sau tích hợp `c1` trên checkout đích, với Node 24.15.0: TypeScript build PASS; Vitest `recovery`, `ownership`, `resources`, `ipc`, `output`, `canonical`, `workflow-schema`, `migration-backup`, `observation`, `policy`, `commands`, `durable-boundaries`: 86 PASS / 16 skipped theo bộ lọc; `lifecycle` (process identity và daemon start/stop): 5 PASS / 33 skipped. Năm test recovery bao phủ T03/T06/T07/T16/T17 ở mức process cục bộ, fixture giao thức Unix và SQLite.

Recovery giữ terminal hiện có, mặc định không tạo terminal thay thế và không gửi signal. Restore không tái cấp authority, không retry command chưa rõ kết quả và không suy provider resume từ terminal survival. Read-only transport cần `reconcile()` ban đầu trên endpoint đã bind; snapshot và topology được kiểm tra riêng. Chưa chứng minh live Core restart, PTY/holder survival, OSC 7577, native provider resume hay unattended dispatch. Thay đổi candidate, protocol/schema, target binding, hoặc evidence ownership/context làm mất hiệu lực kết luận tương ứng.

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
