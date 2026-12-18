# KZ-09 — Canonical identity, freshness và registries

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M2.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.1–5.3; §6.3.
- Dependencies: [KZ-02](02-m0-herdr-discovery.md), [KZ-06](06-m1-sqlite-journal.md)
- GAP liên quan: G04,G08.
- Scenario liên quan: T13,T14,T15.

## Phạm vi và công việc

Implement stable/external IDs, machine/Core identity, lifetime evidence và connection epoch; pane/terminal/process/native session/execution là entities riêng. Fields mang source/times/freshness/coverage/gap/evidence; unknown khi thiếu identity.

## Deliverables

Canonical registries/projections và reconciliation interfaces; mapping history/versioning.

## Acceptance

PID không session ID; Core stable id không boot id; connection không chứng minh restart; partial inventory không closure.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
