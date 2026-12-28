# KZ-30 — Populate final accountability và provenance surfaces

- Trạng thái: implemented candidate r1; scoped checks và isolated actual-browser smoke PASS; chưa independent Peer/Lead hoặc Human acceptance; provider-wide data coverage chưa được chứng minh.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) ADR-012; §10.1–10.2; M8.
- Dependencies: [KZ-24](24-m7-dashboard-available-models.md), [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-28](28-m8-tools-instructions.md), [KZ-29](29-m8-audit-improvements.md)
- GAP liên quan: G20,G24.
- Scenario liên quan: T23.

## Phạm vi và công việc

Populate Usage/performance, Quality/audit, Task detail Tools/instruction provenance và Overview usage/cost aggregates bằng retained evidence. Filters task/execution/provider/model, evidence drilldown, findings decisions/severity/audit actions và effectiveness coverage.

## Deliverables

Final six mandatory dashboard surfaces và actual-browser verification; available/unallocated/unknown/partial không đồng nhất.

## Acceptance

Không mock data để claim complete; thiếu provider data là limitation visible, không zero/compliance pass; pending effectiveness không fabricate success.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` at `bd1d2e6` plus Main-checkout KZ-30 changes under the documented task-grant exception; one Main writer. `runtime/src/persistence/journal.ts` projects retained usage samples, task time/health, quality, execution provenance and audit case/action history through authenticated snapshot; `runtime/src/web/dashboard.*` renders six read-only surfaces, task/execution/provider/model sample filters and evidence drilldown. The existing Overview usage aggregates remain coverage-qualified; no provider ingestion or causal effectiveness is inferred.
- Checks after final code edit: `cd runtime && npm run build` PASS; `npx vitest run test/web-gateway.test.ts test/usage.test.ts test/time-health.test.ts test/quality.test.ts test/execution-provenance.test.ts test/audit.test.ts` PASS (6 files, 28 tests); `node --check src/web/dashboard.js` PASS. Isolated Chromium headless against disposable loopback gateway/credential: authenticated navigation through Overview, Task detail, Usage & performance, Quality & audit, Live topology and Decisions & approvals PASS; empty-state unknown coverage rendered. Browser smoke did not validate populated production data or every responsive layout.
- Coverage/limits: snapshot accountability is bounded to 64 visible tasks, 128 audit cases and 256 current usage source samples, with truncation flag. Source completeness, provider bridge ingestion, model identification absent cost evidence, artifact/output projections and effectiveness cohorts remain partial/unknown; pending verification is not reported as success. Earlier KZ-29 partial implementation remains a dependency limit. No technical or Human acceptance claimed.
- Invalidation: source schema/projection or correction semantics, gateway auth, browser runtime, provider bridge capability, audit/quality obligations or post-candidate edits require scoped re-verification. Independent Peer review and named Lead acceptance remain open. This session has no Herdr-managed pane (`HERDR_ENV` unset), so no related peer-review sessions or panes were identified/closed; do not close unverified owners' resources.

## Correction — 2026-12-28

Rút lại suy luận trong receipt r1 rằng không có Herdr-managed pane vì `HERDR_ENV` unset. Biến này thuộc CLI `herdr` riêng biệt, không xác định binding hoặc capability của `herdr-app`. Binding của phiên lịch sử chưa được chứng minh bởi receipt đó; không suy ra có hoặc không có pane. Correction này không phải discovery live, cleanup hay independent review; Peer review và Lead acceptance vẫn pending.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
