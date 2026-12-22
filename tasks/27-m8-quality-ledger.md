# KZ-27 — Rejections, defects, deviations và severity adjudication

- Trạng thái: implemented candidate r1; scoped checks PASS; chưa independent Peer review, chưa runtime-accepted hoặc Human accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md)
- GAP liên quan: G20.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Implement four layers observation/attributed fact/assessment/projection với superseding history. Rejection decision khác finding count; deviations đối chiếu operative Human brief; defects verified requirement/invariant failure kể cả trước user impact. Observed impact/detection phase riêng, pre-existing/regression/escaped riêng.

## Deliverables

Quality findings/decisions với proposed/confirmed/disputed/dismissed/reopened và versioned S0–S4 rubric.

## Acceptance

Unknown impact provisional; ordinal severities không cộng điểm; dedup incidents; author không tự independent acceptance; không fake bug-free hoặc agent quality leaderboard.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` base `c33e21f`; `runtime/src/persistence/quality.ts` và integration `migrations.ts`, `journal.ts`, `runtime/test/quality.test.ts`. Main checkout exception trong verification policy áp dụng; không sửa scope peer khác.
- Durable observation/finding/decision records với supersession; projection tái tính từ current facts, incident/rejection dedup, unknown impact không gán severity, không suy ra bug-free/agent score. Legacy `quality_findings`/`assessment_decisions` giữ nguyên; candidate dùng `quality_cases`/`quality_assessments` vì legacy schema không chứa correction history.
- Checks thực chạy sau last code edit: `cd runtime && npm run typecheck` PASS; `npx vitest run test/quality.test.ts test/migration-backup.test.ts test/persistence-schema.test.ts` PASS (7/7). Coverage: repeated findings, incident/rejection dedup, disputed/dismissed, Human changed brief cause, pre-existing/escaped classification, unknown impact, corrections, migration backup và named Lead guard.
- Limits: chưa có provider observation collection/cross-surface read model hoặc live adjudication evidence; review obligations, actual author/Lead identities và Human brief operative timing cần xác minh theo workflow contract. Static/scoped tests không chứng minh runtime acceptance. Invalidate khi migration history, task identity/review contract, rubric hoặc provider evidence semantics đổi.
- Independent Peer review chưa thực hiện: phiên hiện tại không có Herdr-managed pane (`HERDR_ENV` unset) và không có `herdr-app` orchestration interface được expose; không tạo Peer giả hoặc đóng pane không xác minh ownership. Sau khi có interface, review candidate riêng và đóng chỉ các pane Peer liên quan đã xác minh.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
