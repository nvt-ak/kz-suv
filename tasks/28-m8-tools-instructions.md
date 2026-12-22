# KZ-28 — Tool và instruction provenance projections

- Trạng thái: implemented candidate r1; scoped checks PASS; chưa independent Peer review hoặc runtime/Human accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.2; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-20](20-m6-room-coordination.md), [KZ-27](27-m8-quality-ledger.md)
- GAP liên quan: G24.
- Scenario liên quan: T40,T41,T42,T43.

## Phạm vi và công việc

Implement tool call/attempt/source identities/retries/times/outcomes; skill/rule ID/hash/source revision/scope/precedence và available/loaded/claimed/verified levels. Source trace thiếu coverage unknown; valid overrides không violation. Mediated timeout link actual §9 ledger; observed native timeout uncertain provenance/correlation có evidence, không fabricate pre-write attempts.

## Deliverables

Provenance capture/projections và evidence-linked compliance/effectiveness assessments.

## Acceptance

Analytics không retry; safety denial không agent fault; tool success và agent misinterpretation riêng; no raw sensitive payload default; no causal claims từ skill presence/correlation.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` base `b0b02fcc`; Main checkout exception trong verification policy; implementation `runtime/src/persistence/execution-provenance.ts`, migration/journal integration và `runtime/test/execution-provenance.test.ts`.
- T40–T43: append-only evidence records, corrected projections, tool call/attempt denominator và coverage; instruction exposure/claim/assessment tách biệt. No provider collection claimed: API records only explicitly supplied source evidence, not a synthetic complete provider trace. Mediated timeout requires actual command attempt row; native timeout requires correlation and remains uncertain. Analytics has no retry execution path.
- Checks after last code edit: `cd runtime && npm run typecheck` PASS; `npx vitest run test/execution-provenance.test.ts test/provenance-schema.test.ts test/quality.test.ts` PASS (7 tests, 3 files). Coverage: scoped persistence projections T40–T43, not live provider capture or runtime acceptance. Independent Peer review and named Lead adjudication pending; no runtime-accepted claim. Invalidate on plan/coverage revision, command-ledger identity change, provider trace capability revision, migration incompatibility or later code change.
- Herdr pane/session closure unavailable outside Herdr (`HERDR_ENV` unset); no external review session was created or controlled here. Do not conflate this with a completed independent review.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
