# KZ-04 — Recovery risk register và specification package

- Trạng thái: specification documentation technically accepted by Lead Main `t1t4`, recovery-r1; không runtime acceptance. Independent Peer `t1tp` PASS với required reconciliation U11/X2/G-F; Main sửa ba gates về conditional approval + capability validation/permission gateway/target binding. Peer disclosed display-elision limits cho F1–F9 và bounds rows; không thay runtime proof. Historical handoff bên dưới discovery artifacts không phải current manifest/authority; Main sole writer theo current-checkout exception.
- Milestone: M0.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §4.2; §6; §7; §9; §14.
- Dependencies: [KZ-01](01-m0-authority-contracts.md), [KZ-02](02-m0-herdr-discovery.md), [KZ-03](03-m0-provider-discovery.md)
- GAP liên quan: G03,G05,G06,G09,G11,G14,G21,G22,G23.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Tổng hợp discovery thành remaining outputs của §4.2: recovery risks và implementation-ready contracts. Định nghĩa failure classes, storage guarantees, locking/fencing, timeout/queue bounds, endpoint compatibility và security decisions; không fabricate probe results.

## Deliverables

Hoàn thiện `docs/discovery/terminal-session-lifecycle.md` và `docs/discovery/integration-decisions.md`, kết hợp ba artifacts của KZ-02/KZ-03 thành đủ 5 discovery outputs §4.2. Contracts gắn identity/event/command/ownership và unresolved authority decisions.

## Verification — recovery-r1

Scoped Node local-link và authority-gate validation sau lần sửa cuối cho năm discovery outputs cùng KZ-03/KZ-04/backlog: PASS. Giữ failure classes, owners/dependent gates, unknowns và proposed decisions; không GAP đóng, không runtime tests/probes/service changes. KZ-05 supervision và KZ-06 persistence decisions vẫn cần evidence riêng, không được coi documentation acceptance là permission bypass.

## Acceptance

Đọc nguyên §4.2 trước khi đặt tên output; mọi missing capability/decision có owner và dependent gate, không đánh dấu supported để vượt M0.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
