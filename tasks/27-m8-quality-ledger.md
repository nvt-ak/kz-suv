# KZ-27 — Rejections, defects, deviations và severity adjudication

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md)
- GAP liên quan: G20.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Implement four layers observation/attributed fact/assessment/projection với superseding history. Rejection decision khác finding count; deviations đối chiếu operative Human brief; defects verified requirement/invariant failure kể cả trước user impact. Observed impact/detection phase riêng, pre-existing/regression/escaped riêng.

## Deliverables

Quality findings/decisions với proposed/confirmed/disputed/dismissed/reopened và versioned S0–S4 rubric.

## Acceptance

Unknown impact provisional; ordinal severities không cộng điểm; dedup incidents; author không tự independent acceptance; không fake bug-free hoặc agent quality leaderboard.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
