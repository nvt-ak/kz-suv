# KZ-22 — Consistent backup, migration backup và restore barriers

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M7.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §6.3; §7; M7.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-07](07-m1-daemon-ownership.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-15](15-m4a-recovery-foundation.md)
- GAP liên quan: G22,G23.
- Scenario liên quan: T24,T36,T37.

## Phạm vi và công việc

Implement SQLite-consistent snapshot + manifest schema/journal/time/artifact coverage; không copy riêng live WAL main DB. Restore vào recovery với fresh generation, invalidated dispatch bindings; reconcile grants/revocations/live executions/ownership và post-snapshot gap.

## Deliverables

Backup/restore procedures và owned isolated verification evidence; storage failure class limitations.

## Acceptance

Không resend vì restored ledger thiếu command; chưa reconcile authority/history giữ unknown/uncertain; không activate new owner khi old dispatcher disposition unresolved.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
