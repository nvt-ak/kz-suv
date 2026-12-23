# KZ-25 — Usage/cost normalization và attribution

- Trạng thái: implemented candidate r2; scoped typecheck/tests PASS; chưa independent Peer/Lead hoặc runtime acceptance.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-20](20-m6-room-coordination.md)
- GAP liên quan: G20.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Normalize provider cumulative/delta/reset/replay và cache/reasoning overlap theo source contract; dedup native resume và parent/child aggregation. Multi-task session chỉ phân bổ có evidence, còn lại shared/unallocated. Billed cost tách estimate, pricing version/currency/effective model rõ.

## Deliverables

Usage observations/projections + correction/rebuild APIs và coverage-aware read model.

## Acceptance

Unknown khác zero; replay không double count; missing attribution không chia đều; estimate không giả invoice; không cam kết exact total khi thiếu bridge fields.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` at `8390ebe977276a7738899e0f3567d81c16a518de` plus uncommitted Main-checkout changes under the documented task-grant exception. Single Main writer for KZ-25 scope. Schema migration and immutable usage samples/corrections in `runtime/src/persistence/usage.ts`, `migrations.ts`; atomic read model in `journal.ts`; conditional Overview/Task detail in dashboard. This is not independent acceptance.
- `cd runtime && npm run build` PASS; `npx vitest run test/usage.test.ts test/web-gateway.test.ts test/migration-backup.test.ts test/provenance-schema.test.ts` PASS (4 files, 20 tests). Checks cover cumulative/delta transitions, reset epoch, replay and conflicting replay after correction, parent/child dedup, attribution versus shared, billed versus estimate, unknown counters/baselines, overlap and missing-source gaps, correction/rebuild, legacy unmigrated gap, migration backup and authenticated gateway projection with populated usage. Cost is accepted only on delta samples with known input/output counters; cumulative cost snapshots and cost on unknown usage are rejected at ingestion.
- Isolated Chrome headless smoke of built dashboard assets with an in-memory fixture containing task-attributed and shared usage returned `data-browser-check="PASS"` for the populated Task detail panel. This was not the actual localhost gateway or production bridge; it checks client rendering only.
- Limits at r1: no provider bridge emitted normalized samples through this API; no provider-specific fields/pricing contract validated for OMP, Claude or Codex. Existing `usage_observations` remain legacy/unmigrated, never silently folded into a total. Empty normalized source remains unavailable, populated source remains partial/unknown. No actual-browser check of populated usage against the authenticated localhost gateway or long-lived/live restore performed. KZ-24's earlier empty-DB browser evidence does not cover this candidate.
- Invalidation: migration/schema change, bridge field/semantics change, pricing revision or attribution evidence change, retained-source loss, projection/UI mutation, or provider native-resume change requires rechecking. Peer/Lead and Human acceptance remain pending. `HERDR_ENV` only gates the separate `herdr` CLI, not `herdr-app`; no KZ-25 Peer pane ownership or closure was established by that observation.

## Candidate evidence — r2 (2026-12-23)

- OMP native bridge emits normalized usage samples with task/execution attribution only when a signed usage frame carries the active, accepted dispatch attempt during its agent run. Samples outside that run remain shared/unallocated. Attribution records task ID, assignment ID, execution attempt ID, brief revision and attempt evidence. This is a scoped implementation candidate, not independent acceptance.
- TDD: focused native OMP attribution assertion failed before implementation; after the last edit `cd runtime && npm run typecheck` PASS and `./node_modules/.bin/vitest run test/omp.test.ts test/usage.test.ts test/web-gateway.test.ts` PASS (49 passed, 1 skipped). This rechecks the changed bridge field/attribution semantics identified by the r1 invalidation rule; it does not establish provider-native resume coverage.
- No live rerun against the changed bridge. Model and cost remain unknown without model/pricing evidence; older live usage samples were not reallocated. Peer/Lead and Human acceptance remain pending.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
