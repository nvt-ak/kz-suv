# KZ-02 — Discovery Herdr App/Core và capability matrix

- Trạng thái: in_progress; worker đã ACK m0-r1, giới hạn source/local-help discovery; authority-dependent probes chưa được mở, chưa runtime-accepted. Evidence: [M0 receipt](../docs/discovery/m0-launch-receipt.md).
- Milestone: M0.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §1.1; §3; §4.
- Dependencies: [KZ-01](01-m0-authority-contracts.md)
- GAP liên quan: G01,G02,G03,G05,G10,G12,G13,G15.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Thực hiện D01–D06 và D09–D12 theo bounded read-first procedure: selected endpoint, installed versions, hello/OpenRPC, subscription trước doc reads, machine-aware inventory, non-terminal/orphan/offline cases, observer/read effects, input race và event continuity. Không quét sockets/ports, dump env hoặc stop shared runtime.

## Deliverables

herdr-capability-matrix.md, herdr-runtime-map.md và capability evidence trong docs/discovery/; mode/read-write-control, version, limits và invalidation conditions theo §4.

## Acceptance

All discovery dimensions có evidence hoặc explicit unknown; source revisions không giả là installed runtime; control/recovery probes chỉ trên isolated owned targets được cấp quyền.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
