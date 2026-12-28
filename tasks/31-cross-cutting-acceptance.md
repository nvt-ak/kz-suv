# KZ-31 — Evidence receipts, scope acceptance và regression matrix

- Trạng thái: **documentation register implemented (`delegated-r1`), reconciled with task receipts E13–E30 on 2026-12-22**. Independent Peer `t1vn` **APPROVED** and Main accepted the bounded baseline only; the current receipt delta has no fresh independent Peer/Lead verdict. No full-runtime or Human acceptance; no GAP closed. Baseline Peer session ended and pane closed after capturing `/tmp/kz31-peer-focused.png`. No additional KZ-31 Peer pane/session was launched for this reconciliation.
- Milestone: M0–M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §1; §2 invariants; §11–§13; operating policy.
- Dependencies: [KZ-01](01-m0-authority-contracts.md)
- GAP liên quan: G01,G02,G03,G04,G05,G06,G07,G08,G09,G10,G11,G12,G13,G14,G15,G16,G17,G18,G19,G20,G21,G22,G23,G24.
- Scenario liên quan: T01,T02,T03,T04,T05,T06,T07,T08,T09,T10,T11,T12,T13,T14,T15,T16,T17,T18,T19,T20,T21,T22,T23,T24,T25,T26,T27,T28,T29,T30,T31,T32,T33,T34,T35,T36,T37,T38,T39,T40,T41,T42,T43.

## Phạm vi và công việc

Own coverage/acceptance register, không thay implementation ownership ở tasks 02–30. Mỗi task verify actual candidate và scoped behavior, caller tests khi output thay đổi, actual UI surface; độc lập Peer khi required và named Lead technical acceptance. Fault injection chỉ owned authorized isolated targets.

## Deliverables

- [Acceptance and regression register](../docs/discovery/kz31-acceptance-register.md): G01–G24, T01–T43, 14 architecture invariants và §12 exit gates; links tới wording/owners, bằng chứng scoped và phần chưa kiểm chứng.
- [Candidate evidence index](../docs/discovery/kz31-evidence.md): actual candidates, executed checks/results, Peer/Lead dispositions, limits và invalidation. Historical PASS không phải integrated PASS khi candidate đổi.

## Handoff — delegated-r1

Accountable author: KZ-31 delegated Lead; Main là integration owner và accepting Lead, sẽ bố trí independent Peer. Base `c516f849326686456410a0303e10502593cab8cc`, branch `task/kz-31-acceptance`; writable scope chỉ task này và hai register documents. Không recursive delegation hay worker launches. [KZ-13](13-m3-policy-stop-revocation.md) đang triển khai độc lập; chưa có candidate/check/verdict được handback cho snapshot này.

Verification của handback chỉ gồm bounded standalone Node check: local links/anchors của ba files, source ID/owner reconciliation, coverage 24 GAP/43 scenarios/14 invariants, 10 milestone exits và 12 candidate records. Historical digest comparisons được ghi riêng trong evidence index; không chạy runtime tests hoặc live checks. Source/owner, authority, candidate hoặc combined-state changes invalidate phần bị ảnh hưởng; Main reverify actual integrated candidate trước acceptance.

## Receipt reconciliation — 2026-12-22

[Acceptance register](../docs/discovery/kz31-acceptance-register.md#current-receipt-reconciliation-2026-12-22) retains G01–G24, T01–T43, I01–I14 and §12 milestone exits while distinguishing baseline status from the post-baseline [E13–E30 evidence index](../docs/discovery/kz31-evidence.md#post-baseline-receipts-e13e30). The delta cites task-recorded candidate/check/verdict/limitations; it is **not** a newly executed integrated runtime check or a Peer/Lead acceptance of each changed task. In particular, KZ-22 Peer requests changes, KZ-17 Claude is static, KZ-18/19 are blocked and KZ-29 remains partial. Independent review for this new register delta is still open. `herdr-app ls` on this reconciliation showed only Main terminal `t1tb` in the `kz-suv` space, no related Peer pane; therefore there was no live KZ-31 Peer session/pane to end or close. The already-closed baseline Peer requires no further action. Do not close Main or unverified owners' resources. The separate `herdr` CLI was not used because `HERDR_ENV=1` was not present.

## Correction — 2026-12-28

Câu về `HERDR_ENV` trong receipt reconciliation chỉ nói tới CLI `herdr` riêng biệt; không đặt gate cho `herdr-app`. Evidence `herdr-app ls` đã ghi vẫn giữ nguyên phạm vi lịch sử, không trở thành binding hiện tại hoặc authority để launch/cleanup. Correction này không bổ sung kiểm tra live hay independent review.

## Acceptance

Không đóng GAP chỉ từ docs/worker claims; no false Completed hoặc duplicate execution; cleanup authority riêng. Không chạy whole suite khi có scoped checks; không claim tests chưa chạy.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
