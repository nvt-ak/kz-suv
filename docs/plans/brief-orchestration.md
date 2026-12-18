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
| Runtime | Persistent daemon + localhost web dashboard là giao diện vận hành chính; Node.js 24.15.0, TypeScript; daemon chạy độc lập browser |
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
12. Review obligation được khai báo trước khi làm; không thêm vai hoặc agent chỉ để lấp một vị trí. Không có nghĩa vụ độc lập thì ghi `standalone`, không giả Peer/Lead acceptance.
13. Supervisor là vòng portfolio, không phải chặng bắt buộc của từng task; Lead thường do coordinator đảm nhận, không tự tạo pane riêng.
14. Room cô lập state/authority/write scope của task, không phải sandbox và không thay thế quyền hạn Core.

### Proposed ADRs

| ADR | Quyết định |
| --- | --- |
| ADR-001 | External integration qua published interfaces |
| ADR-002 | Capability registry có version, evidence và limitations |
| ADR-003 | App/Core giữ presentation và terminal ownership |
| ADR-004 | Canonical projections với field provenance/freshness |
| ADR-005 | Durable journal + reconciliation; source seq khác journal seq |
| ADR-006 | SQLite WAL; event/projection cùng transaction |
| ADR-007 | Single-writer daemon; localhost web dashboard là primary operations client theo ADR-012; additional control clients optional |
| ADR-008 | Recovery tách transport/terminal/provider/workflow |
| ADR-009 | Provider-independent activation và execution contracts |
| ADR-010 | Policy-governed autonomy, uncertain delivery không auto-retry |
| ADR-011 | Resource ownership với fencing; lease timeout không đủ để reassign writer |

ADRs trên là proposal, trừ ADR-012 đã được Human chốt về hướng kiến trúc. Không ADR nào là capability acceptance hoặc cấp quyền runtime actions.

### ADR-012 — Localhost web dashboard (Human-approved direction)

Human đã chốt localhost web là giao diện vận hành chính của kz-suv; Herdr giữ execution/presentation surface và terminal ownership. Đây là quyết định kiến trúc, chưa phải implementation acceptance hoặc quyền launch, dispatch hay reserved actions. Daemon vẫn hoạt động khi browser đóng.

Dashboard truy cập authenticated local gateway của kz-suv, không truy cập raw Core socket hay provider credentials. UDS ở §7 là local IPC; browser dùng loopback HTTP/live-update endpoint do gateway cung cấp, không kết nối trực tiếp UDS. Web transport, framework, port và Human authentication mechanism còn cần implementation-ready contract; không giả chúng đã được chọn hoặc kiểm chứng.

Các surfaces sau đều bắt buộc trong dashboard hoàn chỉnh. M7 nghiệm thu các read models đã sẵn sàng từ milestones trước; M8 nghiệm thu populated usage/performance và quality/audit surfaces cùng usage/cost aggregates trên Overview theo §10.1. M7 không chứng minh toàn bộ dashboard hoàn tất. Trước M8, phần accounting/audit chưa có projection phải ghi rõ chưa khả dụng, không dùng mock data hoặc số 0 để giả hoàn thiện; source coverage thiếu sau M8 vẫn phải hiển thị unknown/partial.

| Surface | Nội dung |
| --- | --- |
| Overview | Tasks/rooms, freshness/coverage, blockers, pending approvals và usage/cost |
| Task detail | Human intent, brief revisions, assignments/dependencies, acceptance criteria, artifacts, timeline và Tools & instruction provenance theo §10.2 |
| Live topology | Herdr space/tab/pane ↔ terminal/provider execution ↔ task; offline/orphan/unmapped states rõ |
| Quality & audit | Rejections, findings và adjudication, defects/severity, audit cases, tool/skill/rule evidence và improvement effectiveness |
| Usage & performance | Tokens/cost, elapsed/rework/wait, task/execution/provider/model attribution và unallocated usage |
| Decisions & approvals | Exact action/target/scope/candidate revision, decision actor, validity và gate status |

Gateway cung cấp snapshot cùng cursor/version và bounded live updates; reconnect phải replay có giới hạn hoặc yêu cầu fresh snapshot/reconciliation khi cursor không còn hợp lệ. Browser không phải durable subscriber hoặc state authority; stream disconnect hiển thị stale/unknown thay vì false stopped/closed. Thiếu usage không hiển thị 0. Không tạo tab/folder/agent chỉ vì mở room trong dashboard.

Mọi mutation đi qua policy, verified target/ownership và command ledger; UI không bypass uncertain-command gate. Approval phải bind vào action/scope/revision và authenticated actor có authority; một nút bấm không tự chứng minh Human approval. Loopback bind mặc định không thay authentication: kiểm tra Host/Origin, chống CSRF cho mutations, bảo vệ session và không đưa credentials vào URL/logs. Không expose network ngoài loopback mặc định.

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
- Workflow, Task, Review, Approval, ResourceOwnership, Command, Room.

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

### 5.4. Room — đơn vị cô lập của task

Mỗi task được runtime đăng ký có một logical room: container về state, authority, write scope và communication. Trao đổi hội thoại chưa được đăng ký thành task không bắt buộc tạo room. Room có thể chỉ là record tối thiểu; tạo room không tự tạo folder, worktree, pane, agent, reviewer hoặc approval gate. Room không cô lập machine, user, network, secrets hoặc socket; cùng user vẫn có quyền như Core (S7).

| Chiều | Room cô lập | Ghi chú |
| --- | --- | --- |
| State | Có | Task record, journal slice, checkpoints, uncertain commands riêng |
| Authority | Có | Grant, brief revision, coordinator ownership riêng |
| Write scope | Có | Worktrees/resources riêng; không share writable folder |
| Communication | Có | Message cross-room phải tường minh và được ghi lại |
| Context | Một phần | Need-to-know, nhưng Human steering và dissent luôn hiển thị |
| Machine/user/network/secrets | Không | Room không phải security boundary |
| Herdr pane/tab | Không tương đương | Presentation mapping độc lập với cwd và ownership |

Room sống lâu hơn session: đóng pane coordinator không đóng room. Khi tạm ngưng điều phối, room dùng lifecycle `suspended`, có thể có zero attached sessions nhưng vẫn giữ resource ownership và approval đang chờ. Session attachment là dimension riêng, không tự quyết định lifecycle; không dùng thêm state `parked`.

Lifecycle: `created → active → (suspended | blocked) → active → completed → archived`. `blocked` phải giữ nguyên uncertain commands và ownership; không reset về sạch để chạy lại.

Resource ownership nằm trên registry chung, không nằm trong room: hai room cùng repository phải tranh chấp qua registry, nếu không sẽ có hai writer cùng worktree.

Room chỉ có một active dispatch coordinator; đây là ownership theo task, khác với single-writer daemon. Tên folder hoặc vị trí pane không tạo quyền và không chứng minh binding.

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

WAL, `synchronous=FULL` trên mọi writer connection, foreign keys, busy timeout, versioned migrations, backup trước migration rủi ro. Event + projection + relevant ingestion cursor phải commit cùng transaction. Publish local event/ACK chỉ sau commit; crash trước commit không được báo durable. Không cho dispatch nếu không xác minh được required durability settings.

Durability contract phân biệt transaction atomicity, daemon-process crash và OS crash/power loss. Cam kết giữ committed events/attempt markers áp dụng cho process crash và OS/power failure khi filesystem/storage thực hiện đúng SQLite sync guarantees; không bảo đảm trước media failure, storage không tuân thủ sync hoặc restore về backup cũ. WAL tự nó không chứng minh durability. Process-crash checks và authorized isolated OS/power-failure validation phải có evidence riêng; chưa kiểm chứng failure class nào thì không tuyên bố class đó đã được nghiệm thu.

Backup dùng SQLite-consistent snapshot cùng manifest về schema, journal position, artifacts coverage và thời điểm backup; không copy riêng main DB đang ở WAL mode. Restore có thể mất lịch sử sau snapshot, khác restart DB hiện tại: invariant giữ committed events không có nghĩa backup cũ chứa commits mới. Trước mở dispatch sau restore, gateway vào recovery mode với ownership generation mới, vô hiệu hóa restored dispatch bindings và giữ coverage gap từ snapshot đến nguồn authoritative đã đối soát. Reconcile live executions, grants/revocations, ownership và commands; command thiếu trong backup không phải evidence chưa gửi. Không cấp lại overlapping resources hoặc replay task chỉ từ restored ledger. Khi không xác minh được khoảng mất lịch sử, giữ unknown/uncertain và chặn dependent actions; không bịa lại events. Restore phải quiesce/fence verified owned dispatchers; nếu không xác minh được quyền và disposition của dispatcher khác thì không kích hoạt dispatch owner mới.

Schema groups cần implement theo contract, không coi danh sách này là migration hoàn chỉnh:

| Group | Tables / data |
| --- | --- |
| Runtime | schema_migrations, machines/core_instances, adapter_health, connection_epochs |
| Topology | workspaces, tabs, panes, topology_versions và mapping history |
| Sessions | terminal_sessions, process_observations, provider_sessions, agent_executions |
| History | events, state_snapshots, observation_gaps, reconciliation_runs |
| Workflow | workflows, tasks, workflow_checkpoints, reviews, approvals |
| Rooms | rooms, room_members, room_resources, room_dependencies |
| Accountability | usage_observations, task_intervals, quality_findings, assessment_decisions, audit_cases, improvement_actions |
| Execution provenance | tool_calls, tool_attempts, instruction_sources, instruction_exposures, instruction_application_claims, compliance_assessments, effectiveness_assessments |
| Control | commands, workflow_triggers, resource_ownership, daemon_ownership/fencing |

`room_members.actual_identity` ghi danh tính thật đã quan sát, không ghi nhãn vai. `room_resources` giữ ownership_mode, lease và fence_token; `room_dependencies` phân biệt integration, review và handoff.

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

### 8.3. Room, review obligation và approvals — ba quyết định độc lập

Không dùng tier T0–T4 theo loại task để tự sinh vai hoặc quyền. Loại task/rủi ro là đầu vào đánh giá, không tự tạo nghĩa vụ độc lập hoặc Human approval.

| Quyết định | Nguồn quyết định | Record / gate |
| --- | --- | --- |
| Đăng ký task và room | Task intake/continuation contract ở §5.4 | Mỗi registered task một logical room; conversation-only không cần room |
| Review obligation | Applicable project/skill/policy requirements; nếu không quy định thì Lead ghi kế hoạch tương xứng | Review plan, source, candidate, required independence, actual reviewer/acceptor khi áp dụng |
| Approval / reserved action | Human grant và applicable authority policy cho hành động cụ thể | Action-scoped approval, scope/revision và validity; review pass không cấp quyền hành động |

Trước dispatch, persist review plan và provenance. Runtime kiểm tra các obligations đã khai báo và không cho bỏ gate; nếu requirements mơ hồ hoặc mâu thuẫn thì chặn phần phụ thuộc để làm rõ, không để LLM tự miễn nghĩa vụ hoặc bịa rule theo task type. Đổi plan/obligation là revision có lý do và authority phù hợp.

Quy tắc áp dụng:

1. Code một repo không tự bắt buộc reviewer mới; documentation-only không tự miễn review độc lập nếu project/skill yêu cầu.
2. Security/migration không tự đòi nhiều authors hoặc integration owner. Publish/merge cần approval theo authority policy, độc lập với số agents và review plan.
3. Không tạo agent để lấp vai. Standalone phải được ghi đúng; không tuyên bố Peer/Lead acceptance không tồn tại. Lead có thể là coordinator hiện hữu, không cần một pane riêng.
4. Khi review độc lập được yêu cầu, author không tự cấp independence; Supervisor judgment không thay thế reviewer; model khác không chứng minh independence.
5. Supervisor chạy theo nhịp portfolio hoặc trigger drift/xung đột ưu tiên, không phải một hop của mọi task. Chỉ tách Lead/integration owner khi có trách nhiệm phối hợp thực sự.

## 9. Command reliability và recovery

### 9.1. Command ledger

Mỗi command ghi command_id, local idempotency key, target/machine/terminal, expected provider/run evidence, workflow/task/revision, payload hash, authorization, timestamps, delivery và execution states.

States: prepared, submitted, acknowledged, execution_observed, completed, failed, uncertain; delivery và execution là hai dimensions riêng.

Trước bất kỳ socket write nào mang side-effect command, daemon phải commit durable attempt marker trong ledger, gồm attempt_id, command_id, target/run evidence, payload hash và trạng thái unresolved. Persistence failure thì không write. Marker phải durable qua daemon crash; không đợi gửi xong mới ghi `submitted`.

Socket write và SQLite commit không atomic với nhau. `submitted` không chứng minh target đã nhận/thực thi; sau restart, mọi unresolved attempt không có outcome evidence phải chuyển `uncertain` và không auto-resend, kể cả khi crash xảy ra trước write hoặc trước khi kịp ghi `submitted`. Chỉ command chưa có attempt marker mới đủ điều kiện xét initial dispatch sau revalidation; không suy luận chưa gửi từ việc thiếu `submitted`.

S2 không cung cấp client idempotency key/expected-run compare-and-send trong SendParams đã khảo sát. S8 #656 là report race giữa check/send và giữa các lần chạy. Ledger không sửa race này. Approval chỉ chấp nhận authority/risk, không tạo atomic target binding.

Mất response sau send → uncertain; không auto-resend, không coi failed để retry. Chỉ tiếp tục khi có outcome evidence hoặc target-side dedup/identity mechanism được kiểm chứng. Workflow trigger ledger cũng phải chống snapshot/reconnect kích hoạt lại task cũ.

### 9.1.1. Human stop và authority revocation

Authenticated Human stop/revocation được persist cùng grant revision và affected task/resource scope. Runtime serialize revocation với cả dispatch admission và final send boundary: thao tác revalidate operative authority và bắt đầu actual socket write phải nằm trong cùng serialized boundary với revocation, không có asynchronous queue/handoff chưa được kiểm tra lại giữa check và write. Durable attempt marker phải commit trước boundary này; marker commit hoặc admission không cấp quyền gửi bất chấp revocation về sau.

Command queued chưa admitted bị cancel/invalidate; admission sau revocation bị từ chối. Nếu revocation thắng final send boundary sau marker commit nhưng trước socket write, attempt được xác minh chưa write phải bị chặn, ghi known-unsent/cancelled disposition và không write dưới revoked authority. Nếu write đã bắt đầu trước revocation thì không giả có thể thu hồi bytes đã gửi: giữ delivery/outcome evidence và reconcile. Crash hoặc thiếu evidence khiến không phân biệt được đã write hay chưa thì giữ uncertain, không auto-resend; marker tồn tại đơn thuần không chứng minh known-unsent. Persistence failure không được bỏ fence hoặc cấp lại authority.

Tách `stop_requested`, `dispatch_fenced` và `worker_confirmed_stopped`; acknowledgment nhận stop không chứng minh worker đã dừng. Gửi stop/interrupt chỉ qua verified capability và applicable authority trên đúng target; không kill rộng hoặc tự cấp quyền destructive action. Worker disconnected/không hỗ trợ stop giữ stop pending và unknown execution disposition; không reassign overlapping writes. Human nhìn được affected scope, thời điểm stop, fences, pending workers và unresolved attempts. Tiếp tục chỉ sau operative authority mới, ownership reconciliation và required acknowledgment; reconnect không tự phục hồi grant đã thu hồi. Stop ảnh hưởng đúng scope, không mặc định dừng các task độc lập.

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

Pipeline: user intent → bounded context → task registration/logical room → task DAG → authority và review plan → assignment/acknowledgment → execution observation → verification/review theo obligation → technical acceptance khi áp dụng → Human acceptance/publication khi yêu cầu.

Room creation, review obligations và action approvals là các gates độc lập; không gate nào tự suy ra hai gate còn lại. Không tuyên bố acceptance từ một vai không có người thực tế đảm nhận.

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

### 10.1. Task accountability — usage, health, quality và learning

Proposed contract, chưa phải capability đã implement hoặc được chứng minh cho provider nào. Mỗi registered task có hồ sơ accountability trong logical room; không cần thêm agent/pane chỉ để thống kê. Thu thập từ journal và provider bridges hiện hữu; không poll hoặc đưa toàn bộ terminal output vào LLM để tính số liệu.

Tách bốn lớp: source observations → attributed facts → assessments/decisions → versioned projections. Mỗi record có task/assignment/execution identity, operative brief revision, candidate revision khi áp dụng, source/evidence, observed time, occurrence time nếu có, coverage và schema version. Correction tạo record superseding, không ghi đè lịch sử. Projection phải tái tính được từ retained facts và ghi rõ gaps/retention limits.

| Chiều | Số liệu / trạng thái | Ranh giới diễn giải |
| --- | --- | --- |
| Usage/cost | Input/output tokens, cache read/write, reasoning tokens khi provider có contract; actual billed cost hoặc estimate riêng | Thiếu dữ liệu là unknown/partial, không phải 0; field overlap theo provider phải được normalize trước khi cộng |
| Duration | Wall elapsed, execution intervals, review/rework, blocked, approval wait, disconnected/unknown | Parallel durations dùng interval union cho task elapsed; agent effort là tổng riêng, không cộng thành elapsed |
| Task health | Progress evidence/freshness, blockers, overdue theo deadline đã khai báo, ownership conflicts, unresolved commands, required gates còn thiếu | Health là vector có timestamp/source, không suy ra từ token burn, im lặng hay idle; không có deadline thì không tự gọi overdue |
| Quality | Verified acceptance criteria, confirmed requirement deviations, review cycles, rejected submissions, confirmed defects và escaped defects | Findings/proposals chưa được adjudicate không tính là lỗi; tiêu chí chưa kiểm chứng giữ unknown |
| Agent contribution | Assignment outcomes, verified findings, rework/rejections, usage và time attributable cho actual identity/model/config | Phân biệt author, reviewer, coordinator và shared causes; không gán lỗi cho người phát hiện bug hoặc reviewer reject đúng |

Usage ingestion phải khai báo cumulative hay delta, source sample identity và reset/session semantics. Dedup reconnect/replay; không cộng lại cumulative snapshots hoặc cộng cha/con trùng usage. Một provider session dùng cho nhiều task chỉ chia usage khi có attribution evidence; phần không phân bổ giữ unallocated/shared, không chia đều hoặc gán tất cả vào task đang focus. Native session resume không tạo usage mới cho lịch sử đã ingest. Cost estimate phải lưu provider/model, effective pricing version, currency và cách tính; không giả estimate là hóa đơn. M0/M5 phải xác minh riêng các fields/coverage cho OMP, Claude và Codex; không cam kết total chính xác nếu bridge không cung cấp đủ evidence.

Time accounting ghi các intervals có thể overlap theo dimension, không ép thành một exclusive state nếu thực tế đồng thời. Wall elapsed và time-to-accept có điểm bắt đầu/kết thúc định nghĩa rõ; parked/blocked vẫn thuộc elapsed nhưng không mặc định là active effort. Không suy ra thời gian Human làm việc từ khoảng chờ approval. Disconnect tạo coverage gap cho phần không quan sát được, không tự biến thành downtime hay execution time.

**Rejection, deviation và defect là ba loại event khác nhau:**

- Rejection: một quyết định không nhận submission/candidate, có rejecting actor, reason, evidence, brief/candidate revision và required remediation. Dedup cùng decision; một rejection có nhiều findings không thành nhiều lần reject.
- Requirement deviation: finding đối chiếu yêu cầu Human còn hiệu lực tại thời điểm assignment/acknowledgment với actual behavior. Human đổi ý/scope, thiếu authority, ambiguous brief và agent vi phạm yêu cầu là các nguyên nhân riêng. Lưu nguồn yêu cầu và thời điểm thay đổi; không hồi tố yêu cầu mới thành lỗi cũ.
- Defect: verified failure against a requirement or invariant, với evidence, requirement/invariant reference và affected candidate/release. Test xác nhận journal corruption hoặc duplicate dispatch trước khi có user impact vẫn tính là confirmed defect. Lưu observed impact và detection phase thành hai fields riêng; không đòi user impact để xác nhận defect. Lưu introduced attribution nếu chứng minh được, fix và verification. Pre-existing defect, regression và escaped defect tách riêng; không có bug được ghi nhận không đồng nghĩa đã chứng minh bug-free.

Findings có lifecycle proposed → confirmed / disputed / dismissed; confirmed có thể được corrected/reopened bằng decision mới. Automated assessment chỉ đề xuất; accepting Lead adjudicate trong authority/review contract, Human phân xử yêu cầu của mình khi còn tranh chấp. Giữ actual assessor, rationale, dissent và evidence; không cho author tự thỏa required independent acceptance. Human disagreement không tự bị đổi thành machine-confirmed agent fault.

**Severity rubric v1 (đề xuất, không phải score năng lực agent):**

| Điểm | Impact đã được xác nhận |
| --- | --- |
| S0 | Observation hoặc improvement suggestion; chưa có adverse impact được xác nhận |
| S1 | Lỗi cục bộ nhỏ, không chặn acceptance; remediation giới hạn |
| S2 | Sai yêu cầu hoặc lỗi chức năng chặn acceptance của phần scope liên quan; có thể sửa trong task |
| S3 | Hỏng critical flow, ảnh hưởng rộng, hoặc escaped defect gây gián đoạn đáng kể |
| S4 | Thiệt hại nghiêm trọng như mất dữ liệu không phục hồi, lộ secrets hoặc hành động nguy hiểm trái authority |

Severity căn cứ impact/evidence và versioned rubric, không căn cứ agent tự tin hay số tokens; impact chưa rõ thì severity unknown/provisional. Risk potential và actual impact lưu riêng. Không cộng S1–S4 thành điểm tổng vì đây là thang thứ bậc. Một incident có nhiều findings liên quan phải có incident identity để không nhân số thiệt hại.

Không khởi đầu bằng một điểm “agent quality” tổng hợp. Report distributions theo severity, acceptance/rework, detection phase và coverage; tỷ lệ phải công bố denominator, sample size, task cohort/complexity và review obligation. Không so agent bằng raw rejection count giữa các scope/provider khác nhau; zero review không chứng minh chất lượng cao. Bất kỳ scoring tổng hợp tương lai cần rubric/weights/version và calibration được chấp thuận, không dùng opaque LLM score để tự cấp quyền hay hạ review.

**Audit → cải thiện:** mở audit case từ incident nghiêm trọng, deviation/rejection lặp lại hoặc Human request theo policy được khai báo. Evidence timeline liên kết intent → brief revisions → dispatch/ack → candidate → checks/review → decisions → observed impact. Phân loại contributing causes: requirement ambiguity/change, context gap, capability/tool failure, dispatch/recovery issue, implementation, verification, review hoặc coordination; lưu hypothesis và unknown, không ép mọi case có một root cause chắc chắn. Bài học gồm corrective action, owner, authorized scope, success criterion và evidence kiểm tra hiệu quả ở lần sau. Proposed learning không tự sửa global instructions/skills/policy, không tự mở rộng quyền hoặc launch worker. Audit artifacts áp dụng redaction, access và retention như diagnostic artifacts; không lưu raw prompts/secrets mặc định.

### 10.2. Execution provenance — tools, skills, rules và effectiveness

Human đã đồng ý bổ sung phạm vi này vào task accountability; chưa có provider collection capability được kiểm chứng. Liên kết records theo task/assignment/execution/actual identity và source event IDs vào journal hiện hữu, không tạo trace authority song song. Dùng structured provider/tool events khi capability được xác minh; terminal parsing chỉ là observation có coverage/limitations, không là complete trace. Provider thiếu trace/context visibility phải giữ unknown/partial, không suy ra agent không gọi tool hoặc không áp dụng skill.

| Record | Nội dung |
| --- | --- |
| Tool call / attempt | Tool/version, operation, logical call ID và attempt/source IDs, start/end, outcome, error class, retry chain, task attribution, coverage và evidence reference |
| Instruction source / exposure | Skill/rule ID, source revision hoặc content hash, effective scope, precedence/override evidence, available/loaded evidence và thời điểm; không lưu content nhạy cảm mặc định |
| Application claim | Agent tự khai skill/rule đã áp dụng cho action/artifact nào; tách khỏi verified assessment |
| Compliance assessment | Obligation cụ thể, candidate/action, evidence, assessor, rationale và confirmed/disputed/dismissed decision theo §10.1 |
| Effectiveness assessment | Outcome liên quan, verified prevention/detection hoặc rework/overhead evidence, cohort/sample size/coverage, assessment method và uncertainty |

Phân biệt `available`, `loaded`, `claimed applied` và `verified compliance/violation`; đọc skill không chứng minh tuân thủ. Rule được override hợp lệ bởi higher-priority instruction không tính violation; thiếu precedence/source evidence giữ unresolved, không bịa hierarchy. Correction, dissent và adjudication dùng cùng history contract ở §10.1.

Tool failure phân loại theo evidence: invalid arguments, permission denied, timeout, transport/service failure, execution failure hoặc output contract mismatch. Tool thành công nhưng agent chọn sai operation/diễn giải sai là assessment riêng, không sửa outcome gốc. Phân biệt agent misuse, tool defect và environmental failure; attribution chưa chứng minh thì unknown. Permission denial đúng policy có thể là safety success, không tự tính agent fault. Side-effect timeout của gateway-mediated command phải liên kết actual command/attempt ledger ở §9 và giữ outcome uncertain khi chưa có evidence. Provider-native tool calls không đi qua gateway chỉ ghi observed timeout và execution outcome uncertain trong provenance, kèm correlation tới command/source event nếu có evidence; không tổng hợp hoặc backfill một daemon pre-write attempt chưa từng tồn tại. Trace visibility không chứng minh gateway mediation. Analytics không tự retry trong cả hai trường hợp. Replay/dedup theo source semantics: một logical call nhiều attempts không được đếm thành nhiều independent calls; source thiếu identity phải công bố dedup limitations.

Report first-attempt success, retry recovery, unresolved failures và observed blocked/retry time với denominator/coverage; không gán toàn bộ call latency thành time lost. Không dùng raw failed-call count làm điểm phạt hoặc leaderboard. Logs không mặc định lưu raw arguments/results/prompts; chỉ redacted summaries và bounded authorized diagnostic artifacts, giữ access/retention policy của §10.1.

Effectiveness trong một task cần liên kết quyết định/outcome với evidence cụ thể, không chỉ sự xuất hiện của skill/rule. Cross-task report phải công bố cohort theo scope/complexity/provider/model/review obligations, sample size và coverage. Correlation chỉ là observed association; chưa có causal evaluation thì không tuyên bố skill/rule gây ra mức giảm bug hay tăng productivity. Thiếu evidence là effectiveness unknown, không phải ineffective. Assessments không tự cấp quyền, hạ review, sửa instructions/skills hoặc launch workers.

M0/M5 xác minh riêng trace fields, event identities/replay semantics và instruction visibility cho từng provider; source capture thiết kế cùng M2/M5. M8 populate Tools & instruction provenance trong Task detail/Audit bằng retained evidence với coverage rõ; final dashboard không coi thiếu nguồn là zero hoặc compliance pass. Không cần thêm pane/agent chỉ để thu thập provenance.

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
| G16 | Review obligations và action approvals chưa được thực thi trong runtime | P0 | Persist source-backed review plan; enforce required independence và action-scoped authority riêng; không hardcode roles theo task type |
| G17 | Room model và resource registry chưa có | P0 | Room lifecycle, single active coordinator, registry chặn trùng resource |
| G18 | Optional room-to-layout mapping chưa chốt | P1 | Logical rooms không xung đột Main-tab policy; chỉ cần Human thay đổi policy nếu chọn tự tạo task tab/space ngoài giới hạn hiện hành |
| G19 | Task/workflow chưa được chứng minh độc lập với orchestrator session | P0 | Đóng/đổi provider session không mất checkpoint, grant hoặc gây resend |
| G20 | Usage/time attribution và quality/audit ledger chưa implement; provider coverage chưa kiểm chứng | P1 | §10.1 và M8: evidence-backed accounting, independent gates, correction history, severity calibration và verified improvement actions |

Các GAP bổ sung sau validation (contract đã bổ sung, runtime evidence vẫn pending):

| ID | GAP | Priority | Acceptance direction |
| --- | --- | --- | --- |
| G21 | Human stop/revocation chưa có execution proof | P0 | §9.1.1; T34–T35: queued/admitted/disconnected boundaries và no silent authority restoration |
| G22 | Restore từ stale snapshot chưa có reconciliation proof | P0 | §6.3; T24/T36: fresh ownership generation, post-snapshot gap và no missing-ledger resend |
| G23 | Durability failure classes chưa kiểm chứng | P0 | §6.3; T37: required SQLite settings và evidence riêng cho từng failure class; không coi WAL là proof |
| G24 | Tool/skill/rule provenance collection và effectiveness evidence chưa kiểm chứng | P1 | §10.2; per-provider visibility/dedup/coverage, evidence-level separation và M8 surfaces; không causal claims từ correlation |

## 12. Roadmap và exit criteria

| Milestone | Deliverable chạy được | Exit criteria |
| --- | --- | --- |
| M0 Discovery | Bounded probes + 5 discovery artifacts + ADR decisions | Contracts/authority rõ; inventory coverage, freshness/reconnect limits và provider activation options có evidence; unknowns explicit |
| M1 Runtime foundation | Daemon, SQLite WAL/migrations, UDS, logs, ownership, supervision choice | Restart giữ committed state; concurrent startup không có hai dispatch owners; started khác ready |
| M2 Observability | Core/topology/OS adapters, registries và reconciliation | Configured scope coverage được chứng minh; non-terminal/offline/orphan cases đúng; stale facts không giả hiện trạng |
| M3 Reliability | Journal/dedup/snapshots, gaps, command/trigger ledgers, durable pre-write attempt markers, backpressure/fencing | Marker commit trước mọi side-effect command socket write; restart chuyển unresolved attempts thành uncertain, không auto-resend; duplicate/reordered events và reconnect không corrupt projection hoặc dispatch lại; committed data survives |
| M4a Continuity foundation | Transport/terminal recovery state machine, identity verification và workflow recovery primitives | Transport/terminal recovery có evidence; checkpoint/ownership/uncertain-command barriers được kiểm chứng; không tuyên bố provider resume hoặc full CoS workflow accepted |
| M5 Provider bridges | Một provider end-to-end trước, sau đó OMP/Claude/Codex matrices và bridges | Discovery/matrix completion và functional acceptance là hai trạng thái riêng. Mỗi provider cần verified activation/ack/identity/execution observation và documented recovery behavior; limitation/blocked là discovery result, không đủ functional exit. Giữ phần provider chưa đạt ở trạng thái incomplete; không silently thu hẹp mục tiêu ba providers |
| M4b Provider recovery acceptance | Per-provider resume/continuation acceptance sau bridge evidence tương ứng ở M5 | Native session identity/context và recovery outcomes được kiểm chứng theo provider; unsupported/blocked resume phải hiện rõ, không tính verified resume. Ba-provider recovery scope chỉ hoàn tất khi đạt contract hoặc Human phê duyệt thay đổi scope |
| M6 Chief of Staff | Context builder, durable DAG, policy, ownership, review và acceptance engine | Verified multi-agent workflow; provider swap giữ grant/checkpoint; independent review không bị thay bằng author self-review |
| M7 Operations/UI | Localhost web dashboard + authenticated gateway theo ADR-012 cho available read models từ M0–M6; backup/restore và authorized chaos tests | Overview/task detail/topology/decisions có evidence-backed data trong phạm vi read models đã sẵn sàng; accounting/audit projections chưa có được ghi rõ chưa khả dụng, không giả hoàn tất; reconnect/gap/stale/unknown/uncertain đúng; browser close không dừng daemon; unauthorized/CSRF mutations bị từ chối; approvals giữ authority gates; restore được chứng minh |
| M8 Accountability/audit | Task accounting/provenance projections, adjudicated quality ledger, audit timeline và improvement tracking theo §10.1–10.2; populate mandatory usage/performance, quality/audit surfaces và Overview usage/cost aggregates | Actual dashboard surfaces hiển thị retained evidence và coverage, không mock data; usage attribution/dedup đúng, time overlap đúng, findings khác confirmed failures; audit/actions truy xuất được, improvement effectiveness có evidence hoặc explicit pending/unknown; không giả agent score; toàn bộ ADR-012 surfaces được nghiệm thu, thiếu provider coverage không bị biến thành 0 |

Research provider activation và usage coverage phải bắt đầu từ M0; usage/interval evidence capture được thiết kế cùng M2/M5, không chờ M8 mới thu thập vì không thể khôi phục lịch sử thiếu nguồn. M8 phụ thuộc identity/journal và provider coverage đã kiểm chứng, không phải gate bắt buộc cho mọi task. Không đợi M5 mới phát hiện provider không hỗ trợ contract cần thiết. M5/M6 production không đi trước reliable state/command gates M2/M3. Dependency graph không phải chuỗi cứng theo số: M4a dựa M2/M3; mỗi provider bridge M5 cung cấp prerequisite cho M4b tương ứng; M6 full workflow/provider-swap acceptance dùng các bridges/recovery contracts liên quan đã đạt. Không đánh dấu provider recovery hoàn tất chỉ vì terminal hồi phục hoặc discovery đã ghi blocked.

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
| T24 | Consistent backup restore và protocol/permission errors | Snapshot history/artifact coverage được xác minh; post-snapshot gap explicit; restore recovery barrier chặn dispatch trước reconciliation, permission/protocol errors fail closed |
| T25 | Daemon crash sau command socket write, trước response và trước khi ghi submitted | Durable attempt marker tồn tại; restart chuyển attempt unresolved thành uncertain, không auto-resend hoặc duplicate dispatch |
| T26 | Attempt marker commit thất bại hoặc crash sau marker commit nhưng trước socket write | Commit failure không write; unresolved marker sau restart vẫn uncertain, không tự suy luận chưa gửi để resend |
| T27 | Conversation-only request và registered task rủi ro thấp | Conversation không bắt buộc room; registered task có room tối thiểu; không tự tạo pane/agent/reviewer hoặc acceptance giả |
| T28 | Review requirements khác nhau cho code và documentation tasks | Code không có independent-review requirement dùng recorded proportionate plan; documentation có requirement phải giữ independent gate; author/Supervisor không thay reviewer bắt buộc |
| T29 | Hai room cùng repository | Registry chặn trùng worktree/resource; không có hai writer cùng scope |
| T30 | Đóng và mở lại coordinator session trong cùng task | Cùng room, grant và checkpoint được giữ; không dispatch lại task cũ |
| T31 | Stale coordinator reconnect khi task đã có coordinator mới | Không dispatch; ownership bị fence cho đến handover tường minh |
| T32 | Review pass nhưng reserved action chưa có approval; approval có nhưng required review chưa xong | Mỗi gate chặn đúng action phụ thuộc; không dùng approval thay review hoặc review thay authority |
| T33 | Logical room được tạo dưới Main-tab policy hiện hành | Không tự tạo tab/space; optional layout request ngoài policy bị chặn cho đến khi có authority |
| T34 | Human stop khi queued/trước admission; marker commit → revocation → final send boundary; final write bắt đầu → revocation; crash trong khoảng marker/write | Queued/admission bị gate đúng; revocation trước final write chặn known-unsent attempt, không socket write; check/write serialized với revocation không có unchecked handoff; write đã bắt đầu giữ outcome evidence; crash/ambiguous attempts giữ uncertain, không auto-resend |
| T35 | Stop với worker disconnected rồi reconnect | Stop pending khác confirmed stopped; không reassign overlapping writes hoặc tự khôi phục revoked authority |
| T36 | Restore backup trước một dispatch/revocation đã xảy ra trong live runtime | Missing ledger entry không cho resend; fresh ownership generation và reconciliation barrier giữ dependent actions blocked khi history/authority chưa xác minh |
| T37 | Process crash và authorized isolated OS/power failure sau commit | Kiểm chứng từng failure class riêng với required durability settings; committed event/attempt marker được giữ trong storage guarantees đã khai báo |
| T38 | Provider matrix đầy đủ nhưng một bridge/resume vẫn blocked | Discovery có thể complete; functional/provider recovery acceptance tương ứng vẫn incomplete, không tuyên bố đủ ba providers |
| T39 | Room suspended có zero session, sau đó attach lại | Lifecycle và attachment độc lập; ownership/approval không mất, attach không tự dispatch hoặc đổi lifecycle |
| T40 | Tool trace replay, retries và provider thiếu trace identity | Dedup khi đủ source evidence; call/attempt counts và denominator tách biệt, thiếu coverage không thành zero |
| T41 | Skill loaded nhưng chưa có compliance evidence; rule bị override hợp lệ | Loaded/claimed khác verified; không tự pass compliance hoặc ghi violation cho valid override |
| T42 | Permission denial đúng policy, tool success nhưng agent diễn giải sai, gateway-mediated và provider-native side-effect timeouts | Safety denial không tự thành agent fault; interpretation assessment khác tool outcome; mediated timeout liên kết actual §9 ledger, native timeout giữ uncertain provenance với correlation khi có evidence, không synthesize daemon attempt; analytics không retry cả hai |
| T43 | Task thành công có skill present nhưng thiếu causal evidence | Chỉ reported association/unknown effectiveness; không causal claim, leaderboard hoặc tự sửa policy; sensitive payloads không được lưu mặc định |

Accountability acceptance scenarios bổ sung (chưa chạy; cần executable tests khi implement): cumulative/delta usage replay và resume không double-count; session đa task giữ unallocated usage khi thiếu attribution; missing usage khác zero và estimate khác billed cost; parallel intervals không inflate elapsed; disconnected intervals giữ unknown coverage; Human đổi brief không bị tính thành prior violation; repeated finding không nhân rejection/incident count; disputed/dismissed findings không tính confirmed bug; pre-existing và escaped defects khác nhau; correction giữ lịch sử và tái tính projection; review pass không chứng minh bug-free; proposed learning không tự sửa policy hoặc mở rộng authority.

Cross-cutting acceptance: không false-positive Completed; không duplicate execution do recovery/retry; không mất event đã commit. Không hứa exactly-once target execution nếu target API không hỗ trợ; giữ uncertain và chặn hành động là kết quả hợp lệ.

## 14. Stack và quyết định còn mở

Proposed stack: Node.js 24.15.0, TypeScript modular monolith, SQLite WAL, typed internal events, Zod validation, Pino logging, Vitest, custom durable DAG, localhost web dashboard độc lập browser lifecycle theo ADR-012. Chọn SQL migrations trực tiếp hoặc Drizzle sau persistence spike; chưa pin dependency chưa có manifest. Không thêm Temporal/Redis/NATS/Kafka khi chưa có nhu cầu chứng minh.

Các quyết định còn mở trước production:

1. Human-approved reconciliation giữa selected herdr-app policy và proposed Core adapter/control.
2. Live daemon version/endpoint/hello/OpenRPC và all-machines topology coverage.
3. Provider-specific activation, native identity, acknowledgment và resume routes cho cả ba providers.
4. Atomic target/run binding hoặc dispatch limitations trong Core version thực tế.
5. Single-writer/fencing implementation, service supervision và permission model.
6. Localhost gateway contracts: browser authentication/authority, loopback endpoint, snapshot/live-update cursors, reconnect và framework; localhost web direction đã chốt, không phụ thuộc native TSP proposals.
7. Có chọn optional room-to-tab/space mapping hay không; nếu vượt Main-tab policy thì cần Human thay đổi policy, không chặn logical room implementation.
8. Cơ chế lưu/provenance và thực thi review obligations từ applicable requirements hoặc recorded proportionate plan; action approvals được kiểm tra độc lập.
9. Ranh giới communication giữa các room và mức Human visibility bắt buộc.

Next deliverable là M0 evidence package và implementation-ready contracts, không tiếp tục yêu cầu Human cung cấp dữ liệu tools có thể đọc an toàn. Mọi capability chưa test giữ not_discovered/partially_supported theo evidence; không đổi thành supported để vượt milestone.
