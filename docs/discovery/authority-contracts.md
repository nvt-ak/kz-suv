# KZ-01 — Authority và implementation-ready contracts (M0)

Trạng thái: **documentation contract technically accepted** bởi Main `t1t4`, independent Peer `t1tk` PASS bounded; chưa runtime-accepted. Task operative revision: `direct-tasks-r1`; baseline `m0-r1` được giữ làm historical evidence. Human decisions ngày 2026-12-18 ở §12 cho phép implementation và independent review có giới hạn; không cấp live Core control/fault-injection/publication.

## 1. Ranh giới bằng chứng

| Mức | Nội dung trong tài liệu này | Cách kiểm chứng |
| --- | --- | --- |
| Proposal / source-supported | Thiết kế và contract trích từ [plan](../plans/brief-orchestration.md), [operating policy](../../HC_OCHESTRATOR.md), [coverage](../../tasks/COVERAGE.md), [delegation](../../hc-ochestrator/delegation.md), [verification](../../hc-ochestrator/verification-and-safety.md) | Đọc trực tiếp trong repo; citation dưới đây |
| Local tool observation | Help/version/catalog của binary đã cài (`herdr-app 0.1.21`, `hc 0.1.23`) | Chạy lệnh read-only trong phiên này; chỉ chứng minh help/version/catalog tồn tại |
| Runtime proof | Chưa có | Không mở socket, không attach/control target, không launch/stop, không thử permission hay resume |

- Source revision nền theo plan §1.1: herdr-app `11ca88ff7f968cf7bb6503b9707893ebb7b53bef`, herdr-core `0a7e36a674b8c9eca175cfac48331ae3c1078768` ([plan:17-18](../plans/brief-orchestration.md)). Các revision này là citation của plan, phiên này không tải lại upstream; version cài đặt không chứng minh binary build từ đúng revision ([plan:26-33](../plans/brief-orchestration.md)).
- Mọi capability chưa test giữ `not_discovered`/`partially_supported`/`unsafe` theo evidence; không nâng thành `supported` để vượt acceptance ([plan:170-172](../plans/brief-orchestration.md), [plan:637](../plans/brief-orchestration.md)).

## 2. Đối chiếu selected herdr-app policy với proposed Core control

Các mô tả app-only và unresolved reconciliation của baseline m0-r1 bên dưới là lịch sử. Policy hiện hành có ngoại lệ Human-approved ngày 2026-12-18 tại §2.2 và §12; không dùng citation baseline để phủ nhận ngoại lệ đó.

### 2.1 Quan sát nguồn

- Operating policy: `herdr-app` là **orchestration interface duy nhất được chọn**; layout visible/incremental; Human giữ reserved decisions; Lead không có external-write authority ([HC_OCHESTRATOR.md:5-12](../../HC_OCHESTRATOR.md), [HC_OCHESTRATOR.md:42-52](../../HC_OCHESTRATOR.md)).
- Plan §1 nêu rõ Core control integration là đề xuất cần giải quyết policy conflict trước implementation: policy chọn `herdr-app`, còn upstream phân biệt App presentation với Core program operations ([plan:11](../plans/brief-orchestration.md)).
- Plan §3: các control edge chỉ được bật sau capability validation và authority resolution; App topology chỉ đọc, Core adapter cần negotiate preview generation/version; không tự thiết kế socket protocol riêng cho Herdr ([plan:138-149](../plans/brief-orchestration.md)).
- G10 (P0) yêu cầu policy gateway, permissions và không tuyên bố sandbox sai cho Core same-user broad authority ([COVERAGE.md:80-84](../../tasks/COVERAGE.md)). UDS cùng user không phải sandbox chống malicious same-user processes ([plan:327](../plans/brief-orchestration.md)).
- Plan §14 để mở “Human-approved reconciliation giữa selected herdr-app policy và proposed Core adapter/control” ([plan:627](../plans/brief-orchestration.md)).

### 2.2 Kết luận authority

1. Human đã giải quyết H1 ngày 2026-12-18: cho phép kz-suv tích hợp published Core interfaces có điều kiện. **Runtime Core control vẫn đóng** đến khi capability validation, policy/permission gateway, daemon/fencing và target binding được chứng minh. Đây không phải grant thao tác live target, destructive/external actions hoặc cài/load service. Policy hiện hành được cập nhật tại `AGENTS.md` và `HC_OCHESTRATOR.md`; các mô tả app-only ở trên là baseline lịch sử, không phải quyết định hiện hành.
2. Đọc source/help/catalog không phải authority để dùng trực tiếp Core control, dù local binary có command.
3. Không dùng App UI làm sandbox hoặc permission boundary; policy gateway trong kz-suv là gate riêng ([plan:113-115](../plans/brief-orchestration.md)).
4. Có thể tiếp tục công việc không phụ thuộc authority đã giải quyết (discovery đọc, contract, logical room) — missing authority chỉ chặn dependent actions ([HC_OCHESTRATOR.md:49-50](../../HC_OCHESTRATOR.md)).

## 3. ADR decision register

Tất cả ADR dưới đây là **proposal** trừ ADR-012 đã được Human chốt **hướng kiến trúc**; không ADR nào là capability acceptance hoặc quyền runtime action ([plan:82-98](../plans/brief-orchestration.md)).

| ADR | Decision | Evidence level | Gate / dependency |
| --- | --- | --- | --- |
| ADR-001 | External integration qua published interfaces | Proposal | KZ-02/03 discovery; không fork/modify Herdr |
| ADR-002 | Capability registry có version, evidence, limitations | Proposal | KZ-02/03; record tách source contract vs local test |
| ADR-003 | App/Core giữ presentation và terminal ownership | Proposal | KZ-02; KZ-10 |
| ADR-004 | Canonical projections có field provenance/freshness | Proposal | KZ-09/10/11 |
| ADR-005 | Durable journal + reconciliation; source seq khác journal seq | Proposal | KZ-06; không dùng journal seq tái tạo source order |
| ADR-006 | SQLite WAL; event/projection cùng transaction | Proposal | KZ-06; chọn SQL layer/migration sau proof |
| ADR-007 | Single-writer daemon; localhost web dashboard là primary operations client theo ADR-012 | Proposal | KZ-07/08/23; single-writer enforcement chưa chọn |
| ADR-008 | Recovery tách transport/terminal/provider/workflow | Proposal | KZ-15/19/22 |
| ADR-009 | Provider-independent activation và execution contracts | Proposal | KZ-03/16/17/18 |
| ADR-010 | Policy-governed autonomy; uncertain delivery không auto-retry | Proposal | KZ-12/13/21 |
| ADR-011 | Resource ownership với fencing; lease timeout không đủ reassign writer | Proposal | KZ-14 |
| ADR-012 | Localhost web dashboard là hướng giao diện vận hành chính; Herdr giữ execution/presentation/terminal ownership; daemon chạy độc lập browser | Human-approved direction; không phải implementation/runtime acceptance | KZ-23 gateway contracts còn mở: framework, auth, port, transport |

ADR-012 vẫn là hướng đã chốt; các phần chưa chốt (web transport, framework, port, Human authentication mechanism) không được giả là đã chọn ([plan:98-100](../plans/brief-orchestration.md)). Không tự chọn framework/auth/service supervisor/SQL layer khi chưa có evidence (task KZ-01).

## 4. Contract dependency map

| Contract / quyết định | Owner chính | Phụ thuộc / invalidation | Trạng thái |
| --- | --- | --- | --- |
| Authority reconciliation (policy vs Core control) | Human decision; KZ-01 ghi nhận | Cho phép published Core integration; runtime control vẫn phụ thuộc capability/gateway/target-binding proof | **H1 resolved conditionally, 2026-12-18** |
| G10 policy gateway/permissions | KZ-01 → KZ-08 (M1 IPC), KZ-13 (M3 policy/stop/revocation), KZ-23 (M7 gateway) | Permission model chưa chọn; same-user boundary phải nói rõ | Pending |
| ADR-012 gateway contract | KZ-23 (+ KZ-08 cho local IPC) | Auth/authority model, loopback endpoint, snapshot/live cursor, reconnect | Pending |
| Capability registry & topology coverage | KZ-02 (Herdr), KZ-03 (provider) | All-machines/all-workspaces coverage đo được; partial không phải closure | Pending |
| Review obligation & acceptance mechanism | KZ-21 (+ KZ-31 acceptance register) | Applicable requirements; review plan trước dispatch | Pending |
| Single-writer daemon/fencing | KZ-07, KZ-14 | Fencing implementation + service supervision chưa chọn | Pending |
| Durable journal/SQLite | KZ-06, KZ-22 | SQL layer/migration, durability failure classes chưa kiểm chứng | Pending |
| Room model | KZ-14, KZ-20 | Logical room không chờ optional layout mapping | Pending |
| Optional room-to-layout mapping (G18, P1) | Human nếu đổi policy; KZ-20 | Không chặn logical rooms; tự tạo tab/space ngoài Main-tab policy cần policy change | Pending / optional |

Coverage owner citations: [COVERAGE.md:9-20](../../tasks/COVERAGE.md), G10 [COVERAGE.md:80-84](../../tasks/COVERAGE.md), G18 [COVERAGE.md:128-132](../../tasks/COVERAGE.md).

## 5. Scope machines/workspaces và room

- Scope mặc định: **all configured workspaces/panes/machines**, nhưng coverage phải được đo và công bố; `herdr-app ls` thành công không đủ chốt inventory đầy đủ hoặc non-terminal/all-machine coverage ([plan:52](../plans/brief-orchestration.md), [plan:174-180](../plans/brief-orchestration.md)).
- App document quyết định topology; OS/Core chứng minh process/runtime facts; provider chứng minh session/execution; kz-suv quản lý workflow/policy; conflict được lưu và reconcile, không global last-write-wins ([plan:244-248](../plans/brief-orchestration.md)).
- Partial/offline inventory **không phải** bằng chứng pane/workspace đã đóng; chỉ confirmed authoritative removal mới là closure ([plan:250](../plans/brief-orchestration.md)).
- Mỗi registered task có một **logical room** tối thiểu; room có thể tồn tại không cần pane/session; tạo room không được tự tạo tab/folder/agent ([plan:255-260](../plans/brief-orchestration.md), [plan:595-605](../plans/brief-orchestration.md)).
- G18: optional room-to-layout mapping không chặn logical room implementation; chỉ cần Human đổi policy nếu muốn tạo task tab/space ngoài Main-tab policy hiện hành ([COVERAGE.md:130](../../tasks/COVERAGE.md), [plan:633](../plans/brief-orchestration.md)).

## 6. Review obligation và acceptance

- Review obligation lấy từ **applicable project/skill/policy requirements**; nếu không có quy định, Lead ghi kế hoạch review tương xứng trước khi làm ([plan:365-369](../plans/brief-orchestration.md)).
- Review plan phải persist trước dispatch: source, candidate, required independence, actual reviewer/acceptor; thay đổi obligation là revision có lý do ([plan:369](../plans/brief-orchestration.md)).
- Author không thể tự thỏa independent Peer review; Supervisor judgment không thay thế; khác model không đủ chứng minh independence; ghi actual identities, không tạo vai để lấp chỗ ([HC_OCHESTRATOR.md:12-14](../../HC_OCHESTRATOR.md), [verification-and-safety.md:21](../../hc-ochestrator/verification-and-safety.md)).
- Nếu không có nghĩa vụ độc lập, ghi `standalone`, không giả Peer/Lead acceptance ([plan:74](../plans/brief-orchestration.md)).
- Phân biệt: provider turn ended → task result received → artifact verified → technical accepted → Human accepted. Provider done/OSC done không phải task completion ([plan:437-439](../plans/brief-orchestration.md)).
- Room creation, review obligation và action approval là ba gate độc lập; không gate nào suy ra hai gate còn lại ([plan:435](../plans/brief-orchestration.md), T32 [coverage register](../../tasks/COVERAGE.md) — xem §9).

## 7. Read/control boundaries và reserved approvals

| Hành động | Policy mặc định | Nguồn |
| --- | --- | --- |
| Metadata observation, bounded context trong read scope | Automatic | [plan:443](../plans/brief-orchestration.md) |
| Adopt/manual pane, task dispatch | Cần grant, verified target, activation, capability | [plan:444](../plans/brief-orchestration.md) |
| Retry uncertain command | Không automatic | [plan:445](../plans/brief-orchestration.md) |
| Kill/close destructive resources, overwrite/config changes | Reserved approval theo policy | [plan:446](../plans/brief-orchestration.md) |
| Resource reassignment | Verify prior writer disposition và fencing | [plan:447](../plans/brief-orchestration.md) |
| External publication/merge | Giữ Human approval requirements | [plan:448](../plans/brief-orchestration.md) |

Các ràng buộc ràng buộc chung:

- Mọi mutation đi qua policy, verified target/ownership và command ledger; UI không bypass uncertain-command gate ([plan:115](../plans/brief-orchestration.md)).
- Approval bind vào action/scope/revision và authenticated actor có authority; một nút bấm không chứng minh Human approval ([plan:115](../plans/brief-orchestration.md)).
- Loopback mặc định không thay authentication: kiểm tra Host/Origin, chống CSRF cho mutation, bảo vệ session, không đưa credentials vào URL/logs, không expose network ngoài loopback mặc định ([plan:115](../plans/brief-orchestration.md)).
- Browser không truy cập raw Core socket hay provider credentials; browser dùng loopback HTTP/live-update endpoint của gateway; không nối trực tiếp UDS ([plan:100](../plans/brief-orchestration.md)).
- Dashboard snapshot/live stream: reconnect phải replay có giới hạn hoặc yêu cầu fresh snapshot; cursor hết hạn thì reconciliation; browser không phải durable subscriber/state authority; disconnect hiển thị stale/unknown, không giả stopped/closed/0 ([plan:113](../plans/brief-orchestration.md)).
- Stop/interrupt chỉ qua verified capability và applicable authority trên đúng target; `stop_requested`, `dispatch_fenced`, `worker_confirmed_stopped` tách biệt; disconnect không chứng minh worker đã dừng ([plan:404-414](../plans/brief-orchestration.md)).
- Single-writer daemon/fencing: cơ chế persistence/locking phải chọn và test ở M1/M3; không giả định fencing nội bộ ngăn agent ngoài ghi file; lease timeout không chứng minh writer cũ đã dừng ([plan:333](../plans/brief-orchestration.md), [plan:427](../plans/brief-orchestration.md)).
- Không dump config/env/terminal output; không quét mọi socket/port khi endpoint và tài liệu đã đủ; không thu secrets ([plan:186-190](../plans/brief-orchestration.md), D12 [plan:168](../plans/brief-orchestration.md)).

## 8. Các quyết định cần Human (với lựa chọn / trade-off)

Nguồn chính: plan §14 ([plan:625-635](../plans/brief-orchestration.md)). Bảng dưới ghi các câu hỏi tại baseline m0-r1, không phải danh sách current unresolved decisions. **H1 đã resolved conditionally ngày 2026-12-18 theo §2.2 và §12**; các lựa chọn H1 bên dưới chỉ giữ lịch sử trade-off. H2–H11 tiếp tục theo evidence/decision áp dụng; không câu hỏi nào tự cấp runtime authority.

| # | Quyết định | Lựa chọn / trade-off | Nguồn |
| --- | --- | --- | --- |
| H1 | Reconciliation giữa selected `herdr-app` policy và proposed Core adapter/control | (a) Giữ `herdr-app` là orchestration duy nhất, Core control chỉ read-only/không bật cho tới khi policy sửa; (b) Human sửa policy cho phép Core control có điều kiện sau capability + gateway proof. Không tự chọn | [plan:11](../plans/brief-orchestration.md), [plan:627](../plans/brief-orchestration.md) |
| H2 | Live daemon/endpoint/hello/OpenRPC và all-machines topology coverage | Cần chọn target và phạm vi đọc thực tế; chưa xác minh inventory đầy đủ | [plan:628](../plans/brief-orchestration.md) |
| H3 | Provider-specific activation/native identity/ack/resume cho Claude, Codex, OMP | Mỗi provider một contract riêng; không giả hooks tương đương; chưa provider nào được chứng minh | [plan:629](../plans/brief-orchestration.md), [plan:146](../plans/brief-orchestration.md) |
| H4 | Atomic target/run binding hoặc dispatch limitation trong Core thực tế | Nếu Core không hỗ trợ atomic binding, phải giữ uncertain và chặn dependent actions thay vì giả exactly-once | [plan:630](../plans/brief-orchestration.md), [plan:66](../plans/brief-orchestration.md) |
| H5 | Single-writer/fencing implementation, service supervision và permission model | Lựa chọn cơ chế locking/fencing + supervisor macOS + permission gate; chưa chọn technology | [plan:631](../plans/brief-orchestration.md), [plan:333-335](../plans/brief-orchestration.md) |
| H6 | Localhost gateway contracts (browser auth/authority, endpoint, snapshot/live-update cursor, reconnect, framework) | ADR-012 đã chốt hướng localhost web; các chi tiết implementation còn mở | [plan:632](../plans/brief-orchestration.md), [plan:100](../plans/brief-orchestration.md) |
| H7 | Có chọn optional room-to-tab/space mapping không | (a) Không mapping (logical room thuần); (b) mapping trong Main-tab policy hiện hành; (c) mapping vượt policy cần Human sửa policy. Không chặn logical room | [plan:633](../plans/brief-orchestration.md), [COVERAGE.md:130](../../tasks/COVERAGE.md) |
| H8 | Cơ chế lưu/provenance và thực thi review obligations; kiểm tra action approval độc lập | Cần contract cho obligation source, actual reviewer, gate runtime | [plan:634](../plans/brief-orchestration.md) |
| H9 | Ranh giới communication giữa các room và mức Human visibility | Cần mức tối thiểu Human thấy được và quy tắc cross-room | [plan:635](../plans/brief-orchestration.md) |
| H10 | SQL layer/migration và các dependency stack còn mở | Chọn SQL migrations trực tiếp hoặc Drizzle sau persistence spike; chưa pin dependency | [plan:623](../plans/brief-orchestration.md) |
| H11 | Capability/permission model cho same-user Core | Phải nói rõ policy gateway/permission không phải sandbox; cần quyết định cách bảo vệ destructive/external actions | [plan:327](../plans/brief-orchestration.md), G10 |

## 9. Evidence register cho các scenario authority liên quan

Các scenario dưới đây là **planned executable checks khi implement**, chưa chạy; không phải test result.

- T27 conversation-only vs registered task: logical room tối thiểu cho registered task, không tự tạo pane/agent/reviewer ([plan:599](../plans/brief-orchestration.md), [COVERAGE.md](../../tasks/COVERAGE.md)).
- T28 review requirements khác nhau cho code vs documentation: code không có independent requirement dùng recorded proportionate plan; documentation có requirement phải giữ independent gate ([plan:600](../plans/brief-orchestration.md)).
- T30/T31 coordinator session đóng/mở lại và stale coordinator reconnect: cùng room/grant/checkpoint, không dispatch lại; stale coordinator bị fence chờ handover ([plan:602-603](../plans/brief-orchestration.md)).
- T32 review pass vs action approval: mỗi gate chặn đúng action phụ thuộc, không dùng thay nhau ([plan:604](../plans/brief-orchestration.md)).
- T33 logical room dưới Main-tab policy: không tự tạo tab/space; layout ngoài policy bị chặn tới khi có authority ([plan:605](../plans/brief-orchestration.md)).
- T34/T35 stop semantics và disconnected worker: revocation/final write boundary, stop pending khác confirmed stopped, không reassign overlapping writes ([plan:606-607](../plans/brief-orchestration.md)).
- T39 room suspended zero session: lifecycle và attachment độc lập, ownership/approval không mất, attach không tự dispatch ([plan:611](../plans/brief-orchestration.md)).
- T42 permission denial và timeout: safety denial không tự thành agent fault; native/mediated uncertainty giữ ungated ([plan:614](../plans/brief-orchestration.md)).
- Accountability scenarios liên quan authority: Human đổi brief không tính prior violation; missing usage khác zero; proposed learning không tự sửa policy ([plan:617](../plans/brief-orchestration.md)).

[COVERAGE.md] trích nguyên văn T-IDs và owner mappings; các owner cross-cutting do KZ-31 giữ, không thay implementation owners ([COVERAGE.md:3](../../tasks/COVERAGE.md)).

## 10. Historical evidence từ baseline discovery m0-r1

Các lệnh và observations dưới đây thuộc baseline worker pass, không phải commands đã chạy lại bởi Main ở revision direct-tasks-r1. Main chỉ dùng chúng trong scope/limits ghi sẵn; không coi installed versions hoặc capability proof đã được refresh. Các kiểm tra revision hiện hành được ghi riêng trong task receipt sau review.

### 10.1 Source/local-help đã chạy (read-only)

- Đọc repo: `HC_OCHESTRATOR.md`, `tasks/01-m0-authority-contracts.md`, `tasks/COVERAGE.md`, `tasks/README.md`, `docs/plans/brief-orchestration.md`, `docs/plans/session-workspace-model.md`, `hc-ochestrator/delegation.md`, `hc-ochestrator/verification-and-safety.md`, `hc-ochestrator/runtime-compatibility.md`, `hc-ochestrator/research-and-design.md`, `docs/discovery/m0-launch-receipt.md` (chỉ đọc, không sửa).
- `herdr-app --version` → `herdr-app 0.1.21`.
- `herdr-app --help` → usage liệt kê `ls`, `do`, `commands`, `status`, `shot`, `check`, `--skill`, `--version`; ghi chú `hc` giữ terminal sống và `hc --help` cho terminals/agents.
- `herdr-app commands` → JSON catalog thành công; có các command như `space.new`, `space.close`, `tab.new`, `pane.close`, `terminal.open` (đọc metadata; không thực thi mutation nào).
- `herdr-app --skill` → nhắc không thử pointer/key automation trên display thật; không stop server/session không do mình start.
- `hc --version` → `hc 0.1.23`.
- `hc --help` → liệt kê terminal/control commands (`run`, `ls`, `get`, `attach`, `read`, `kill`, `rm`, `label`, `keep`, `send`, `keys`, `interrupt`, `wait`, `put`, `connect`, ...), không chạy command nào.
- `hc connect --help` → xác nhận transport `Speak the protocol over stdin/stdout ('ssh box hc connect')`, options `--json`, `--session`; không mở session.

### 10.2 Checks cho tài liệu này

- Kiểm tra relative Markdown links trong file này trước handback (script read-only).
- Không chạy runtime probe, không chạy test suite (chưa có implementation/test scope của KZ-01).
- Baseline m0-r1 không sửa operating policy, code, config hay `docs/discovery/m0-launch-receipt.md`. Revision direct-tasks-r1 cập nhật operating policy theo Human approval ghi tại §12; không sửa runtime hay launch receipt.

## 11. Unknown / pending / blocked và jobs

- **Unknown**: coverage inventory all machines/workspaces, topology thực tế, Core endpoint/hello/OpenRPC, provider activation/session/resume, permission model, SQL layer, service supervision, gateway auth/framework/port.
- **Pending**: H2–H11 còn mở khi chưa có evidence/decision áp dụng; H1 đã được Human giải quyết có điều kiện ngày 2026-12-18. Capability validation, gateway và target binding phải được chứng minh trước khi bật runtime Core control; review plan cho implementation tasks theo requirements.
- **Blocked**: runtime Core control đến khi capability validation, G10 gateway/permission và target binding được chứng minh; H1 đã resolved conditionally. Mọi hành động reserved (kill/close/overwrite/config change/publication/merge/install/external action) vẫn cần authority riêng. Current-checkout implementation được phép theo scoped exception, không mở live-control gate.
- **Running jobs (historical m0-r1)**: pass baseline không khởi chạy job/worker nào; không có background job thuộc KZ-01 trong pass đó. Revision direct-tasks-r1 khởi chạy independent Peer `t1tk` qua `herdr-app` theo Human grant; review pending, không giao implementation. [m0-launch-receipt.md](m0-launch-receipt.md) (Main sở hữu, đọc-only đối với tác vụ này) ghi nhận KZ-03 đang bị chặn ở approval UI; trạng thái đó không được phiên này xác minh trực tiếp và không thuộc writable scope của KZ-01.
- **External actions (historical m0-r1)**: không có. Revision direct-tasks-r1 chỉ mở independent reviewer qua `herdr-app`; không cấp live Core control, không stop/restart shared runtime, không quét socket/port, không cài đặt hoặc publication.

## 12. Handback status

### Human decisions — 2026-12-18

- H1: conditional published Core integration approved; runtime gates remain closed until proven. Same-user access is not a sandbox.
- Implementation ownership: Main implements sequentially in the current checkout under the scoped worktree exception; no implementation delegation or recursive delegation.
- Review: Human authorized independent review only through `herdr-app`. Main cannot act as its own independent Peer; technical acceptance and Human acceptance remain distinct.
- Existing changes and resources remain owned by their original writers until handoff is verified. No service installation/loading, fault injection, publication or cleanup grant is implied.
- H2–H11 remain evidence-dependent/open where not already resolved by an applicable decision. This record does not close capability or runtime gaps.

- Baseline author: KZ-01 worker (room-peer-lite route), documentation only; baseline đã handback tại mục này. Current revision author/accepting Lead: Main `t1t4`, theo Human grant direct implementation; independent Peer `t1tk` không phải author. Không tái giao scope cho baseline worker.
- Kết quả: decision register, policy conflict và gate, dependency map, open Human decisions, evidence/limits.
- direct-tasks-r1: independent Peer `t1tk` PASS bounded sau khi đọc lại authority fixes; Main `t1t4` technical acceptance cho documentation contract. Peer không chạy runtime/link/pane-state checks. Main chạy local-link check trên 6 authority/task documents: 0 broken links. Không mở runtime control, không đóng capability GAP; Human acceptance/publication riêng. Baseline worker quiescence không được Peer kiểm tra live; baseline handback đã ghi, không có observed competing writer blocker.
- Nếu policy/plan source đổi (đặc biệt §1, §2, §7, §14, COVERAGE, G10/G18), tài liệu này cần reconcile trước khi dùng làm implementation contract.
