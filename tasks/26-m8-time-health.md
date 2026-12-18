# KZ-26 — Task intervals và health vector

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-15](15-m4a-recovery-foundation.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md)
- GAP liên quan: G20.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Implement elapsed/time-to-accept endpoints, interval union cho parallel task time, agent effort tổng riêng; execution/review/rework/blocked/approval/disconnected dimensions có overlap đúng. Health từ progress evidence/freshness/blockers/deadlines/ownership/uncertain/gates.

## Deliverables

Time/health projections có definitions, source timestamps và coverage.

## Acceptance

Parked terminology không thêm state mới: suspended/blocked thuộc elapsed, không tự active effort; wait không Human work time; disconnect không tự downtime; không deadline thì không overdue.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
