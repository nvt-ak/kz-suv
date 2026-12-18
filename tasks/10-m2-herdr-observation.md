# KZ-10 — Core, topology và OS observation adapters

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M2.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §3; §4; §5.3; §6.1.
- Dependencies: [KZ-02](02-m0-herdr-discovery.md), [KZ-08](08-m1-local-ipc.md), [KZ-09](09-m2-canonical-identity.md)
- GAP liên quan: G01,G02,G03,G08,G13.
- Scenario liên quan: T01,T02,T06,T14,T17.

## Phạm vi và công việc

Implement negotiated Core events/snapshots và read-only App document theo machine; version-aware opaque topology schema, OS process facts khi cần. Subscribe trước reads; remote reconnect/missed refetch docs và resync terminals. Không doc.set layout.

## Deliverables

Adapters với health/capability matrix, partial inventory và orphan/non-terminal projections.

## Acceptance

Terminal snapshot và App doc không giả atomic; topology failure không hạ healthy terminal facts; dependent controls bị gate khi target mapping stale.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
