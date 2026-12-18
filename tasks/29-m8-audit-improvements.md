# KZ-29 — Audit timeline, cause analysis và effectiveness tracking

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1–10.2; M8.
- Dependencies: [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-28](28-m8-tools-instructions.md)
- GAP liên quan: G20,G24.
- Scenario liên quan: T43.

## Phạm vi và công việc

Implement audit triggers theo declared policy/Human request; timeline intent→brief→ack→candidate→checks→decisions→impact. Hypotheses/contributing causes/unknowns riêng; actions có owner/scope/success criterion và later verification. Cohort metrics có denominator/sample/complexity/model/review coverage.

## Deliverables

Audit cases, correction/action history và effectiveness evidence/pending status; access/redaction/retention.

## Acceptance

Không ép one root cause, không claim causal improvement khi thiếu evaluation, không tự sửa global instructions/skills/policy hoặc launch workers.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
