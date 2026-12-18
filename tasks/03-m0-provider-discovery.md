# KZ-03 — Discovery OMP, Claude, Codex: activation, usage và trace

- Trạng thái: in_progress; worker đã ACK m0-r1, quan sát mới nhất đang kiểm tra provider capability matrix; chưa technical/runtime-accepted. Evidence: [M0 receipt](../docs/discovery/m0-launch-receipt.md).
- Milestone: M0.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §4 D07–D09; §8; §10.1; §10.2.
- Dependencies: [KZ-01](01-m0-authority-contracts.md)
- GAP liên quan: G04,G06,G07,G13,G15,G20,G24.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Lập ba provider matrices riêng: detection, explicit attach/automatic registration, native session identity, ack, execution/approval observation, resume, cumulative/delta usage, pricing evidence, trace replay IDs và instruction visibility. Startup hooks/wrappers/extensions chỉ là candidates cho đến khi có source và bounded proof.

## Deliverables

docs/discovery/provider-capability-matrix.md; mỗi provider có activation/identity/recovery/usage/provenance evidence và scope limitations.

## Acceptance

Matrix complete khác functional accepted; không dùng OSC app/status làm native identity hoặc consent; không phụ thuộc native TSP proposals.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
