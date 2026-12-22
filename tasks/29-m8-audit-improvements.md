# KZ-29 — Audit timeline, cause analysis và effectiveness tracking

- Trạng thái: partial implementation candidate r1; scoped checks PASS; chưa đủ acceptance, chưa independent Peer/Lead hoặc runtime/Human accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1–10.2; M8.
- Dependencies: [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-28](28-m8-tools-instructions.md)
- GAP liên quan: G20,G24.
- Scenario liên quan: T43.

## Phạm vi và công việc

Implement audit triggers theo declared policy/Human request; timeline intent→brief→ack→candidate→checks→decisions→impact. Hypotheses/contributing causes/unknowns riêng; actions có owner/scope/success criterion và later verification. Cohort metrics có denominator/sample/complexity/model/review coverage.

## Deliverables

Audit cases, correction/action history và effectiveness evidence/pending status; access/redaction/retention.

## Acceptance

Không ép one root cause, không claim causal improvement khi thiếu evaluation, không tự sửa global instructions/skills/policy hoặc launch workers.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` at `3af87be93a7ea587503da290952ea74f200ad707` plus Main-checkout changes under the documented task-grant exception; single Main writer. `runtime/src/persistence/audit.ts` adds append-only case/timeline/analysis/action/verification records with corrections, active projection and retained history; migration and `Journal.audit` expose the ledger. No worker launch or policy mutation API.
- Checks after last code edit: `cd runtime && npm run typecheck` PASS; `npx vitest run test/audit.test.ts test/migration-backup.test.ts test/persistence-schema.test.ts test/execution-provenance.test.ts test/quality.test.ts` PASS (5 files, 13 tests); `npm run build` PASS. Covers requested trigger record, timeline correction, multiple contributing causes and unknowns, owner/scope/success criterion, pending/evaluated action, cohort denominator/sample and review/model/complexity, rejection of unsupported causal outcome, redaction, persistence and migration backup. No observed provider trace or full runtime integration proven.
- Coverage/limits: supplied evidence only; absence of provider visibility remains unknown. Case creation requires a declared policy reference and trigger evidence but does not independently authenticate Human request or enforce external policy authorization; operator-level access remains limited to existing journal owners, with no new web exposure. SQLite backup/retention inherits existing journal policy, not independently verified diagnostic retention/redaction of backup copies. No automatic audit trigger or cross-ledger timeline aggregation: records must be submitted explicitly; action verification is association only, not causal evaluation. These gaps prevent full task acceptance. Technical acceptance and runtime acceptance pending independent Peer and named Lead review of a pinned candidate. Invalidate checks on code/schema changes, changed provider ingestion, or retention policy changes.

## Independent Peer review — candidate r1 (2026-12-22)

- Main pinned `/tmp/kz29-candidate-r1.manifest` (SHA-256 `2d3b7a0bccc0a8a323c753b1b97d5629956762ab8001a99f8211d7c5e6246eec`) before launching read-only Peer via `herdr-app` in pane `pfc8796a5d74ea2226a160d7037b743fc` / terminal `t1zt`. Peer inspected changed paths and sources; no edits or tests by Peer. Peer could not independently verify manifest hashes with its read-only tool restriction. Main closed this verified task-owned Peer pane after verdict; Main pane preserved.
- Peer findings (static, unresolved): **High** `runtime/src/persistence/audit.ts` persisted identity columns from unredacted input and unrestricted free text without audit-specific access/retention enforcement; **High** active-case-only projection could claim observed coverage for incomplete timeline; **Medium** evaluated verification did not establish later cohort time; **Medium** trigger labels/policy string did not enforce declared policy or authenticate Human request. The latter was already identified as partial implementation, not accepted behavior.
- Lead disposition: findings retained as blockers against full KZ-29 acceptance. No remediation or re-review yet; checks above belong to r1 only. Independent review is not Lead technical acceptance or Human/runtime acceptance.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
