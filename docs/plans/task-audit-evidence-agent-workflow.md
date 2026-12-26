# Brief và kế hoạch: task audit evidence, MCP drill-down và agent workflow

Trạng thái: đã triển khai trong source; chưa phải capability đã phát hành hoặc runtime acceptance. Kết quả kiểm chứng và giới hạn client/deployment được ghi trong báo cáo bàn giao; không tự bật flag hoặc restart daemon.
Ngày lập: 2026-12-26.
Task dùng để khảo sát: `KZ-OMP-1798254181659`.

Tài liệu bổ sung cho [brief-orchestration.md](brief-orchestration.md), [session-workspace-model.md](session-workspace-model.md) và [SLP operating policy](../../HC_OCHESTRATOR.md). Không thay thế policy, cấp quyền điều khiển runtime, hoặc cho phép acceptance hồi tố.

## 1. Brief

### Mục tiêu Human

Cho phép reviewer và agents dùng kz-suv để trả lời có bằng chứng: task yêu cầu gì, execution nào thực hiện, thay đổi artifact nào, đã kiểm chứng đến đâu, đã được review/accept bởi authority nào, và phần nào vẫn chưa biết. Cung cấp workflow dễ tìm qua `AGENTS.md`/`CLAUDE.md` để agent tạo bằng chứng đúng ngay từ đầu.

### Kết quả cần giao

1. MCP audit có summary và structured drill-down đủ dùng cho review, không chỉ count và opaque reference.
2. Coverage và gap reasons phân biệt dữ liệu thiếu, dữ liệu chưa xuất, attribution thiếu và bằng chứng không đủ điều kiện kết luận.
3. Workflow liên kết task → revision → execution → candidate/artifact → checks → review/acceptance.
4. Một nguồn hướng dẫn agent, với entrypoint mỏng cho từng client, không nhân bản policy.
5. Báo cáo riêng cho task khảo sát: bằng chứng phục hồi được, giới hạn còn lại, assessment bổ sung và nguồn của từng kết luận.

### Tiêu chí thành công

- Reviewer tra được loại thao tác, kết quả, check attempts và trạng thái liên kết bằng công cụ read-only; không cần mở SQLite hoặc đoán từ session/timestamp.
- Không coi `checks: 0` là chưa từng chạy check; không coi check pass là acceptance.
- Không coi instruction source/hash là đã load hoặc tuân thủ.
- Agent mới tìm được workflow từ entrypoint và biết phân biệt setup, execution, verification, acceptance.
- Không làm lộ raw prompt, command arguments, tool output, instruction content, credentials hoặc actor identity qua MCP mặc định.
- Dữ liệu lịch sử không đủ chứng minh vẫn là `unknown`, không được làm đầy bằng suy đoán.

### Không nằm trong phạm vi

- Xây lại terminal manager, provider runtime hoặc audit engine song song.
- Bật unattended dispatch, restart daemon, thay credentials hoặc bật feature flag trên runtime đang chạy chỉ để hoàn thành plan.
- Thu raw transcript/command/output mặc định; tự động đọc nguồn ngoài quyền truy cập hiện có.
- Tạo quality score, quy trách nhiệm hoặc suy luận causal impact từ số lượng telemetry.
- Sửa mọi audit task lịch sử hoặc mở rộng toàn bộ dashboard trong cùng thay đổi.

## 2. Baseline và bằng chứng hiện có

Snapshot dưới đây lấy từ lần gọi MCP `get_task_evidence` cho task khảo sát trước khi lập plan; không phải số liệu cố định để test và không bảo đảm journal hiện tại không thay đổi.

| Nhóm | Kết quả quan sát | Giới hạn |
|---|---|---|
| Overall coverage | `partial` | Không phải quality verdict |
| Execution references | 2 `legacy_explicit`, 0 `continuation_bound` | Không chứng minh 2 admitted attempts |
| Unlinked evidence | 71 | Thiếu execution ID; không tự nối bằng thời gian |
| Observations | 71: session 1, usage 32, tool 37, turn-end 1 | Turn-end không chứng minh hoàn thành |
| Tool provenance | 37 call + 37 attempt | Không phải 74 tool executions |
| Rules/skills | 4 source records | Chưa chứng minh loaded/compliance |
| Decisions/checks/acceptance/quality/audit | Các section count 0, coverage `unknown` | Không được diễn giải thành không có hoạt động |
| Usage | 32 samples; reasoning thiếu, source partial | Estimate không phải billed cost |

### Code map đã kiểm tra

| Thành phần | Bằng chứng và vai trò |
|---|---|
| [MCP transport và schemas](../../runtime/src/mcp/audit.ts) | Bốn tool read-only; transport gọi authenticated `/v1/audit-query`; bounded result và redaction |
| [Audit query](../../runtime/src/persistence/audit-query.ts) | Kiểm tra task authority, revision và bounded cohorts; chưa có evidence detail resolver |
| [Task dossier](../../runtime/src/persistence/task-evidence.ts) | Counts/reference có giới hạn; empty = unknown; attribution theo ID tường minh |
| [Journal projections](../../runtime/src/persistence/journal.ts) | `auditQuery()` trả dossier; `ompTaskEvidence()` có brief, provenance, decisions, acceptance và usage giàu dữ liệu hơn |
| [Provenance projection](../../runtime/src/persistence/execution-provenance.ts) | Có audit summary, source/exposure/compliance và tool facts; cần rà allowlist trước khi tái sử dụng cho MCP |
| [Execution audit](../../runtime/src/persistence/execution-audit.ts) | Review signals về verification freshness, failures/recovery, loops/changes; không phải verdict |
| [Tool classifier](../../runtime/src/provider/tool-audit.ts) | Command/arguments giữ trong process; chỉ labels, paths và keyed hashes rời process |
| [OMP intake extension](../../runtime/src/provider/omp-intake-extension.ts) | Tool lifecycle, instruction discovery/load evidence và `/kz-suv-continue` |
| [Web gateway](../../runtime/src/web/gateway.ts) | Browser evidence route và continuation/approve/accept gates; không dùng browser session thay MCP operator authority |
| [README](../../README.md), [runtime CLI](../../runtime/docs/runtime-cli.md), [IPC](../../runtime/docs/local-ipc.md) | Setup hiện có nhưng chưa có agent workflow/MCP audit guide xuyên suốt |

Root và `runtime/` chưa có `AGENTS.md`/`CLAUDE.md` tại thời điểm khảo sát. Policy hiện nằm trong `HC_OCHESTRATOR.md` và `hc-ochestrator/`.

## 3. Invariants bắt buộc

1. Task ID, contract revision, provider session, execution binding, tool call/attempt và artifact identity là các identity khác nhau.
2. Không gán task/execution bằng trùng session, gần timestamp, tên task hoặc provider execution edge không có task binding.
3. Dữ liệu task-wide không tự coi là thuộc revision hiện hành. Phần revision/execution chưa biết phải hiện rõ.
4. Telemetry là observation, không cấp grant, ownership, dispatch hoặc acceptance.
5. Reference không phải capability token. Mọi drill-down phải kiểm tra task authority và membership ở phía server.
6. Không xuất nguyên projection giàu dữ liệu ra MCP nếu chưa có allowlist; không dựa vào redaction để bảo vệ các field tùy ý.
7. Check result, verification freshness, technical acceptance và Human acceptance phải tách biệt.
8. Source discovered, delivered, loaded và assessed không được gộp. Không có evidence chỉ được báo unknown.
9. Assessment mới phải ghi thời điểm và nguồn mới; không sửa observation lịch sử để trông như đã được xác minh từ trước.
10. Giữ độc lập Peer review và Lead acceptance; Supervisor không thay thế hai vai trò này.

## 4. Thiết kế đích

### 4.1. MCP summary và drill-down

Mở rộng theo contract có version; giữ semantic của các field đang tồn tại. Nếu đổi semantic/schema không tương thích, version rõ và migrate trực tiếp các caller/test liên quan, không giữ alias không cần thiết.

- Summary trả coverage/gaps theo năng lực: tool metadata, execution binding, check classification, instruction exposure, candidate/acceptance.
- Structured detail trả tool name/action/effect, safe targets, outcome/duration, check kind/result/scope/conclusiveness/background, risk labels và nguồn reference.
- Check attempts gồm pass/fail/unknown; summary passing checks hiện tại vẫn có ý nghĩa riêng, không đổi âm thầm thành tổng attempts.
- Drill-down có page size, cursor ổn định trong snapshot/revision đã chọn, exact counts và truncation/has-more rõ ràng. Page traversal không mất hoặc nhân đôi facts khi journal có dữ liệu mới.
- Unknown/missing/unauthorized reference không tiết lộ sự tồn tại của task khác. Không cho hash/reference tùy ý truy cập bảng hoặc raw row.
- Bounded task contract summary ưu tiên structured objective/criteria và artifact references. Không trả nguyên brief/prompt hoặc free text mặc định; nội dung nhạy cảm cần surface/quyền riêng có chủ đích.
- Tái sử dụng audit engine hiện có qua DTO allowlist chỉ sau khi qua regression gate P0.0; không copy toàn bộ `ompTaskEvidence()` vào MCP hoặc xuất verdict task-wide hiện tại làm kết luận scoped.
- Không tạo resolver khẳng định có raw command/output khi hệ thống chưa thu chúng.

Tên tool/field mới là quyết định thiết kế ở đầu P0, chưa phải API đang tồn tại. Chốt schema và tiêu chí privacy trước khi viết consumer.

### 4.2. Evidence graph cho workflow

Quan hệ mục tiêu: requirement/criterion → candidate/artifact → check/review → acceptance, cùng task/revision/execution scope.

Tận dụng workflow và candidate identity đã có trước khi thêm schema. Chỉ thêm field/table khi kiểm tra cho thấy chưa biểu diễn được quan hệ cần thiết. Migration phải giữ legacy evidence và trạng thái unknown, không sinh binding giả.

Verification trả hai lớp:

- Quan sát: check loại gì, kết quả gì, scope nào, chạy trước/sau lần sửa nào, foreground/background, conclusive hay không.
- Assessment: check có đủ cho criterion và candidate này hay không, ai có authority xác nhận, evidence và thời điểm assessment.

Scope path hoặc exit code không tự chứng minh check phù hợp về mặt chức năng.

### 4.3. Instruction evidence

- Source: xác định nguồn/version/hash đã phát hiện.
- Exposure: mức delivered/loaded chỉ khi có evidence tương ứng từ client/bridge.
- Application/compliance: assessment gắn source version, action, obligation và reviewer authority.
- Không gán loaded chỉ vì file có tên `AGENTS.md`; không coi claim của agent là independent review.
- Adapter include/import của từng client cần được xác minh; nếu không quan sát được include expansion thì coverage phải phản ánh giới hạn đó.

## 5. Kế hoạch triển khai chi tiết

### P0 — MCP evidence đủ dùng cho review

**P0.0 — Sửa và khóa regression của audit engine trước khi tái sử dụng**

Baseline code đã xác nhận hai rủi ro: `resultOf()` dùng truthiness của `audit.exitCode`, nên conclusive check thiếu exit code bị coi là pass; `executionProvenance.project(task)` truyền calls/attempts toàn task vào `auditExecution()` mà chưa partition theo revision/execution.

- Check chỉ được pass khi có explicit `exitCode === 0`, outcome phù hợp, conclusive và đã kết thúc foreground. Thiếu exit code phải là unknown; nonzero hoặc failure outcome phải là fail, không bị success outcome ghi đè.
- Partition assessment theo cặp identity tường minh `(brief revision, execution)` trước khi tính verification freshness và failure/recovery. Chỉ ghép attempts vào call có quan hệ và scope tương thích; không để check hoặc success ở partition khác xác nhận edit/recover failure.
- Calls thiếu revision hoặc execution đưa vào nhóm unlinked riêng, kèm count/reference và giới hạn assessment. Không gộp tất cả null execution thành một execution giả hoặc dùng call unlinked để nâng verdict của execution đã liên kết.
- Task-wide chỉ được tổng hợp thống kê và các verdict scoped có nhãn; không tính một verdict freshness/recovery chung từ timeline trộn nhiều executions.
- Rà caller của `auditExecution()` và `project(task)` cùng consumer assertions; migrate mọi consumer bị ảnh hưởng, không chỉ MCP. Giữ raw observations nhưng không giữ verdict cũ sai làm fallback.
- Regression bắt buộc: conclusive check thiếu exit code; explicit zero; nonzero; failure outcome dù exit zero; uncertain/background; pass ở revision hoặc execution khác; edit/check cùng revision nhưng khác execution; failure/success khác partition; unlinked edit/check/success không làm execution khác verified/recovered; linked sequence cùng partition vẫn đánh giá đúng.

**Gate P0.0:** các regression trên và test files của engine/projection/callers liên quan green sau edit cuối. Đây là prerequisite bắt buộc trước khi xuất audit summary qua MCP; không phải chỉ thêm cảnh báo trong docs hoặc DTO.

**P0.1 — Chốt contract và gap taxonomy**

- Đối chiếu DTO hiện tại, browser projection và audit engine; liệt kê field được phép xuất.
- Chốt phân loại gap: không được capture, legacy metadata thiếu, thiếu attribution, chưa có projection, dữ liệu bị giới hạn, check không conclusive.
- Chỉ phát reason có dữ kiện hỗ trợ; nếu không phân biệt được thì dùng unknown, không đoán capture failure.
- Chốt reference resolver, revision scope, snapshot/cursor, compatibility và error contract.

**P0.2 — Summary và safe detail projection**

- Sửa `task-evidence.ts`, `audit-query.ts`, `journal.ts` và MCP schema/description theo contract.
- Tái sử dụng `execution-provenance.ts`/`execution-audit.ts`; không đổi review signal thành acceptance.
- Xuất check attempts riêng; phân biệt classification thiếu với không có passing check đủ điều kiện.
- Thêm contract/criteria summary và artifact references trong giới hạn privacy đã chốt.

**P0.3 — Regression và integration proof**

- Cập nhật tests bảo vệ authority, privacy, revision, legacy attribution, unknown semantics và bounded output.
- Test MCP initialize/list/call cùng schema mới; errors không lộ nội dung/task ngoài quyền.
- Smoke bằng task fixture; sau khi được phép triển khai mới smoke task thật bằng read-only MCP.

**Gate P0:** đủ thông tin để reviewer hiểu tool/check/gaps, pagination hoạt động, không lộ nội dung nhạy cảm, không tự tạo workflow authority.

### P1 — Workflow và agent entrypoints

**P1.1 — Hoàn thiện evidence linkage**

- Rà admission/continuation hiện có; kiểm tra feature gate và revision trước khi nhận lượt.
- Đảm bảo lượt admitted mới gắn execution ID cho observation/provenance/usage phù hợp; không yêu cầu legacy task tự biến thành admitted.
- Nối criterion/candidate/artifact/check bằng identity có thể xác minh; giữ evidence ở revision cũ khi revise.
- Kiểm tra revoke, supersede, stale candidate/check và retry sau telemetry pending; không gửi lại hành động có outcome uncertain.

**P1.2 — Hướng dẫn agent và setup**

Tạo các file trong phạm vi triển khai P1, không phải trạng thái hiện tại:

| File | Trách nhiệm |
|---|---|
| Root `AGENTS.md` | Entrypoint ngắn; policy bắt buộc, workflow link, identity/authority/evidence invariants và scoped verification |
| Root `CLAUDE.md` | Adapter mỏng nạp/tham chiếu `AGENTS.md` bằng cơ chế client thực sự hỗ trợ; không duplicate policy |
| `runtime/docs/agent-workflow.md` | Workflow xuyên suốt và recovery/blocked paths |
| README hiện có | Discovery link và setup/deployment pointer; không chép workflow dài |

Workflow phải bao gồm:

1. Preflight read-only: xác định repo, runtime/data directory, capability và policy; không in token.
2. Phân biệt setup một lần với công việc mỗi task. Build/restart/plugin-link/flag changes không tự chạy mỗi lượt.
3. Intake là ý định chưa xác minh; xác nhận brief/revision/criteria và authority trước hành động cần admission.
4. Dùng continuation đã triển khai khi capability bật; feature gate tắt thì báo blocked/capability unavailable, không tự bật.
5. Thực hiện và nhận telemetry qua extension; agent không dựng record giả để làm đầy dashboard.
6. Candidate/artifact rõ; chạy check phù hợp sau lần sửa cuối, chờ kết quả background; báo result và giới hạn.
7. Independent Peer review, Lead technical acceptance, Human reserved decisions theo SLP.
8. Trước kết luận dùng MCP evidence; missing = unknown; turn-end/check pass không phải acceptance.
9. Disconnect/restart/revise/revoke: kiểm tra binding và uncertainty trước tiếp tục; không tự replay side effects.
10. Setup MCP bằng executable/path/data-dir thực tế; credential provisioning theo tài liệu hiện có, không copy secrets vào config hướng dẫn.

Tài liệu setup phải nói rõ build chỉ tạo `dist`; daemon và extension đang chạy có thể vẫn dùng code cũ. Chỉ công bố quy trình reload/restart sau khi xác minh đúng cơ chế của client hiện dùng.

**P1.3 — Smoke workflow và instruction discovery**

- Xác minh client hỗ trợ cách load adapter; kiểm tra file discovery/hash và evidence exposure ở mức thực sự quan sát được.
- Chạy một task fixture từ intake đến review/acceptance với đúng authorities; kiểm tra gate tắt và revision đổi.
- Không dùng self-accept hoặc acceptance giả để làm demo green.

**Gate P1:** agent có entrypoint dùng được, task mới có linkage đúng, tài liệu không quảng cáo capability chưa triển khai/bật.

### P2 — Recovery task khảo sát

- Dùng safe detail projection kiểm kê 37 calls và metadata retained; xác định phần nào đã có nhưng MCP cũ chưa xuất.
- Kiểm tra nguồn local/connected được phép truy cập có explicit artifact/check correlation không; không fetch transcript bên ngoài hoặc đọc rộng session không liên quan.
- Phân loại mỗi gap: phục hồi từ retained evidence; assessment mới; hoặc không phục hồi được.
- Nếu cần chạy check mới, pin artifact hiện tại và ghi rõ kết quả chỉ chứng minh trạng thái tại thời điểm mới.
- Chỉ ghi supplementary assessment bằng route có authority; không sửa lịch sử, không backdate acceptance/binding.
- Giao report riêng: requirement coverage, operations/checks đã xác minh, acceptance status, attribution gaps và references.

**Gate P2:** mọi kết luận có nguồn; phần thiếu giữ unknown; không yêu cầu task lịch sử phải đạt đủ evidence như task mới.

## 6. Ma trận kiểm chứng

Chạy checks sau edit cuối của từng slice. Không chạy full suite nếu test scoped và caller tests đã bao phủ. New tests tập trung consumer-visible bugs và edge cases dưới đây.

| Nhóm | Cases bắt buộc | Nơi kiểm chứng ưu tiên |
|---|---|---|
| Scope/authority | Task không tồn tại, task ngoài quyền, ref sai task/revision, revoked authority; error không leak existence | `test/mcp-audit.test.ts` và audit-query tests hiện có |
| Attribution | Legacy explicit, unlinked event, session chung, timestamp gần nhau, execution ở revision khác | `test/task-evidence.test.ts`, continuation tests hiện có |
| Checks | Pass/fail/unknown; explicit exit zero mới pass; thiếu exit code, failure outcome dù exit zero, thiếu audit/scope, outside path, pipeline không conclusive, background chưa xong, check trước edit cuối | `test/task-evidence.test.ts`, `test/execution-audit.test.ts`, classifier tests hiện có |
| Assessment isolation | Cùng/khác revision và execution; failure/recovery không vượt partition; unlinked calls báo riêng, không nâng freshness/recovery; caller output không còn task-wide verdict sai | Engine/provenance projection tests và test files của callers bị ảnh hưởng |
| Privacy | Secrets/raw prompt/args/output/instruction/actor identity không xuất; target ngoài repo không lộ path gốc | MCP/projection tests với sentinel dữ liệu nhạy cảm |
| Pagination | Empty, đúng limit, vượt limit, nhiều pages, concurrent append, cursor sai scope | Projection/MCP tests; không mất/duplicate facts |
| Instructions | Source-only, loaded có evidence, hash/version đổi, thiếu include visibility, chưa assessment | Intake/provenance tests hiện có |
| Workflow | Gate tắt, pending telemetry, revoke, revision đổi, stale candidate/check, sai authority approve/accept | Continuation/workflow/gateway tests hiện có |
| Usage | Giữ attributed vs shared, correction/supersede, unknown reasoning và estimate/billed | Usage tests của caller bị ảnh hưởng |
| Agent docs | Links tồn tại, commands/flags khớp CLI, adapter được client load, không chứa token hoặc tự bật capability | Link/schema checks và smoke client đã chọn |

Static check: `cd runtime && npm run typecheck`. Khi thay behavior, chạy các test files liên quan và caller tests sau edit cuối; ghi rõ command/result. Khi thay dashboard surface mới phát sinh, bổ sung browser verification thực tế; không tự mở rộng UI trong plan này.

## 7. Phân công và dependencies

- **Lead:** chốt contract, privacy boundary, schema migration, integration và technical acceptance.
- **Implementation slice A — P0:** MCP/projection/DTO/tests; giữ một owner cho shared evidence contract.
- **Implementation slice B — P1.1:** continuation/candidate/check linkage; bắt đầu phần phụ thuộc sau khi contract P0.1 chốt. Không đồng thời sửa shared journal/projection nếu chưa chia file ownership.
- **Documentation slice — P1.2:** policy/entrypoints/workflow; có thể soạn cùng P0, chỉ hoàn tất command/examples sau contract và capability verification.
- **Independent Peer:** review privacy, authority, unknown semantics và regression evidence; không phải tác giả slice được review.
- **P2 owner:** audit read-only và supplementary assessment sau P0; không được giả định triển khai P1 sửa được lịch sử.

Thứ tự gate: P0.0 regression guard → P0.1 → P0.2/P0.3 → P1 integration và client smoke → P2 report. Việc soạn docs có thể song song nhưng không công bố API đề xuất thành API hiện hành.

## 8. Rollout và rollback

1. Hoàn tất scoped checks và independent review trên candidate.
2. Human/owner cho phép deployment trước build/restart trên runtime đang dùng. Không tự đổi operator credential hoặc feature gate.
3. Build runtime theo manifest; reload daemon/extension bằng quy trình đã kiểm chứng, giữ nguyên data directory và policy.
4. Smoke MCP read-only và một fixture được phép; kiểm tra authority/privacy và active capability/version.
5. Audit task khảo sát mà không mutate workflow; so sánh coverage theo nguồn, không kỳ vọng count bất biến.
6. Nếu lỗi, quay lại executable/config candidate trước bằng quy trình triển khai đã duyệt; không xóa journal hoặc downgrade schema không có migration an toàn. Thiết kế migration phải có recovery/backup phù hợp trước rollout.

## 9. Definition of Done

- [ ] P0.0 regression gate green: explicit exit zero, assessment theo revision+execution, unlinked calls riêng và affected callers được migrate.
- [ ] MCP contract và field allowlist được chốt; compatibility/version rõ.
- [ ] Structured tool/check/source detail có scope, paging và authority enforcement.
- [ ] Coverage/gap reasons không lẫn unknown với absence, không lẫn signal với verdict.
- [ ] Candidate/check/review/acceptance linkage được kiểm chứng cho lượt mới.
- [ ] Agent entrypoints cùng workflow docs dùng đúng capability, không duplicate policy.
- [ ] Tests edge cases và caller tests sau edit cuối green; ghi lại lệnh và kết quả trong delivery evidence.
- [ ] Independent Peer review hoàn tất, Lead technical acceptance riêng; Human acceptance theo quyền đã quy định.
- [ ] Deployment/reload smoke được phép và thực hiện; hoặc ghi rõ chưa triển khai, không claim live-ready.
- [ ] Report task `KZ-OMP-1798254181659` chỉ kết luận theo retained evidence; historical gaps còn lại giữ unknown.

## 10. Quyết định cần chốt trong implementation

- Detail tool riêng hay pagination trong tool hiện có: ưu tiên contract nhỏ, typed, bounded; chốt tại P0.1.
- Snapshot/cursor strategy phù hợp journal hiện có; không lấy timestamp làm authority hoặc identity.
- Structured criterion/artifact fields tái sử dụng được đến đâu; chỉ migration khi cần, không sinh data giả cho legacy tasks.
- Client load mechanism cho `CLAUDE.md`/`AGENTS.md` và giới hạn evidence discovery thực tế.
- Có nhu cầu artifact log có kiểm soát hay không: không nằm trong raw telemetry mặc định; nếu thêm phải có privacy/retention/access contract riêng.
