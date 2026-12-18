# KZ-02 — Discovery Herdr App/Core và capability matrix

- Trạng thái: documentation discovery technically accepted; runtime chưa accepted. Independent Peer `t1tp` (selected `kz/room-peer`, thinking high) PASS with minor findings cho source/local-help baseline; Lead Main `t1t4` chấp nhận với explicit unknowns đúng acceptance. Main chuẩn hóa mode/status, thêm per-record evidence/limits/invalidation pointers, ghi historical process observations và giữ unresolved `hc schema` authority caveat. Không live Core probe hoặc capability promotion. Local-link và matrix-enum checks ghi dưới đây; runtime limitations vẫn giữ trong discovery artifacts.
- Milestone: M0.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §1.1; §3; §4.
- Dependencies: [KZ-01](01-m0-authority-contracts.md)
- GAP liên quan: G01,G02,G03,G05,G10,G12,G13,G15.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Thực hiện D01–D06 và D09–D12 theo bounded read-first procedure: selected endpoint, installed versions, hello/OpenRPC, subscription trước doc reads, machine-aware inventory, non-terminal/orphan/offline cases, observer/read effects, input race và event continuity. Không quét sockets/ports, dump env hoặc stop shared runtime.

## Deliverables

herdr-capability-matrix.md, herdr-runtime-map.md và capability evidence trong docs/discovery/; mode/read-write-control, version, limits và invalidation conditions theo §4.

## Verification — direct-tasks-r1

Main chạy scoped Node validation sau lần sửa cuối: local Markdown targets tồn tại; 12 capability rows có đúng một mode và status hợp lệ, mỗi row có evidence-pointer record. Đây là document-contract validation, không runtime behavior test. Không code runtime được sửa; không giả RED/GREEN TDD cho documentation task. Peer PASS chỉ áp dụng documentation baseline, không đóng GAP hay grant control. Main là author các remediation và accepting Lead; Peer độc lập không implement.

## Acceptance

All discovery dimensions có evidence hoặc explicit unknown; source revisions không giả là installed runtime; control/recovery probes chỉ trên isolated owned targets được cấp quyền.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
