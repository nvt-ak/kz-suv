# KZ-12 — Durable attempts, uncertainty và trigger dedup

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §9.1; §6; §7.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-07](07-m1-daemon-ownership.md), [KZ-08](08-m1-local-ipc.md), [KZ-09](09-m2-canonical-identity.md)
- GAP liên quan: G05,G09.
- Scenario liên quan: T05,T16,T25,T26.

## Phạm vi và công việc

Implement command identity/target/run/revision/auth/hash; delivery/execution dimensions riêng. Durable pre-write marker trước side-effect socket write; local idempotency không target exactly-once. Trigger dedup chống repeated snapshots/reconnect.

## Deliverables

Command/attempt/trigger ledgers và outcome reconciliation; failure gates.

## Acceptance

Unresolved marker sau crash uncertain dù có thể crash trước write; không auto-resend; target-side dedup chỉ sử dụng khi verified.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
