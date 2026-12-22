# KZ-21 — Durable DAG, bounded context và evidence acceptance

- Trạng thái: implemented candidate r1; scoped checks PASS, independent static Peer review completed; chưa Human accepted, chưa full provider-swap runtime accepted.
- Milestone: M6.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §8.2–8.3; §10; delegation.md.
- Dependencies: [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-20](20-m6-room-coordination.md)
- GAP liên quan: G16,G19.
- Scenario liên quan: T20,T21,T27,T28,T32.

## Phạm vi và công việc

Implement objective/scope/constraints/dependencies/artifacts/capabilities/retry contracts và DAG/checkpoints. Context relevance-filtered, bounded từ intent/inventory/ownership/policy/results. Review obligations source-backed, independent reviewer khi yêu cầu, accepting Lead actual identity, dissent/adjudication. Không hardcode roles theo task type.

## Deliverables

Workflow engine/context builder; revision acknowledgment và acceptance records.

## Acceptance

Turn ended/result received/artifact verified/technical accepted/Human accepted tách biệt; author không thay independent reviewer; standalone không bịa Peer/Lead acceptance; full provider swap acceptance chờ recovery contracts liên quan ở 19.

## Candidate evidence — r1 (2026-12-22)

- Candidate: working tree `master` at base `2583de159e8ba82f79e59b77a08ad4ef3dea66e3`; scope `runtime/src/persistence/workflow.ts`, integration in `journal.ts`/`migrations.ts`/`policy.ts`, scoped tests and migration fixture. Existing unrelated change to `tasks/19-m4b-provider-recovery.md` preserved. Authorized Main-checkout exception in verification policy applies.
- Durable task contracts, registered room, dependency edges, revision-specific acknowledgments, progress and acceptance records; context selection requires explicit task/repository relevance and enforces encoded byte/fact budgets. Capability + dependencies + acknowledgment + current review plan gate `ready`; no provider-name branch or control/launch route added.
- Evidence levels remain distinct: turn ended → result → artifact → technical acceptance → Human acceptance. Independent reviewer identity is checked against registered author; Lead identity, when named, is checked against actual plan. Standalone plan does not invent a Lead. Human acceptance requires separately recorded actor/scope/revision approval; no actual Human acceptance recorded. Review-plan change requires new revision and recorded authority. Failed review invalidates existing technical/Human acceptance and dependent DAG readiness.
- Checks executed after final code edit: `cd runtime && npm run typecheck` PASS; `npx vitest run test/workflow-engine.test.ts test/policy.test.ts test/rooms.test.ts test/migration-backup.test.ts` PASS (20 tests). Independent read-only Peer via Herdr terminal `t1z6` completed initial review and rereview. Fixes cover author binding, candidate/review invalidation, review-plan revision/authority, standalone acceptance, scoped context, backup retry, command-bound retry, reopening completed room on dissent and reacceptance after rework. Checks include bounded retry, standalone, dissent and room completion. Review evidence is not Human acceptance.
- Invalidation traverses both task DAG and room dependencies, invalidates descendant acceptance, and synchronizes blocked task/room lifecycle including archived rooms. Rework preserves invalidated evidence and permits fresh acceptance. Retry consumes one verified failed command, bound to canonical command task/revision, within declared budget; unresolved/uncertain execution cannot authorize retry. These are local durable gates, not permission to dispatch a replacement.
- Final targeted independent rereview: Peer reported “No remaining blockers found” for the last invalidation fixes, static/read-only; Peer did not independently execute checks. Main technical acceptance applies only to this local implementation/check scope, not live provider swap or Human acceptance. Review session `t1z6` ended and its owned pane `p51c2b48c18a1361c6b852283519b9dce` closed under the current Human cleanup instruction; subsequent Main-tab inventory retained only Main terminal `t1tb`.
- Limits: no live provider execution, swap/recovery proof (KZ-19), external dispatch or Human approval performed. In-memory `buildContext` consumes caller-provided facts; its source provenance/freshness must be established by callers, not inferred from text. Review-plan authority is a recorded approval, not inferred from the plan's evidence string. Changes to candidate, review verdict, brief revision, source policy, migration history or provider capability invalidate affected checks and require renewed evidence. Technical acceptance and Human acceptance remain separate decisions.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
