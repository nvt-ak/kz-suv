# kz-suv — Task backlog

Breakdown của [architecture plan](../docs/plans/brief-orchestration.md), không phải grant implementation/delegation hoặc evidence đã hoàn thành. Trạng thái thực hiện được cập nhật dưới đây và trong từng task; tạo backlog không đồng nghĩa đã triển khai.

## Tiến độ hiện tại

| Tasks | Trạng thái | Evidence / giới hạn |
| --- | --- | --- |
| KZ-01 | documentation contract accepted | direct-tasks-r1: independent Peer t1tk PASS bounded, Lead Main t1t4 technical acceptance; local link check PASS. Human duyệt conditional Core integration/current-checkout exception; runtime control vẫn gated, không runtime acceptance. |
| KZ-02 | documentation discovery accepted | Peer t1tp PASS with minor findings; Main t1t4 sửa evidence/mode/status, scoped document validation PASS. Source/local-help baseline và explicit unknowns only; chưa runtime acceptance, không đóng GAP. |
| KZ-03 | documentation matrix accepted | Main t1t4 acceptance; Peer t1tp row follow-up PASS, disclosed display-elision limits. Three provider columns/axes with explicit unknowns; chưa functional/runtime accepted. |
| KZ-04 | specification documentation accepted | Peer t1tp PASS with U11/X2/G-F reconciliation, Main sửa required gates; scoped document checks PASS. Five discovery outputs complete; decisions/runtime proof remain explicitly gated. |
| KZ-05 | in_progress; supervision blocked | c7 frozen TDD remediation trong task worktree; Main typecheck/build và 70 affected/caller tests PASS. Independent Peer PASS scoped fixes/cleanup interval, có manifest limitation trong report; Main chấp nhận scoped evidence, chưa tích hợp. Diagnosis xác định trial user/501 khác ADR gui/$UID, không chứng minh nguyên nhân exit 5. Supervision chưa runtime PASS; ADR Proposed; chưa full-task acceptance. |
| KZ-06–12 | implemented, scoped | Xem evidence và giới hạn trong từng task; không suy ra live runtime acceptance. |
| KZ-13 | done, scoped | Independent Peer `t1vm` APPROVED; Main chấp nhận local policy/UDS. Integrated typecheck/build và 42 scoped tests PASS; không live Core acceptance. |
| KZ-14 | done, scoped | Peer `t1vr` xác nhận hai blocker đã đóng; Main chấp nhận tích hợp cục bộ. Build và 55 scoped tests PASS; không live runtime acceptance. |
| KZ-15 | done, scoped | `c2` sửa T17 qua Peer `t1w0` và Lead `t1tb`; sau tích hợp TypeScript build PASS, 29 test recovery/observation PASS. Chưa runtime acceptance. |
| KZ-16 | implemented, scoped | [Activation và dispatch cô lập](16-m5-omp-bridge.md#functional-acceptance-record) với OMP 19.8.2; 65 test dispatch/caller PASS. Live dispatch và recovery chưa được chấp nhận. |
| KZ-17 | candidate in_review | [Scoped OMP delivery](17-m5-claude-bridge.md) được acknowledged; Claude bridge có static candidate trong worktree, chưa independent Peer/Lead hoặc functional/runtime acceptance. |
| KZ-18 | blocked | [Codex discovery](18-m5-codex-bridge.md) chưa xác minh registration/ack theo revision; thiếu authority chạy probe cô lập, chưa functional acceptance. |
| KZ-19 | acceptance blocked | [Provider recovery assessment](19-m4b-provider-recovery.md) đã đối chiếu ba provider; thiếu native resume/context/run binding runtime proof. |
| KZ-20 | implemented, scoped | [Room coordination](20-m6-room-coordination.md) có candidate và scoped tests PASS; chưa live runtime acceptance. |
| KZ-21 | implemented, scoped | [Workflow/context review](21-m6-workflow-context-review.md) có scoped checks và static Peer review; chưa Human hoặc provider-swap runtime acceptance. |
| KZ-22 | in_review, changes requested | [Backup/restore](22-m7-backup-restore.md) có scoped tests PASS; independent Peer yêu cầu sửa, chưa technical/runtime/Human acceptance. |
| KZ-23–28 | implemented candidates, scoped | [Web gateway](23-m7-web-gateway.md), [models dashboard](24-m7-dashboard-available-models.md), [usage](25-m8-usage-cost.md), [health](26-m8-time-health.md), [quality](27-m8-quality-ledger.md), [provenance](28-m8-tools-instructions.md): scoped checks theo từng receipt; chưa đủ independent review/Lead hoặc runtime/Human acceptance, provider data coverage vẫn partial. |
| KZ-29 | partial implementation | [Audit/improvements](29-m8-audit-improvements.md) có candidate và scoped checks; chưa đủ acceptance hoặc independent Peer/Lead. |
| KZ-30 | implemented candidate, scoped | [Final dashboard](30-m8-dashboard-final.md) có scoped checks và isolated browser smoke; chưa independent Peer/Lead hoặc Human acceptance, provider-wide coverage chưa chứng minh. |
| KZ-31 | done, documentation scope | Independent Peer `t1vn` APPROVED; Main chấp nhận baseline register. Không đóng GAP hoặc chấp nhận runtime. |

Evidence launch/ACK: [M0 receipt](../docs/discovery/m0-launch-receipt.md). Đây là quan sát đã ghi nhận, không phải live status tự động.

### Quy tắc cập nhật trạng thái

- Main chịu trách nhiệm cập nhật tiến độ trong `tasks/README.md` và dòng `Trạng thái` của task tương ứng khi bắt đầu, bị chặn, gửi review hoặc hoàn tất. Workers báo kết quả về Main; không tự sửa trạng thái ngoài scope được giao.
- Dùng `planned`, `in_progress`, `blocked`, `in_review`, `done`. `blocked` phải ghi blocker; `in_review` nghĩa là candidate đã có nhưng chưa đủ acceptance.
- Chỉ đánh dấu `done` sau khi deliverables, checks sau lần sửa cuối và review/technical acceptance theo obligation đều có evidence. Worker báo xong, idle hoặc tests được lên kế hoạch không đủ để đánh dấu hoàn tất.
- Khi hoàn tất, ghi ngay trong task: deliverables thực tế, checks đã chạy và kết quả, evidence/candidate revision, người technical acceptance và giới hạn còn lại. Human acceptance/publication ghi riêng khi được yêu cầu; không suy ra từ `done`.

## Quy tắc dùng backlog

- Main plan là contract hiện hành; [COVERAGE.md](COVERAGE.md) giữ nguyên 24 GAPs, 43 scenarios, invariants và ADRs cùng owner mapping, kể cả accounting cases không có T-ID. Không bỏ phần nguồn chỉ vì task summary ngắn.
- M0–M8 là dependency graph, không phải sequential role pipeline. Chỉ block dependent work; mỗi provider có thể triển khai/verify độc lập khi prerequisite riêng ready. KZ-19 danh sách dependencies biểu diễn full-scope completion, không bắt cả ba providers ready trước khi làm một provider.
- M4a → M5 bridge tương ứng → M4b tương ứng; M6 full acceptance cần bridges/recovery liên quan. M7 chỉ available read models; M8 hoàn thiện toàn bộ mandatory surfaces. Thu evidence usage/provenance từ M2/M5, không đợi M8.
- KZ-31 là cross-cutting acceptance owner, bắt đầu từ M0; không có nghĩa chờ cuối mới verify. Mỗi implementation task phải có scoped executable checks và evidence sau last edit.
- Không tự đặt estimates, model assignments, technology choices chưa chốt, hoặc capability supported. Required authority, dedicated worktrees và independent review theo policy vẫn áp dụng.
- Proposed code/module paths không được bịa khi repo chưa có implementation structure: deliverables xác định behavior/contracts; concrete placement chốt trong KZ-04/05.

## Task index

| ID | Milestone | Task | Dependencies |
| --- | --- | --- | --- |
| KZ-01 | M0 | [Authority và implementation-ready contracts](01-m0-authority-contracts.md) | — |
| KZ-02 | M0 | [Discovery Herdr App/Core và capability matrix](02-m0-herdr-discovery.md) | 01 |
| KZ-03 | M0 | [Discovery OMP, Claude, Codex: activation, usage và trace](03-m0-provider-discovery.md) | 01 |
| KZ-04 | M0 | [Recovery risk register và specification package](04-m0-recovery-persistence-spec.md) | 01,02,03 |
| KZ-05 | M1 | [Daemon lifecycle, configuration và supervision](05-m1-runtime-bootstrap.md) | 04 |
| KZ-06 | M1/M3 | [SQLite schema, migrations và durable ingestion](06-m1-sqlite-journal.md) | 04,05 |
| KZ-07 | M1/M3 | [Single dispatch owner và fencing](07-m1-daemon-ownership.md) | 05,06 |
| KZ-08 | M1/M3 | [UDS gateway và bounded protocol](08-m1-local-ipc.md) | 05,06,07 |
| KZ-09 | M2 | [Canonical identity, freshness và registries](09-m2-canonical-identity.md) | 02,06 |
| KZ-10 | M2 | [Core, topology và OS observation adapters](10-m2-herdr-observation.md) | 02,08,09 |
| KZ-11 | M2 | [Bounded output observations và artifacts](11-m2-output-capture.md) | 02,06,09 |
| KZ-12 | M3 | [Durable attempts, uncertainty và trigger dedup](12-m3-command-ledger.md) | 06,07,08,09 |
| KZ-13 | M3 | [Policy gateway, approvals và final send fence](13-m3-policy-stop-revocation.md) | 01,07,08,12 |
| KZ-14 | M3/M6 | [Resource registry và verified execution workspaces](14-m3-resources-worktrees.md) | 07,09,13 |
| KZ-15 | M4a | [Transport/terminal recovery và workflow restore primitives](15-m4a-recovery-foundation.md) | 09,10,11,12,13,14 |
| KZ-16 | M5 | [OMP provider bridge](16-m5-omp-bridge.md) | 03,09,12,13 |
| KZ-17 | M5 | [Claude provider bridge](17-m5-claude-bridge.md) | 03,09,12,13 |
| KZ-18 | M5 | [Codex provider bridge](18-m5-codex-bridge.md) | 03,09,12,13 |
| KZ-19 | M4b | [Per-provider native resume acceptance](19-m4b-provider-recovery.md) | 15,16,17,18 |
| KZ-20 | M6 | [Task intake, logical rooms và multi-session coordination](20-m6-room-coordination.md) | 09,13,14,15 |
| KZ-21 | M6 | [Durable DAG, bounded context và evidence acceptance](21-m6-workflow-context-review.md) | 12,13,14,16,17,18,20 |
| KZ-22 | M7 | [Consistent backup, migration backup và restore barriers](22-m7-backup-restore.md) | 06,07,12,13,14,15 |
| KZ-23 | M7 | [Authenticated loopback web gateway và live read contract](23-m7-web-gateway.md) | 08,10,12,13,20,21 |
| KZ-24 | M7 | [Dashboard với available read models](24-m7-dashboard-available-models.md) | 22,23 |
| KZ-25 | M8 | [Usage/cost normalization và attribution](25-m8-usage-cost.md) | 06,16,17,18,20 |
| KZ-26 | M8 | [Task intervals và health vector](26-m8-time-health.md) | 06,15,20,21 |
| KZ-27 | M8 | [Rejections, defects, deviations và severity adjudication](27-m8-quality-ledger.md) | 06,20,21 |
| KZ-28 | M8 | [Tool và instruction provenance projections](28-m8-tools-instructions.md) | 06,16,17,18,20,27 |
| KZ-29 | M8 | [Audit timeline, cause analysis và effectiveness tracking](29-m8-audit-improvements.md) | 25,26,27,28 |
| KZ-30 | M8 | [Populate final accountability và provenance surfaces](30-m8-dashboard-final.md) | 24,25,26,27,28,29 |
| KZ-31 | M0–M8 | [Evidence receipts, scope acceptance và regression matrix](31-cross-cutting-acceptance.md) | 01 |

## Definition of done

Implementation candidate có source evidence, scoped executed checks, limitations/coverage và review/acceptance đúng obligation. Planned tests không phải tests passed; documented contract không đóng runtime GAP. Report completed/verified/pending/blocked riêng. Task completion không cấp quyền cleanup, publish hoặc merge.
