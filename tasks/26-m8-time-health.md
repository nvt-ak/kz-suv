# KZ-26 — Task intervals và health vector

- Trạng thái: implemented candidate r1; chưa independent Peer/Lead hoặc runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-15](15-m4a-recovery-foundation.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md)
- GAP liên quan: G20.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Implement elapsed/time-to-accept endpoints, interval union cho parallel task time, agent effort tổng riêng; execution/review/rework/blocked/approval/disconnected dimensions có overlap đúng. Health từ progress evidence/freshness/blockers/deadlines/ownership/uncertain/gates.

## Deliverables

Time/health projections có definitions, source timestamps và coverage.

## Acceptance

Parked terminology không thêm state mới: suspended/blocked thuộc elapsed, không tự active effort; wait không Human work time; disconnect không tự downtime; không deadline thì không overdue.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` at `6c8761f4d2f1850a859ba8e4ef30d13c7e5675ce` plus Main-checkout KZ-26 changes under the documented 2026-12-18 task-grant exception; single Main writer. SQLite migration, append-only superseding time/health facts, journal read model, authenticated read-only `/v1/tasks/:id/time-health` endpoint. No bridge ingestion or automatic provider capability is claimed.
- Definitions: ISO occurrence start/end and observed timestamp; closed observed interval union within dimension, task wall elapsed union (including blocked/suspended time when recorded), open elapsed bounded by projection asOf, distinct agent effort summed per assignment/execution after per-execution union. Concurrent dimensions remain overlapping, not additive. Approval wait does not represent Human effort; disconnected intervals remain unknown coverage, never inferred downtime; missing deadlines and missing dimension facts remain unknown, never zero/overdue. Time-to-technical/Human-accept requires current valid acceptance plan and elapsed origin; revision changes invalidate previous-revision projections. Health is a timestamped vector from explicit facts and retained progress/acceptance evidence, not a score or inferred activity.
- Checks: `cd runtime && npm run build && npx vitest run test/time-health.test.ts test/workflow-engine.test.ts test/web-gateway.test.ts test/migration-backup.test.ts test/backup-restore.test.ts` — initial run failed migration-backup downgrade fixture because new tables were not dropped; fixture corrected, rerun PASS (5 files, 17 tests). Final post-edit rerun PASS (5 files, 17 tests; build PASS).
- Coverage/limits: focused synthetic accounting scenarios (parallel overlap, replayed effort overlap, correction, disconnect, approval, missing deadline, invalid input, migration, backup). No live provider bridge evidence, complete source coverage, actual operator/peer acceptance, or proven clock synchrony; health dimensions with absent evidence remain null. No automatic start/stop interval ingestion, inferred task deadlines, or complete dashboard integration: read API is conditional on recorded evidence. Invalidate when source event identity/time semantics, review-plan revisions, schema, provider attribution, retention or source freshness changes; re-run scoped checks and independent review. No live control, fault injection, or external publication granted.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
