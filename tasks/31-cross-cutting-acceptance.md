# KZ-31 — Evidence receipts, scope acceptance và regression matrix

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M0–M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §1; §2 invariants; §11–§13; operating policy.
- Dependencies: [KZ-01](01-m0-authority-contracts.md)
- GAP liên quan: G01,G02,G03,G04,G05,G06,G07,G08,G09,G10,G11,G12,G13,G14,G15,G16,G17,G18,G19,G20,G21,G22,G23,G24.
- Scenario liên quan: T01,T02,T03,T04,T05,T06,T07,T08,T09,T10,T11,T12,T13,T14,T15,T16,T17,T18,T19,T20,T21,T22,T23,T24,T25,T26,T27,T28,T29,T30,T31,T32,T33,T34,T35,T36,T37,T38,T39,T40,T41,T42,T43.

## Phạm vi và công việc

Own coverage/acceptance register, không thay implementation ownership ở tasks 02–30. Mỗi task verify actual candidate và scoped behavior, caller tests khi output thay đổi, actual UI surface; độc lập Peer khi required và named Lead technical acceptance. Fault injection chỉ owned authorized isolated targets.

## Deliverables

Evidence receipts map từng GAP/scenario/invariant tới actual candidate/check/result/coverage; unresolved disagreements, pending/blocked và running jobs tách rõ.

## Acceptance

Không đóng GAP chỉ từ docs/worker claims; no false Completed hoặc duplicate execution; cleanup authority riêng. Không chạy whole suite khi có scoped checks; không claim tests chưa chạy.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
