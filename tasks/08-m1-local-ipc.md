# KZ-08 — UDS gateway và bounded protocol

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M1/M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §7; ADR-012.
- Dependencies: [KZ-05](05-m1-runtime-bootstrap.md), [KZ-06](06-m1-sqlite-journal.md), [KZ-07](07-m1-daemon-ownership.md)
- GAP liên quan: G09,G10,G14.
- Scenario liên quan: T24.

## Phạm vi và công việc

Implement daemon.sock với directory/socket permissions, client auth và protocol negotiation; đầy đủ message envelope/families §7. Bounded payload/queue, backpressure, local dedup, heartbeat/timeouts, resubscribe và snapshot/replay contracts.

## Deliverables

Authenticated local IPC API; documented version/bounds/errors và consumers contract.

## Acceptance

No ACK before commit; same-user UDS không sandbox; client không truy cập raw Core credentials; permission/protocol errors fail closed.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
