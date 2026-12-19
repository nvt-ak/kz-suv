# KZ-12 — Durable attempts, uncertainty và trigger dedup

- Trạng thái: **implemented — scoped library `ledger-r1`**, independent Peer **APPROVED**, Main/Lead accepted; **chưa live runtime-accepted**. Reviewer session đã kết thúc và pane đã đóng.
- Milestone: M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §9.1; §6; §7.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-07](07-m1-daemon-ownership.md), [KZ-08](08-m1-local-ipc.md), [KZ-09](09-m2-canonical-identity.md)
- GAP liên quan: G05,G09.
- Scenario liên quan: T05,T16,T25,T26.

## Phạm vi và công việc

Implement command identity/target/run/revision/auth/hash; delivery/execution dimensions riêng. Durable pre-write marker trước side-effect socket write; local idempotency không target exactly-once. Trigger dedup chống repeated snapshots/reconnect.

## Deliverables

Command/attempt/trigger ledgers và outcome reconciliation; failure gates.

## Implementation receipt — ledger-r1

Main là sole author và named accepting Lead theo current-checkout exception 2026-12-18. Base `b3dc6a29f925e97a175ff9b4d2502639e7f71739`, branch `master`, checkout sạch trước edit; không đổi worktree KZ-05. [Evidence đầy đủ](../docs/discovery/kz12-command-ledger.md), [consumer contract](../runtime/docs/command-ledger.md).

- `CommandLedger`: command identity/target/machine/Core/incarnation/provider/run/workflow/task/revision/authorization/hash; local dedup conflict gates; delivery và execution độc lập; outcome evidence và terminal conflict gates.
- Durable marker commit trước synchronous write initiation, no resend sau bất kỳ marker nào, recovery uncertain kể cả chưa write; daemon recovery trước mở IPC. Trigger task/revision/kind/semantic cause commit cùng command, dedup qua reopen/reconnect.
- Checks sau edit cuối: `npm run typecheck` PASS; build PASS; 7 focused files `commands`, `durable-boundaries`, `persistence`, `migration-backup`, `ownership`, `ipc`, `lifecycle`: **74/74 PASS**. T05/T16/T25/T26 có isolated boundary/reopen checks; không claim actual daemon kill, OS/power-loss hoặc live target acceptance.
- Independent Peer `t1vh` qua Herdr, candidate manifest `/tmp/kz12-review/ledger-r1.manifest`: **APPROVED**, `REVIEW_DONE`; Main xác minh manifest tất cả OK và chấp nhận scoped technical implementation. Screenshot `/tmp/kz12-review/verdict.png` và `/tmp/kz12-review/reviewer-progress.png`. Peer có nhận định hash “enforces exact payload bytes”; Lead giới hạn claim: helper tính SHA-256 nhưng trusted caller vẫn phải hash đúng bytes, callback chưa bị ràng buộc payload ở transport layer.
- Không chọn target-side dedup, không claim exactly-once hoặc sửa được check/send race. KZ-13 authority/revocation và KZ-22 restore gates vẫn độc lập; không enable live Core dispatch.
- Cleanup theo Human request: `pane.close` pane `pe8796979c058aed6aaf8d08194cf87a1` trả `ok:true`, kết thúc reviewer terminal/session `t1vh`. `herdr-app ls` xác nhận reviewer không còn, Main `t1tb` vẫn còn; không đóng tài nguyên khác.

Invalidation: đổi ledger/schema/send boundary/callers/build inputs phải recheck/review phần bị ảnh hưởng; route/provider/policy changes cần evidence riêng trước live acceptance.

## Acceptance

Unresolved marker sau crash uncertain dù có thể crash trước write; không auto-resend; target-side dedup chỉ sử dụng khi verified.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
