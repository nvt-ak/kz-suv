# kz-suv — Chief of Staff architecture and implementation plan

Trạng thái: revised proposed baseline; chưa phải implementation hoặc runtime acceptance.

Mục tiêu: kz-suv đại diện Human như một Chief of Staff trong Herdr, có workflow nhất quán khi dùng Claude, Codex hoặc OMP; giữ continuity và phản ánh trung thực trạng thái pane/session khi kết nối không ổn định.

## 1. Authority, phạm vi và bằng chứng

Plan này thay thế architecture proposal trước trong cùng file. [brief-gap.md](brief-gap.md) là GAP research đầu vào; các nhãn nguồn chung như “GitHub” trong brief đó không thay thế citation cụ thể hoặc kiểm thử runtime.

Plan không tự sửa operating policy tại [HC_OCHESTRATOR.md](../../HC_OCHESTRATOR.md), không cấp quyền launch worker, gửi input, restart Core/App, fault injection hoặc external publication. Core control integration là đề xuất kiến trúc cần giải quyết policy conflict trước implementation: operating policy hiện tại chọn `herdr-app` cho orchestration, còn upstream phân biệt App presentation với Core program operations.

### 1.1. Evidence baseline

Source revisions đã khảo sát:

- herdr-app: [`11ca88ff7f968cf7bb6503b9707893ebb7b53bef`](https://github.com/herdrdev/herdr-app/tree/11ca88ff7f968cf7bb6503b9707893ebb7b53bef).
- herdr-core: [`0a7e36a674b8c9eca175cfac48331ae3c1078768`](https://github.com/herdrdev/herdr-core/tree/0a7e36a674b8c9eca175cfac48331ae3c1078768).

Runtime read-only observations ngày 2026-12-17:

| Operation | Quan sát | Không chứng minh |
| --- | --- | --- |
| `herdr-app --version` | `0.1.21` | Binary build từ đúng source revision trên |
| `hc --version` | `0.1.23` | Running daemon có cùng version hoặc capability |
| `herdr-app commands` | Catalog commands/arguments trả về thành công | Mọi command thực thi an toàn |
| `herdr-app ls` | Có spaces/tabs và pane–terminal mappings | Inventory đầy đủ mọi loại pane/machine |
| `herdr-app status` | Caller khớp pane trong space kz-suv; app omp, working; errors rỗng | Native provider session identity, resume hoặc task completion |

Repository inspection chưa tìm thấy `package.json`, `src/` hoặc `docs/discovery/`; `scripts/` và `tests/` chỉ có `__pycache__` trong listing đã đọc. Chưa có bằng chứng daemon, journal hoặc adapters production được triển khai trong repository này. Không dùng cache còn lại làm implementation evidence.

### 1.2. Primary source map

| Ref | Nguồn | Contract được dùng |
| --- | --- | --- |
| S1 | [Core protocol](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md) | JSON-RPC, framed transport, events, documents, output flow control |
| S2 | [Core API methods](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api.rs) và [types](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs) | Capability surface, CoreInfo, send/read/attach contracts |
| S3 | [App layout](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs) và [mirror](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror.rs) | Pane tree, machine-owned shared document, screen-private view |
| S4 | [App Core connection](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/hc.rs) và [document synchronization](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror_sync.rs) | Framed hc connect, document refresh/CAS |
| S5 | [App public API](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/api/herdr.d.ts) và [App skill](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/SKILL.md) | Mod APIs, pane/terminal distinction, App command boundary |
| S6 | [App README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md) và [Core README](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md) | Keep, process survival, conditional OSC 7577 recovery |
| S7 | [Core security](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md) | Same-user execution authority, socket permissions, no per-client permission broker |
| S8 | [Core #653](https://github.com/herdrdev/herdr-core/issues/653), [#656](https://github.com/herdrdev/herdr-core/issues/656), [#669](https://github.com/herdrdev/herdr-core/issues/669), [App #2035](https://github.com/herdrdev/herdr-app/issues/2035) | Recovery/send reports và TSP proposals; không phải local reproductions |

Các issue S8 được quan sát open/Backlog trong khảo sát. Kiểm tra lại trước khi dựa vào trạng thái issue cho quyết định triển khai; không diễn giải issue thành lỗi tái hiện trên mọi version/provider.

## 2. Architecture baseline và invariants

| Quyết định | Proposed baseline |
| --- | --- |
| Integration | External, capability-first; không fork/modify Herdr |
| Scope | All configured workspaces/panes/machines; coverage phải được đo và công bố |
| Ownership | App sở hữu presentation/topology; Core và holders sở hữu terminal runtime |
| State authority | Hybrid, field-specific; không dùng global last-write-wins |
| Recovery | Maximum verified continuity, không cam kết không bao giờ disconnect |
| Autonomy | High trong grant/policy; uncertainty chặn dependent actions |
| Runtime | Persistent daemon + optional UI; Node.js 24.15.0, TypeScript |
| Persistence | SQLite WAL cho journal, projections, commands và workflow |
| Control | kz-suv UDS riêng; không nhầm với Core integration transport |

Invariants:

1. Không tạo terminal manager hoặc terminal thay thế cho pane hiện hữu.
2. Không đồng nhất Pane, Terminal, Process, ProviderSession và WorkflowExecution.
3. Disconnect không chứng minh termination; timeout không chứng minh worker ngừng ghi.
4. Không gửi lại command chưa rõ outcome; ledger không tự tạo exactly-once delivery.
5. Không mất event đã commit; không tuyên bố biết event chưa quan sát được.
6. UI/LLM/provider prompt không phải state authority của daemon.
7. Không suy luận idle, completed hoặc not-agent từ việc thiếu OSC/provider status.
8. Provider done chỉ là provider fact; task completion cần acceptance evidence.
9. Automatic discovery không tự cấp quyền adopt/dispatch vào mọi pane.
10. Không đánh dấu capability supported chỉ từ source/command tồn tại; cần bounded runtime proof.
11. Bảo toàn Human steering, independent Peer review và Lead technical acceptance theo operating policy.

### Proposed ADRs

| ADR | Quyết định |
| --- | --- |
| ADR-001 | External integration qua published interfaces |
| ADR-002 | Capability registry có version, evidence và limitations |
| ADR-003 | App/Core giữ presentation và terminal ownership |
| ADR-004 | Canonical projections với field provenance/freshness |
| ADR-005 | Durable journal + reconciliation; source seq khác journal seq |
| ADR-006 | SQLite WAL; event/projection cùng transaction |
| ADR-007 | Single-writer daemon + optional UI/control clients |
| ADR-008 | Recovery tách transport/terminal/provider/workflow |
| ADR-009 | Provider-independent activation và execution contracts |
| ADR-010 | Policy-governed autonomy, uncertain delivery không auto-retry |
| ADR-011 | Resource ownership với fencing; lease timeout không đủ để reassign writer |

ADRs trên là proposal, không phải capability acceptance hoặc Human approval cho runtime actions.

## 3. Integration architecture

```mermaid
flowchart TB
    App[Herdr App topology và presentation] --> Layout[Read-only Topology Adapter]
    Core[Herdr Core terminal runtime] --> CA[Core Adapter]
    Providers[Claude / Codex / OMP] --> PB[Provider Bridges]
    Layout --> State[Canonical State và SQLite Journal]
    CA --> State
    PB --> State
    State --> COS[Chief of Staff / Workflow Engine]
    COS --> Gate[Policy và Command Gateway]
    Gate --> PB
    Gate --> AC[App Control Adapter]
    Gate --> CA
    UI[UI / CLI / optional Mod] --> UDS[Local Control Gateway]
    UDS --> Gate
    State --> UDS
    AC --> App
```

Các control edges chỉ được bật sau capability validation và authority resolution.

| Adapter | Responsibility | Boundary |
| --- | --- | --- |
| Core | hello/OpenRPC, terminals, events, observer attach | S1/S2; preview generation/version phải negotiate |
| App topology | Read-only document `herdr-app` theo machine; pane tree projection | Opaque JSON đối với Core, schema theo App version; không tự doc.set |
| App control | UI/pane mutations qua App commands | Không trực tiếp overwrite layout document |
| OS | Process facts và identity verification khi cần | PID đơn lẻ không là session/run identity |
| Provider bridge | Activation, native session, execution acknowledgment, approval/resume evidence | Khả năng riêng từng provider; không giả định hooks tương đương |
| Optional Mod UI | Dashboard và Human steering | Không là daemon/state authority hoặc sandbox |

Core Unix socket và `hc connect` là transports được source xác nhận; App dùng framed `hc connect` (S1/S4). Chọn đường production sau kiểm chứng local, compatibility và policy; không tự thiết kế socket protocol riêng cho Herdr.

## 4. M0 — Discovery contract

### 4.1. Coverage

| ID | Khảo sát | Evidence cần thu |
| --- | --- | --- |
| D01 | Processes/lifecycle | App/Core/holder ownership và identity |
| D02 | Workspace | Space/Tab model, machine mapping, offline coverage |
| D03 | Pane | IDs, split tree, terminal/mod/context/agent blocks |
| D04 | Terminal | Address, incarnation, ownership, process mapping |
| D05 | Output | Observe attach, repaint/gap, read completeness và interaction effects |
| D06 | Input | Send semantics, run binding, acknowledgment và uncertainty |
| D07 | Session | Native identity, persistence và verified resume theo provider |
| D08 | Provider | Detection, registration và activation interfaces |
| D09 | Approval | Provider approval observation khác Human authorization |
| D10 | Events | Snapshot/seq/heartbeat/missed, document notifications |
| D11 | Recovery | Reconnect, reattach, old run/new run, workflow continuation |
| D12 | Configuration | Selected endpoint, versions, logs và runtime metadata; không thu secrets |

Capability status dùng thống nhất: `supported | partially_supported | unsupported | not_discovered | unsafe`.

Mỗi record có mode (`read | write | control`), adapter/version, source contract, local test evidence, tested runtime version, limitations và invalidation conditions. Tách source-supported claim khỏi local runtime verification. Read-only adapter được đăng ký mà không cần send capability.

### 4.2. Discovery outputs

Tạo khi thực hiện M0, không tạo giả kết quả để điền đủ deliverables:

1. `docs/discovery/herdr-capability-matrix.md`.
2. `docs/discovery/herdr-runtime-map.md`.
3. `docs/discovery/provider-capability-matrix.md`.
4. `docs/discovery/terminal-session-lifecycle.md`.
5. `docs/discovery/integration-decisions.md`.

Capability matrix phải nêu rõ full/partial inventory coverage. App ls thành công không đủ chốt non-terminal panes hoặc all-machines coverage.

### 4.3. Safe validation sequence

1. Reuse version/catalog evidence nếu chưa invalidated; bind intended window/machine theo lifecycle policy trước live inspection.
2. Giải quyết authority/policy cho read-only Core integration trước khi dùng trực tiếp.
3. Lấy live hello/OpenRPC; đối chiếu binary version với running Core contract.
4. Subscribe trước document reads; lấy terminal snapshot và `doc.get` trên từng machine trong scope.
5. Đối chiếu App inventory với topology và terminal records, giữ orphan terminals/non-terminal panes.
6. Chỉ kiểm thử reconnect/recovery/send trong isolated owned targets được Human cấp quyền; không stop/restart shared runtime.

Không dump toàn bộ config/env/terminal output hoặc quét mọi socket/port khi selected endpoint và tài liệu đã đủ xác định mục tiêu.

## 5. Canonical state và identity

### 5.1. Entities

- CoreInstance/Machine: stable upstream identity và reachability.
- Workspace/Space, Tab, Pane: topology; pane có thể không có terminal.
- TerminalSession: Core-owned record; links tới pane có thể thay đổi.
- ProcessObservation: process facts cùng identity evidence, không chỉ PID.
- ProviderSession: provider/native session identity nếu xác minh được.
- AgentExecution: một execution/run; không đồng nhất conversation/session.
- Workflow, Task, Review, Approval, ResourceOwnership, Command.

Identity phải phân biệt:

- kz-suv stable ID và upstream external ID.
- Stable Core ID, observed Core process lifetime và client connection epoch.
- Terminal identity/incarnation và provider run identity.
- Provider native session có thể được resume bởi process mới.

CoreInfo.id là ID lâu dài, không là boot ID (S2). Connection mới không chứng minh Core restart. Nếu không xác minh được lifetime/run, giữ unknown; không tự bịa generation authoritative.

### 5.2. State dimensions và freshness

Giữ các dimensions độc lập: lifecycle, connectivity, terminal runtime, process, agent và consistency. Không dùng một enum running/disconnected/completed.

Mỗi nhóm facts cần metadata:

- Source/adapter và source identity.
- Observed time; source occurrence time nếu có.
- Last verified time và verification method.
- Freshness: fresh, stale hoặc unknown.
- Source sequence/epoch nếu có.
- Evidence reference và observation gap liên quan.

Khi mất nguồn: giữ last verified facts như lịch sử, đánh stale/unknown cho current facts phụ thuộc nguồn; không trình bày snapshot cũ như hiện trạng chắc chắn. Nếu nguồn khác còn healthy, chỉ giữ confidence cho fields mà nguồn đó chứng minh.

### 5.3. Reconciliation

Normalize → validate source → deduplicate → resolve field authority → derive projection → commit event/projection → publish local change.

- App document quyết định topology; OS/Core chứng minh process/runtime facts theo contract; provider chứng minh session/execution facts; kz-suv quản lý workflow/policy.
- Source conflict được lưu và reconcile, không global last-write-wins.
- Terminal snapshot và App document không phải cross-source atomic snapshot. Track document version, refresh generation, coverage và reconciliation pending.
- Reconnect/missed/remote reconnect yêu cầu terminal resync và document refetch (S1).
- Partial/offline inventory không phải evidence pane/workspace bị đóng; chỉ confirmed authoritative removal mới thành closure.
- Recovery chưa reconcile đủ target thì không dispatch dependent action.

## 6. Event, output và persistence contracts

### 6.1. Event continuity

Core seq là source ordering trong lifetime được source quy định; journal sequence của kz-suv chỉ là local committed ordering. Không dùng journal seq để tái tạo thứ tự event chưa nhận trong disconnect.

Lưu source ID, source seq nếu có, connection epoch, observed lifetime evidence, event ID/dedup identity, observed_at, occurred_at nếu có, correlation và payload version. Không dedup chỉ bằng seq xuyên Core lifetimes.

Core event API được đọc không công bố per-event consumer ACK/replay cursor bền vững. “ACK sau persist” áp dụng kz-suv control protocol; không hứa upstream giữ/replay event đến khi SQLite commit.

### 6.2. Output collection

- Lifecycle subscription cho inventory toàn scope; attach có chọn lọc cho terminals cần phân tích.
- `observe: true` không chiếm input/resize capability; reattach theo lifecycle đã xác minh.
- Repaint thay backlog nghĩa là output không phải transcript lossless (S1).
- Lưu complete/how/why, gaps và context confidence; không suy luận conversation đầy đủ từ screen.
- `terminal.read` có thể dùng stitched scrolling (S2); không mặc định mọi read hoàn toàn thụ động. Validate permitted behavior trước context collection.
- SQLite giữ metadata/references; filesystem giữ diagnostic artifacts có retention/redaction. Không lưu raw output vô hạn hoặc secrets mặc định.

### 6.3. SQLite

Proposed database: `~/.local/share/kz-suv/kz-suv.db`.

WAL, foreign keys, busy timeout, versioned migrations, backup trước migration rủi ro. Event + projection + relevant ingestion cursor phải commit cùng transaction. Publish local event/ACK chỉ sau commit; crash trước commit không được báo durable.

Schema groups cần implement theo contract, không coi danh sách này là migration hoàn chỉnh:

| Group | Tables / data |
| --- | --- |
| Runtime | schema_migrations, machines/core_instances, adapter_health, connection_epochs |
| Topology | workspaces, tabs, panes, topology_versions và mapping history |
| Sessions | terminal_sessions, process_observations, provider_sessions, agent_executions |
| History | events, state_snapshots, observation_gaps, reconciliation_runs |
| Workflow | workflows, tasks, workflow_checkpoints, reviews, approvals |
| Control | commands, workflow_triggers, resource_ownership, daemon_ownership/fencing |

External IDs unique trong đúng machine/instance scope; PID không là primary session key. Journal event IDs và aggregate sequences unique. Command idempotency keys chỉ dedup local submission, không được diễn giải thành target-side exactly-once.

## 7. Local control và operational lifecycle

Một Local Control Gateway cho kz-suv, không socket mỗi pane:

```text
~/.local/share/kz-suv/
  kz-suv.db
  logs/
  artifacts/
  snapshots/
  runtime/
    daemon.sock
```

Runtime directory/socket hạn chế quyền; kiểm tra existing path permissions và client authorization. UDS cùng user không là sandbox chống malicious same-user processes (S7).

Protocol envelope có protocolVersion, messageId, source client/component, timestamp, correlationId và payload. Message families: hello, subscribe, snapshot.request/response, event.publish, command.submit/ack/result, heartbeat, reconcile.request.

Yêu cầu: bounded payload/queues, backpressure, protocol negotiation, authentication/authorization, heartbeat/timeouts cấu hình được, reconnect/subscription restoration, local dedup và replay/snapshot contract riêng của kz-suv.

Single-writer daemon ownership phải ngăn hai runtime cùng dispatch. Fencing/ownership checks ở command gateway và resource reassignment; cụ thể cơ chế persistence/locking phải được chọn và test trong M1/M3. Không giả định fencing nội bộ ngăn được agent bên ngoài tự ghi file.

Khảo sát service supervision trên macOS cho startup/login/crash recovery. Daemon process started không đồng nghĩa adapters healthy, state reconciled hoặc dispatch ready. UI đóng không dừng daemon; provider thay đổi không làm mất journal/grants/checkpoints.

## 8. Provider-independent activation và execution

Execution abstraction không tự giải quyết activation. Chưa xác minh Claude/Codex/OMP có hooks hoặc registration interfaces tương đương.

Phân biệt bốn cases: Human mở provider làm Chief of Staff; runtime dispatch worker; Human mở agent thủ công; provider restart/resume. Không tự adopt manual session chỉ vì phát hiện nó.

### 8.1. Activation contract

Discover → identify → register → authorize → acknowledge operative contract → activate.

Registration liên kết pane/terminal, provider, native session/run identity nếu có, role, workflow/task, operative revision và capability evidence. Authorization gắn với Human grant/scope, không lấy terminal status làm quyền.

Provider acknowledgment phải xác nhận đúng task/scope/revision; send success không là acknowledgment. Reconnect, revision/identity thay đổi phải revalidate phần bị ảnh hưởng; không mặc định activate lại cùng task.

Các bridges tiềm năng như startup instructions/hooks/extensions/wrappers chỉ là research candidates; không chọn route trước khi có provider-specific source và runtime proof. Không biến wrapper thành terminal manager thứ hai.

### 8.2. Execution contract

Task gồm objective, scope/resources, constraints, dependencies, artifacts, acceptance criteria, completion/report contract, required capabilities và bounded retry policy. Workflow engine dispatch theo capability, không branch provider name trong planning logic.

Adapter contract có initialize/discover/getCapabilities/healthCheck/dispose; observation/control methods optional theo capability. Health gồm initializing/healthy/degraded/unavailable, last successful observation/error và per-capability state.

Provider adapter phải chứng minh riêng: identity, acknowledgment, execution observation, approval observation, completion evidence và resume. OSC 7501 là reported status, không chứng minh native session hoặc task acceptance (S1).

## 9. Command reliability và recovery

### 9.1. Command ledger

Mỗi command ghi command_id, local idempotency key, target/machine/terminal, expected provider/run evidence, workflow/task/revision, payload hash, authorization, timestamps, delivery và execution states.

States: prepared, submitted, acknowledged, execution_observed, completed, failed, uncertain; delivery và execution là hai dimensions riêng.

Trước bất kỳ socket write nào mang side-effect command, daemon phải commit durable attempt marker trong ledger, gồm attempt_id, command_id, target/run evidence, payload hash và trạng thái unresolved. Persistence failure thì không write. Marker phải durable qua daemon crash; không đợi gửi xong mới ghi `submitted`.

Socket write và SQLite commit không atomic với nhau. `submitted` không chứng minh target đã nhận/thực thi; sau restart, mọi unresolved attempt không có outcome evidence phải chuyển `uncertain` và không auto-resend, kể cả khi crash xảy ra trước write hoặc trước khi kịp ghi `submitted`. Chỉ command chưa có attempt marker mới đủ điều kiện xét initial dispatch sau revalidation; không suy luận chưa gửi từ việc thiếu `submitted`.

S2 không cung cấp client idempotency key/expected-run compare-and-send trong SendParams đã khảo sát. S8 #656 là report race giữa check/send và giữa các lần chạy. Ledger không sửa race này. Approval chỉ chấp nhận authority/risk, không tạo atomic target binding.

Mất response sau send → uncertain; không auto-resend, không coi failed để retry. Chỉ tiếp tục khi có outcome evidence hoặc target-side dedup/identity mechanism được kiểm chứng. Workflow trigger ledger cũng phải chống snapshot/reconnect kích hoạt lại task cũ.

### 9.2. Recovery levels

| Level | Actions | Gate |
| --- | --- | --- |
| Transport | Reconnect, negotiate, resubscribe, snapshot/refetch | Không tự dispatch |
| Terminal/process | Verify survival/identity, observer reattach nếu hỗ trợ | Không kết luận provider session recovered |
| Provider | Verify native session/resume và run binding | Không dùng pane/keep như bằng chứng resume |
| Workflow | Restore checkpoint, validate context/ownership/uncertain commands | Policy + operative grant + acceptance obligations |

Recovery states: healthy, suspected, disconnected, reconnecting, reconciling, session_recovery, workflow_recovery, degraded, manual_required. Mỗi state kèm evidence/confidence theo domain.

Default policies:

- Automatic transport recovery và reconciliation khi capability verified.
- Không terminate unknown processes.
- Preserve existing terminal; create_replacement false.
- Resume provider chỉ khi capability và native session đã kiểm chứng.
- Retry/reassign policy-controlled, không duplicate execution.
- Replacement chỉ sau khi xác minh session cũ không thể tiếp tục và được policy/authority cho phép.

Keep/new shell, planned Core restart/process survival, OSC 7577 conditional restart và provider session resume là các kết quả khác nhau (S6/S8). Không dùng một cờ recovered cho cả chuỗi.

Resource lease timeout không chứng minh writer cũ đã dừng. Khi disconnect, không reassign overlapping writer chỉ vì hết lease; cần xác minh/quarantine/isolation theo policy. Preserve một accountable writer và dedicated verified task worktree cho code-changing assignments theo operating policy.

## 10. Chief of Staff workflow và autonomy

Deterministic runtime giữ state, commands, policy, persistence và recovery. AI engine đề xuất plan/decisions từ context chuẩn hóa; không tự sửa authority hoặc giả Human approval.

Pipeline: user intent → bounded context → task DAG → policy → assignment/acknowledgment → execution observation → independent review/verification → Lead technical acceptance → Human acceptance/publication khi yêu cầu.

Context builder lấy intent, repository/workspace, pane inventory, active executions/workflows, ownership, provider capabilities, previous results, operative grant/policy; relevance-filtered và bounded, không gửi toàn bộ output mọi pane cho LLM.

Tách provider turn ended, task result received, artifact verified, technical accepted và Human accepted. Không false-positive Completed từ OSC done hoặc idle.

| Action | Default policy |
| --- | --- |
| Metadata observation, bounded context | Automatic trong read scope |
| Adopt/manual pane, task dispatch | Có grant, verified target, activation và capability |
| Retry uncertain command | Không automatic |
| Kill/close destructive resources, overwrite/config changes | Reserved approval theo operating policy |
| Resource reassignment | Verify prior writer disposition và fencing |
| External publication/merge | Giữ Human approval requirements |

## 11. GAP register và implementation gates

| ID | GAP | Priority | Acceptance direction |
| --- | --- | --- | --- |
| G01 | Live Core contract chưa kiểm chứng | P0 | hello/OpenRPC/version/capability evidence |
| G02 | Full topology coverage chưa kiểm chứng | P0 | Machine-aware pane tree, non-terminal panes và orphans |
| G03 | Seq reset/missed/document gap | P0 | Journal + epochs/evidence + snapshot/refetch reconciliation |
| G04 | Terminal khác provider run/session | P0 | Verified identity model; unknown preserved |
| G05 | Send uncertainty và reported race | P0 | No auto-resend; capability-specific dispatch limits |
| G06 | Keep không bảo đảm resume | P0 | Per-provider session recovery proof |
| G07 | Activation/adoption contract thiếu | P0 | Grant/revision/ack before dispatch |
| G08 | Freshness và partial-source consistency | P0 | Stale/unknown per facts; no false closure/completion |
| G09 | Single daemon/trigger dedup/fencing | P0 | Concurrent startup và repeated recovery không dispatch trùng |
| G10 | Core same-user broad authority | P0 | Policy gateway, permissions, no false sandbox claims |
| G11 | Resource lease không chứng minh writer stopped | P0 | No conflicting reassignment after disconnect |
| G12 | Output không lossless/read có thể tương tác | P1 | Gap/complete metadata, permitted read behavior |
| G13 | OSC status coverage không đầy đủ | P1 | Provider bridge, missing status stays unknown |
| G14 | Service startup/recovery readiness | P1 | Supervision proof; startup khác ready |
| G15 | OMP native TSP proposals | P2 | Không phụ thuộc TSP; separate provider research |

## 12. Roadmap và exit criteria

| Milestone | Deliverable chạy được | Exit criteria |
| --- | --- | --- |
| M0 Discovery | Bounded probes + 5 discovery artifacts + ADR decisions | Contracts/authority rõ; inventory coverage, freshness/reconnect limits và provider activation options có evidence; unknowns explicit |
| M1 Runtime foundation | Daemon, SQLite WAL/migrations, UDS, logs, ownership, supervision choice | Restart giữ committed state; concurrent startup không có hai dispatch owners; started khác ready |
| M2 Observability | Core/topology/OS adapters, registries và reconciliation | Configured scope coverage được chứng minh; non-terminal/offline/orphan cases đúng; stale facts không giả hiện trạng |
| M3 Reliability | Journal/dedup/snapshots, gaps, command/trigger ledgers, durable pre-write attempt markers, backpressure/fencing | Marker commit trước mọi side-effect command socket write; restart chuyển unresolved attempts thành uncertain, không auto-resend; duplicate/reordered events và reconnect không corrupt projection hoặc dispatch lại; committed data survives |
| M4 Continuity | Recovery state machine, identity verification, provider-session registry | Transport/terminal/provider/workflow recovery tách biệt; uncertain commands chặn unsafe retry |
| M5 Provider bridges | Một provider end-to-end trước, sau đó hoàn tất OMP/Claude/Codex matrices và adapters theo capability | Mỗi provider có activation/ack/identity/resume evidence hoặc limitation/blocked status rõ; không silently thu hẹp mục tiêu ba providers |
| M6 Chief of Staff | Context builder, durable DAG, policy, ownership, review và acceptance engine | Verified multi-agent workflow; provider swap giữ grant/checkpoint; independent review không bị thay bằng author self-review |
| M7 Operations/UI | Dashboard/timeline/approval/recovery, backup/restore và authorized chaos tests | Actual UI thể hiện stale/unknown/uncertain; long-lived operation và restore được chứng minh |

Research provider activation phải bắt đầu từ M0; không đợi M5 mới phát hiện provider không hỗ trợ contract cần thiết. M5/M6 production không đi trước reliable state/command gates M2/M3. M4 provider resume phụ thuộc bridge capability evidence; không đánh dấu hoàn tất chỉ vì terminal hồi phục.

Các tracks độc lập (discovery, persistence contracts, daemon/UDS, provider research, recovery design) có thể song song sau shared contracts và Human delegation grant; không là quyền launch mặc định.

## 13. Verification và acceptance scenarios

Tests phải exercise behavior, scoped và isolated; fault injection chỉ trên owned targets được cấp quyền. Chưa có các kết quả kiểm thử dưới đây trong evidence baseline.

| ID | Scenario | Required invariant |
| --- | --- | --- |
| T01 | Pane opened | Topology mapping cập nhật đúng |
| T02 | Pane closed | Confirmed closure, không kill nhầm terminal/session |
| T03 | Process unexpected exit | Không suy luận workflow completed |
| T04 | Daemon crash trong ingestion | Event/projection atomic; committed history giữ nguyên |
| T05 | Socket disconnect trong command delivery | Outcome uncertain, không auto-resend |
| T06 | Core restart khi daemon sống | Lifetime/seq reconciliation và document refresh |
| T07 | Daemon restart khi Core sống | State restore không dispatch trùng |
| T08 | Duplicate events | Projection/trigger idempotent |
| T09 | Reordered events | Không regress authoritative facts |
| T10 | Provider không resume được | Explicit degraded/manual gate, không fake recovery |
| T11 | Resume đúng provider session | Verify native identity và context |
| T12 | Overlapping writer resources | Không concurrent conflicting assignment |
| T13 | Unknown process trong pane | Không adopt/send theo stale identity |
| T14 | Workspace/machine tạm unavailable | Không false closure |
| T15 | Provider rerun nhưng terminal ID không đổi | Old execution binding bị invalidated |
| T16 | Snapshot/reconnect lặp | Không activate/dispatch lại task cũ |
| T17 | Document refresh fail, terminal stream healthy | Topology stale, dependent actions gated |
| T18 | Hai daemon startup | Một dispatch owner; stale owner fenced |
| T19 | Lease expired, worker cũ còn chạy | Không reassign overlapping writer |
| T20 | Provider done nhưng artifact chưa đạt | Task chưa accepted/completed |
| T21 | Đổi Chief of Staff provider | Grants/checkpoints/uncertain commands giữ nguyên |
| T22 | Mod pane và orphan terminal | Không bỏ sót hoặc ép thành cùng entity |
| T23 | Observer repaint/partial read | Gap/complete và interaction constraints được giữ |
| T24 | Backup/restore và protocol/permission errors | Không mất committed state; fail closed control |
| T25 | Daemon crash sau command socket write, trước response và trước khi ghi submitted | Durable attempt marker tồn tại; restart chuyển attempt unresolved thành uncertain, không auto-resend hoặc duplicate dispatch |
| T26 | Attempt marker commit thất bại hoặc crash sau marker commit nhưng trước socket write | Commit failure không write; unresolved marker sau restart vẫn uncertain, không tự suy luận chưa gửi để resend |

Cross-cutting acceptance: không false-positive Completed; không duplicate execution do recovery/retry; không mất event đã commit. Không hứa exactly-once target execution nếu target API không hỗ trợ; giữ uncertain và chặn hành động là kết quả hợp lệ.

## 14. Stack và quyết định còn mở

Proposed stack: Node.js 24.15.0, TypeScript modular monolith, SQLite WAL, typed internal events, Zod validation, Pino logging, Vitest, custom durable DAG, optional UI độc lập. Chọn SQL migrations trực tiếp hoặc Drizzle sau persistence spike; chưa pin dependency chưa có manifest. Không thêm Temporal/Redis/NATS/Kafka khi chưa có nhu cầu chứng minh.

Các quyết định còn mở trước production:

1. Human-approved reconciliation giữa selected herdr-app policy và proposed Core adapter/control.
2. Live daemon version/endpoint/hello/OpenRPC và all-machines topology coverage.
3. Provider-specific activation, native identity, acknowledgment và resume routes cho cả ba providers.
4. Atomic target/run binding hoặc dispatch limitations trong Core version thực tế.
5. Single-writer/fencing implementation, service supervision và permission model.
6. UI integration route; không phụ thuộc native TSP proposals.

Next deliverable là M0 evidence package và implementation-ready contracts, không tiếp tục yêu cầu Human cung cấp dữ liệu tools có thể đọc an toàn. Mọi capability chưa test giữ not_discovered/partially_supported theo evidence; không đổi thành supported để vượt milestone.
