# KZ-22 — Consistent backup, migration backup và restore barriers

- Trạng thái: implemented candidate r1; scoped tests PASS; independent Peer review requests changes; chưa technical/runtime/Human accepted.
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

## Candidate evidence — r1 (2026-12-22)

- Candidate: current `master` working tree, base `73daec2141e87e9cc168f4578506c98a471fcc8e`; Main-checkout exception under verification policy. Scope: `runtime/src/persistence/backup.ts`, migration/journal/ownership integration, restore tests and this task record.
- `Journal.backup(destination)` uses SQLite `VACUUM INTO` including committed WAL data and emits a checksum, schema version, journal position, timestamp and explicit `artifactsCoverage.included=false`. Migration backups use the same procedure. `restoreDatabase` requires a new offline destination and explicit verified old-dispatcher disposition, checks hash/integrity/manifest, installs a persistent recovery barrier, increments owner generation, clears owner/dispatch and room daemon bindings. Reopen cannot enable dispatch before `reconcileRestore` records post-snapshot authority/history evidence. Missing restored commands do not create resend authority.
- Checks after last code edit (before this evidence-only update): `cd runtime && npm run build` PASS; `npx vitest run test/backup-restore.test.ts test/migration-backup.test.ts test/ownership.test.ts test/recovery.test.ts` PASS (18 tests). Cases: snapshot preceding additional commit, old owner fence, unknown gap blocked, missing disposition, tampered snapshot, migration backup and owner contention. Storage guarantee is SQLite WAL + FULL synchronous and process-level checks only; no authorized OS/power-loss fault injection performed (T37 unproven).
- Limits: artifacts are explicitly excluded; external authoritative reconciliation is a trusted manual attestation, not independently verified against remote systems. Caller must actually fence old dispatchers before offline restore; a disposition string is not proof of fencing. No live old-dispatcher, grant/revocation or resource reconciliation was run; no full T36/T24 runtime acceptance or Human acceptance claimed. Restore of pre-owner-schema historical images is not verified. Any change to candidate, schema, snapshot, external authority, or dispatcher disposition invalidates corresponding acceptance evidence.
- Peer review/pane cleanup: no environment marker required (`hc-ochestrator/agent-lifecycle.md` §5). Caller terminal `t1tb` resolved to Main pane `pfd1f88cf53c2f8b9cfda15769c51812b` in tab `tb00ab18d65aefcc7bb14a00e7e2d5700e`. Read-only Peer launched via `herdr-app` into owned pane `p42fa61e31729cbf2dc63c985f5f0f44e` / terminal `t1zk`; handback inspected in app surface. Review verdict: **changes requested**. High: `restoreDatabase` accepts a caller-supplied disposition string without verifying that the old dispatcher is actually fenced, allowing a new owner despite overlap. Medium: migration backups from schemas predating daemon ownership cannot be restored by the current restore SQL. Static findings; neither is runtime fault proof. After handback, `herdr-app do pane.close --pane p42fa61e31729cbf2dc63c985f5f0f44e` returned `ok:true`; subsequent `ls` retained only Main `t1tb` in this tab. Do not claim Peer approval or task acceptance until findings are fixed and independently rereviewed.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
