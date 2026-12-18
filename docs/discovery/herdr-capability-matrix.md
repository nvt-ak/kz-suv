# Herdr capability matrix — M0 / KZ-02 (m0-r1)

Trạng thái: **discovery pass — source/local-help only**, chưa technical acceptance, chưa runtime-accepted. Không phải grant launch/control/fault-injection/read live Core.

## 1. Ranh giới và mức bằng chứng

### Current authority — direct-tasks-r1

Human approved conditional published Core integration on 2026-12-18; this does not authorize live target probes. Baseline source/local-help observations below have not been refreshed and are not current runtime proof. Runtime control remains blocked pending capability validation, policy/permission gateway and target binding. `herdr-app ls` used by Main to bind an independent reviewer proves only that review pane mapping, not all-machine inventory or Core capability coverage. Unknown runtime cells remain unknown; no GAP is closed by this update.

| Mức | Nội dung trong tài liệu này | Kiểm chứng trong pass này |
| --- | --- | --- |
| Source-supported | Contract từ revision nền của [plan](../plans/brief-orchestration.md) §1.1: herdr-app `11ca88ff7f968cf7bb6503b9707893ebb7b53bef`, herdr-core `0a7e36a674b8c9eca175cfac48331ae3c1078768` | Tải raw file từ GitHub trong pass này (HTTP 200, xem §2) và đọc các đoạn được cite |
| Local tool observation | Binary/help/catalog đã cài trên máy này: `herdr-app 0.1.21`, `herdr-core` (`hc 0.1.23`) | Chạy lệnh read-only/local-help; kết quả ghi ở §2 |
| Sẵn có từ policy | Syntax/sự kiện đã chạy trước đây | [runtime-compatibility.md](../../hc-ochestrator/runtime-compatibility.md), [m0-launch-receipt.md](m0-launch-receipt.md); không chạy lại trong pass này |
| Runtime proof | Chưa có | Không `hello`, không `events.subscribe`, không `doc.get`, không attach/read/send, không `herdr-app ls/status`, không restart/probe |

- Source revision không được giả là installed runtime: pinned revisions **đi trước** release tag đã cài (app: 21 commit sau `v0.1.21`; core: 40 commit sau `v0.1.23`; commit pinned 2026-12-16). Bằng chứng trùng nhau được ghi rõ ở §3.
- Không đọc/dump config, env, terminal output hay socket; chỉ kiểm tra sự tồn tại của thư mục.
- Nguồn authority: [HC_OCHESTRATOR.md](../../HC_OCHESTRATOR.md), [agent-lifecycle.md](../../hc-ochestrator/agent-lifecycle.md), [verification-and-safety.md](../../hc-ochestrator/verification-and-safety.md), [COVERAGE.md](../../tasks/COVERAGE.md), [02-m0-herdr-discovery.md](../../tasks/02-m0-herdr-discovery.md), [authority-contracts.md](authority-contracts.md) (KZ-01 documentation technically accepted; không runtime acceptance).

## 2. Bằng chứng đã chạy trong pass này

| Lệnh | Kết quả quan sát | Ghi chú |
| --- | --- | --- |
| `which herdr-app herdr-core hc` | `/Users/nvt/.local/bin/{herdr-app,herdr-core,hc}` | cả ba là Mach-O arm64 |
| `herdr-app --version` | `herdr-app 0.1.21` | local help |
| `herdr-app --help` | liệt kê `ls`, `do`, `commands`, `status`, `shot`, `check`, `--skill`, `--version`; Home `~/.config/herdr-app` | local help |
| `herdr-app --skill` | 264 dòng; trùng từng byte với `src/SKILL.md` tại tag `v0.1.21` (`diff -q`) | local help |
| `herdr-app commands` | JSON 81 built-in command (`space.*`, `tab.*`, `pane.*`, `terminal.*`, `agent.*`, `layout.*`, `mod.*`, `app.*`, `window.*`, …) | chạy cả khi không có window theo doc; không gọi command nào |
| `herdr-core --version` | `hc 0.1.23` | local help |
| `hc --help`, `hc --skill`, `hc <subcmd> --help` | `hc --skill` (379 dòng) trùng từng byte với `crates/herdr-core/src/SKILL.md` tại tag `v0.1.23` | local help |
| `hc schema` (lần 1, môi trường mặc định) | OpenRPC JSON: 36 method, `info.version=0.1.23`; trùng từng byte (sau canonicalize) với `schema/hc.openrpc.json` tại tag `v0.1.23` | **xem disclosure §2.1** |
| `HC_SESSION=kz02-nonexistent-session XDG_STATE_HOME=/tmp/kz02/iso/state XDG_CONFIG_HOME=/tmp/kz02/iso/config hc schema` (lần 2) | Output trùng lần 1; tạo state scratch `/tmp/kz02/iso/state/herdr-core/kz02-nonexistent-session/` (`core.json`, `terminals.json`, `core.lock`, `start.lock`, `core.log`, `screens/`, socket file) | khởi tạo state scratch — xem §2.1 |
| `HC_SESSION=kz02-probe2 XDG_STATE_HOME=/tmp/kz02/iso2/state XDG_CONFIG_HOME=/tmp/kz02/iso2/config hc schema` (lần 3) | Output bỏ vào `/dev/null`; tạo state scratch `/tmp/kz02/iso2/state/herdr-core/kz02-probe2/` (`core.json`, `core.lock`, `start.lock`, `core.log`, `terminals.json`) | khởi tạo state scratch thứ hai — xem §2.1 |
| `~/.config/herdr-app/herdr.d.ts` vs `api/herdr.d.ts` tag `v0.1.21` | 564 dòng, trùng từng byte | file do app cài đặt, chỉ đọc |
| `curl raw.githubusercontent.com` cho 12 file pinned (app: `README.md`, `src/SKILL.md`, `api/herdr.d.ts`, `src/layout.rs`, `src/mirror.rs`, `src/hc.rs`, `src/mirror_sync.rs`; core: `README.md`, `schema/README.md`, `crates/herdr-core/src/api.rs`, `crates/herdr-core/src/api/types.rs`, `docs/security.md`) | tất cả HTTP 200 | chỉ đọc |
| GitHub compare/tags API | `herdr-app` tag `v0.1.21`=`4e6c8b3b…`; `herdr-core` tag `v0.1.23`=`d2148434…`; pinned app `ahead_by=21`, core `ahead_by=40`, đều `behind_by=0` | xác nhận thứ tự revision |

### 2.1. Disclosure về `hc schema`

`hc schema` được chạy **ba lần**, không phải một:

1. Môi trường mặc định (không set `HC_SESSION`/XDG), output lưu vào `/tmp/kz02/hc-schema.json`.
2. `HC_SESSION=kz02-nonexistent-session`, XDG scratch `/tmp/kz02/iso`.
3. `HC_SESSION=kz02-probe2`, XDG scratch `/tmp/kz02/iso2`, output bỏ vào `/dev/null`.

Lần 1 và 2 trả cùng một OpenRPC document (36 method, `0.1.23`), khớp byte (sau canonicalize) với `schema/hc.openrpc.json` tại tag `v0.1.23`. Lần 3 chỉ quan sát exit code 0; output bị bỏ vào `/dev/null` nên **không** so sánh được nội dung.

Rủi ro chưa loại trừ: help nói "Every API method with its JSON Schema"; schema README nói `hc schema` **hoặc** `rpc.discover` trả cùng document **từ core đang chạy**. Vì vậy lần 1 có thể đã liên hệ socket của runtime dùng chung (session `default`), và lần 2–3 có thể đã khởi động một core tạm trong state scratch rồi để nó dừng. Không có bằng chứng nào trong pass này chứng minh lần 1 chỉ đọc cục bộ.

Đã quan sát: hai thư mục state scratch được khởi tạo (`iso/.../kz02-nonexistent-session/` có cả socket file; `iso2/.../kz02-probe2/`), tức lệnh 2–3 có tác dụng phụ ghi state. **Chưa chứng minh** là không có core tạm nào chạy trong lúc lệnh thực thi: kiểm tra process theo tên (`pgrep`/`ps`) chỉ chạy **sau** khi lệnh kết thúc; một core tạm đã khởi động rồi thoát (hoặc thoát cùng lệnh) sẽ không xuất hiện ở đó. Negative process-name check **không phải** bằng chứng không có core tạm.

Không có lệnh nào đọc/sửa terminal, không gọi `ls/status/get/read/send/events/connect/attach`, không quét socket, không restart. Đây là điểm cần Main/Lead đánh giá so với gate "không live Core connection"; các bước còn lại của pass chỉ dùng help/catalog. Scratch còn lại ở `/tmp/kz02` (ngoài repo), không xóa.

## 3. Revision pinned vs tag/installed

| Khía cạnh | Tag/installed | Pinned (plan §1.1) | Delta |
| --- | --- | --- | --- |
| Core OpenRPC methods | 36 | 49 | Chỉ pinned có 13 method: `machine.access`, `machine.block`, 9 `network.*`, `stream.check`, `stream.open` |
| Core params | — | — | `terminal.list` thêm `on`; `terminal.attach` thêm `size_control`; `machine.rm` thêm `ssh_only` (chỉ pinned) |
| Core result schema | — | — | Không đổi ở 36 method chung |
| Core errors | — | — | 11 method chung thêm kind `denied` (và các kind khác ở `terminal.list`/`machine.*`); `events.subscribe` giống hệt |
| App public API `api/herdr.d.ts` | 564 dòng | 578 dòng | Pinned thêm `systemNotify`, `withdrawSystemNotification`, `nextSystemNotificationClick`; đổi mô tả `notify` |
| App `src/SKILL.md` | = installed `--skill` | chưa so (không tải SKILL pinned) | — |

Hệ quả: contract lấy từ pinned có thể rộng hơn runtime cài đặt (ví dụ `terminal.list {on}`, `stream.*`, `network.*`, `denied` error kind). Không suy capability nào trong số này có trên runtime đang chạy.

## 4. Capability matrix

Quy ước cột:
- **Mode**: `read | write | control` (write = đổi state bền; control = điều khiển terminal/app/process).
- **Source/help status**: `supported` khi contract được cite trực tiếp và help/catalog cài đặt khớp; `partially_supported` khi chỉ có một phần (ví dụ cần quyền hoặc phụ thuộc provider).
- **Runtime status**: `not_discovered` cho read-only observations chưa có live proof; `unsafe` cho control probes chưa được phép. `unsafe` không phải runtime test result. H1 đã resolved conditionally, không phải live-probe grant.
- Mỗi row dùng đúng một mode và một status; source/help qualifiers và per-record local evidence/limits/invalidation được giữ ở bảng bổ sung bên dưới. Installed help column là local-help evidence của row, không phải runtime proof.
- Tested runtime version: **không có** (chưa test); installed tool version ghi trong tiền tố.

| ID | Khảo sát | Mode | Source/help status | Runtime | Source contract (pinned) | Installed help (0.1.21 / 0.1.23) |
| --- | --- | --- | --- | --- | --- | --- |
| D01 | Processes/lifecycle & identity | read | supported | not_discovered | [core README:48-72](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L48-L72), [security.md:8-16](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L8-L16), [types.rs:13-18](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs#L13-L18), `server.status` | `herdr-app --help`, `hc --help` |
| D02 | Workspace/Space/Tab/machine | read | partially_supported | not_discovered | [mirror.rs:10-38](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror.rs#L10-L38), [herdr-app README](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/README.md), `herdr.d.ts` SpaceInfo/TabInfo/machines() | `herdr-app commands` (`space.*`, `tab.*`, `terminal.park/keep`), `hc machine --help` |
| D03 | Pane (terminal/mod/context/agent) | read | supported | not_discovered | [layout.rs:1-45](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs#L1-L45), [layout.rs:327-348](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs#L327-L348), [layout.rs:517-526](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs#L517-L526) | `pane.split`, `pane.close`, `terminal.keep/park`, `tab.new` (mod) |
| D04 | Terminal address/incarnation/identity | read | supported | not_discovered | [schema-README:155-271](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L155-L271), `terminal.get/list`, `Terminal.address/identity/parent/labels/keep` trong [schema/hc.openrpc.json](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/hc.openrpc.json) | `hc ls/get --help` |
| D05 | Output: screen/history/attach/read effects | read | supported | not_discovered | [schema-README:47-123](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L47-L123), [types.rs:464-476](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs#L464-L476), `terminal.read`, `terminal.attach` | `hc read --help`, `hc attach --help`, `hc --skill` |
| D06 | Input: send/keys/wait/uncertainty | control | supported | unsafe | [types.rs:602-613](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs#L602-L613), OpenRPC `terminal.send/keys/wait` | `hc send/keys/wait --help` |
| D07 | Provider session/native identity | read | not_discovered | not_discovered | `AgentInfo`/`knownAgents` trong `herdr.d.ts`; [machines.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/machines.md) | `hc templates --help` |
| D08 | Provider detection/registration | read | partially_supported | not_discovered | `templates.list`, `herdr.d.ts` `knownAgents`, [core README:113-137](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L113-L137) | `herdr-app commands` (`agent.*`), `hc templates` |
| D09 | Approval/blocked observation | read | supported | not_discovered | [schema-README:266-271](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L266-L271), `terminal.send` mô tả `blocked`/`force` | `hc --skill` §Status, recovery, and cleanup |
| D10 | Events: snapshot/seq/heartbeat/missed/doc | read | supported | not_discovered | [schema-README:155-260](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L155-L260), `events.subscribe` | `hc events --help` |
| D11 | Recovery: keep/reattach/restart | control | supported | unsafe | [core README:48-72](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L48-L72), `terminal.keep`, `server.restart/stop` | `hc keep/wait --help`, `herdr-app --skill` §Problems and safety |
| D12 | Config/endpoints/versions/logs | read | supported | not_discovered | [security.md:59-82](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L59-L82), [schema-README:21-46](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L21-L46) | `herdr-app --help` (Home), `hc --help` (Settings) |

### Per-record evidence pointers, limitations và invalidation

Local runtime test evidence: **none cho mọi row**; installed-help evidence ở cột cuối của từng row tham chiếu commands baseline §2–§3. Adapter/version baseline: App 0.1.21, Core 0.1.23; source revisions ở §1. Shared invalidation §8 áp dụng cho mọi row, bổ sung từng row dưới đây.

| ID | Adapter | Local evidence pointer | Limit / dependent gate | Additional invalidation |
| --- | --- | --- | --- | --- |
| D01 | App/Core | §2–§3, D01 help column | Process observation không chứng minh holder ownership | Process/ownership API đổi |
| D02 | App/Core | §2–§3, D02 help column | Offline/all-machine coverage unknown; partial source support | Machine/document schema đổi |
| D03 | App | §2–§3, D03 help column | Non-terminal/orphan live coverage unknown | Pane model đổi |
| D04 | Core | §2–§3, D04 help column | Native provider identity không suy từ terminal identity | Address/incarnation contract đổi |
| D05 | Core | §2–§3, D05 help column | Attach/write interaction effects explicit unknown; attach control chưa được phép | Read/attach/output contract đổi |
| D06 | Core | §2–§3, D06 help column | No send/run-binding/uncertainty runtime proof; control gate closed | Send/ack semantics đổi |
| D07 | App/Core | §2–§3, D07 help column | Native identity delegated to KZ-03/16–18; terminal labels insufficient | Provider identity contract đổi |
| D08 | App/Core | §2–§3, D08 help column | Catalog/templates only, activation not proven | Templates/registration contract đổi |
| D09 | Core | §2–§3, D09 help column | Approval observation không phải Human consent; send excluded from read mode | Approval/blocked semantics đổi |
| D10 | Core | §2–§3, D10 help column | No subscription/lifetime/reconnect proof | Event/cursor contract đổi |
| D11 | App/Core | §2–§3, D11 help column | No restart/reattach probe authority; recovery unproven | Lifecycle/recovery contract đổi |
| D12 | App/Core | §2–§3, D12 help column | Existence/help only, no endpoint/credential dump | Endpoint/config resolution đổi |

### 4.1. Chi tiết contract theo D

**D01 — Processes/lifecycle.**
- Core chạy chương trình bằng quyền account, không sandbox/permission broker; ai kết nối được API đều chạy lệnh/đọc-sửa file/điều khiển terminal ([security.md:3-4](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L3-L4)).
- Holder sở hữu terminal để core restart/update không kết thúc chương trình; holder loss dùng cleanup token kế thừa ([core README:48-72,113-137](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L48-L72)).
- `CoreInfo {id, name}`: `id` "Permanent random id, reset only when state is wiped" ([types.rs:13-18](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs#L13-L18)). `hello` trả core identity, protocol generation, methods, features; `framed:true` chuyển sang framed mode ([schema/README.md:21-64](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L21-L64)).
- `server.status` trả identity, version, pid, uptime, holder, terminal counts (OpenRPC 0.1.23; pinned thêm `denied` kind).
- App tách biệt: `herdr-app --help` nói terminal chạy trong `herdr-core` (`hc`), app chỉ hiển thị/sắp xếp; đóng window không giết terminal.
- **Chưa biết**: không có live holder/core ownership map cho máy này.

**D02 — Workspace/machine topology.**
- App lưu topology dùng chung qua document Core tên `herdr-app`, mỗi máy một document: `doc.get {"name":"herdr-app","on":<machine|null>}` và `doc.set` CAS theo `version`; conflict → đọc lại ([mirror_sync.rs:75-107](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror_sync.rs#L75-L107)). `on` bỏ qua/null cho máy local.
- Document schema (build này): `Document{spaces:[SharedSpace{id,name,folder,tabs:[SharedTab{id,name,root:Node}]}]}`; field lạ được giữ lại khi ghi ([mirror.rs:10-38](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror.rs#L10-L38)).
- Document là opaque với Core; Core không diễn giải nội dung ([schema/README.md:226-258](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L226-L258)).
- App API: `machines()` trả `{name, layout:"loading"|"ready"|"unavailable"}[]`; remote space/tab/pane id có prefix `machine/`; `SpaceInfo.machine` null = local ([herdr.d.ts](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/api/herdr.d.ts)).
- Plan §4.2: App `ls` thành công không đủ chốt non-terminal panes hoặc all-machines coverage; layout availability từng máy là giới hạn cần đo.
- **Chưa biết**: số machine đã cấu hình, trạng thái layout từng máy, mức phủ offline.

**D03 — Pane.**
- `Content` có 4 loại: `Terminal{terminal}`, `Mod{mod,props}`, `Context{tab,pane?}`, `Agent{agent}` ([layout.rs:16-39](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs#L16-L39)).
- `Kind`: `Block{content}`, `Row`, `Column`, `Stack{children, active?, header?}` ([layout.rs:327-348](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs#L327-L348)).
- Mod pane không có terminal ID → non-terminal pane; `pane.split` nhận `mod`/`props` (help 0.1.21).
- Terminal không pane: `terminal.keep` "Give a running terminal without a pane (a sub-agent) a pane"; `terminal.park` "Take a terminal's pane away and disable core keep" (help 0.1.21). `hc --skill` nói sub-agent hiện dưới parent. Đây là nguồn orphan tiềm năng; **chưa đo** mapping thực tế.
- Layout có thể hỏng/không đọc được: `mirror_sync` có `Outcome::Undecodable`, layout `"unavailable"` ([mirror_sync.rs:75-107](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror_sync.rs#L75-L107)).

**D04 — Terminal.**
- Address `t7` "this terminal forever on this core"; remote `machine/t7`; `terminal.list` có `all`, `labels` (tag 0.1.23; pinned thêm `on`).
- `Terminal` fields gồm `address, argv, cols, rows, created_ms, cwd, die_with_parent, exit_code, finished_ms, first_message, foreground, identity, keep, labels, name, notify, parent, paste_gap_ms, pid, reason, records, reported, rm, screen, signal, state, status, status_ms, stop, submit, template, title, turn` (OpenRPC 0.1.23).
- `identity` chỉ là `TERM_PROGRAM` + version, cố định lúc start, không phải session/run ID ([schema-README](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/hc.openrpc.json) mô tả field `identity`).
- `reason` khi kết thúc: `exited, killed, server_stop, host_shutdown, signaled, holder_lost, stopped_by_restart` (và pending `spawn_pending`).
- **Chưa biết**: allocation/không tái sử dụng address sau `rm`, mapping PID → terminal runtime, incarnation sau `restarted`.

**D05 — Output.**
- `terminal.read` trả `{text, complete, how, why?}`: `how` ∈ `screen|history|stitched`; `complete=false` khi có thể thiếu; `why` ∈ `working|blocked|error|gap|unaligned` ([types.rs:464-476](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs#L464-L476), OpenRPC 0.1.23).
- `how="stitched"` là "a full-screen app, read by scrolling it" (mô tả `ReadResult` rõ: đọc bằng cách cuộn app) → **có khả năng tương tác** với chương trình; chưa đo. Plan §4.1 D05 yêu cầu xác định interaction effects.
- `terminal.attach` (framed): trả `channel`; Core gửi first paint (screen, history tùy chọn, status/title gần nhất, win32-input-mode), rồi raw output trừ terminal query Core đã trả lời ([schema-README:47-123](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L47-L123)). Viewer gửi DATA (keys), RESIZE, FOCUS, FACTS; human DATA claim control; `observe` = "Watch only: never type or resize"; `resumed` cho reconnect; `resize_notifications` chỉ khi mọi core trên đường đi hỗ trợ; pinned thêm `size_control`.
- `hc read` không attach; `hc --skill` nói `hc read` bao gồm cả restored screen text sau keep recovery.

**D06 — Input.**
- `terminal.send`: paste text rồi Enter, chờ draft của người dùng được gửi/xóa (≤60 s từ key cuối), nếu không thì sau ~3 s quiet; key bấm trong lúc gửi được giữ rồi gửi sau; từ chối `blocked` trừ `force`; trả `{status, turn, started, wait?}`; `started` null khi chương trình không báo status ([OpenRPC 0.1.23](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/hc.openrpc.json), [types.rs:602-613](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/crates/herdr-core/src/api/types.rs#L602-L613)).
- `terminal.keys`: bấm phím mã hóa theo keyboard mode hiện tại, sau ~3 s quiet, không chờ unsent draft.
- `terminal.wait`: chờ tới khi không còn `working`/exit/lost; timeout là check-in `ended:false`; sau send từ cùng caller thì chờ turn send đã bắt đầu; `WaitResult.reason` ∈ `status|exit|output|timeout|not_started|message|children|running`.
- Không thấy message ID hay idempotency token trong `SendResult` → mọi retry phải coi là uncertain; plan §4.1 D06 yêu cầu evidence cho acknowledgment/uncertainty (chưa có runtime proof).
- **Chưa biết**: text đã vào một phần rồi timeout; `started=false/null` phân loại; reported race.

**D07/D08 — Session/provider.** Chỉ ghi nhận Herdr không cung cấp native provider session ID; `AgentInfo` có `app`, `status`, `since` từ OSC 7501; `knownAgents` và `templates.list` là catalog. Chi tiết provider thuộc KZ-03 và bridge tasks; không kết luận ở đây.

**D09 — Approval.**
- `blocked` nghĩa là cần người (permission/câu hỏi); `send` từ chối trừ `force`; tài liệu nói không dùng `force` để vượt quyết định permission, và `blocked` không phải access boundary ([schema-README:266-271](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L266-L271), [security.md:16](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L16)). Quan sát approval UI/option của provider: chưa có trong scope pass này.

**D10 — Events/documents.**
- `events.subscribe` trả snapshot (`seq`, terminals khớp) rồi notification `event` (`created, lost, restarted, keep, finished, removed, status, turn, title, labels, size, doc`), `heartbeat` mỗi 15 s, `missed` + fresh snapshot khi subscriber theo không kịp ([schema-README:155-225](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L155-L225)).
- `missed` của remote stream và mỗi lần thiết lập event subscription (kể cả lần đầu) cũng được báo local là `missed`; phải refetch document trên mọi watched machine ([schema-README:261](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L261)).
- Doc event: `{"seq":..,"type":"doc","data":{"name":"herdr-app","version":N}}`, không có `terminal`; remote change có thêm `machine`; filter terminal/parent/label loại doc events; `docs` filter theo tên/prefix ([schema-README:226-258](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L226-L258)).
- Document: version 0 khi chưa ghi; `doc.set` stale → `conflict`; giá trị ≤1 MiB; lưu atomic trong `docs.json`, sống qua restart/handover, mất khi wipe state; file hỏng → `docs.json.bad` và documents rỗng ([schema-README:226-258](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L226-L258)).
- `seq` tăng 1 mỗi event; `heartbeat` mỗi 15 s mang `seq` hiện tại khi không có event nào chờ; subscriber tụt lại nhận `missed` + snapshot mới và phải bỏ event có `seq` không lớn hơn; **`seq` khởi động lại theo mỗi core process, phải lấy snapshot mới sau khi reconnect** ([schema-README:218-224](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L218-L224)).
- **Chưa biết**: nội dung live `hello`/`events.subscribe`; giá trị `seq`/`missed` thực tế; cách phát hiện core process mới ngoài việc quan sát `seq` giảm.

**D11 — Recovery.**
- `terminal.keep`: terminal live restart như shell sau khi mất, kể cả chết do signal không có exit code; exit có code hoặc kill tường minh thì đóng; recovery chạy trên mọi OS sau grace delay, trừ khi core stop/restart hoặc Windows session shutdown; stream kết thúc khi loss dù kept, phải reattach sau event `restarted` (OpenRPC 0.1.23).
- Recovery "starts a fresh shell, never reruns the task"; `restore_screen=true` hiển thị last saved screen phía trên shell mới, mặc định false; `hc read` bao gồm old output; saved screen bị dùng/mất một lần ([core README:48-72](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L48-L72)).
- `hc update`/`server.restart` giữ terminal; `hc server stop` parks kept terminals; app restart/update giữ terminal (`herdr-app commands` `app.restart`, `app.update`).
- Holder loss dùng cleanup token kế thừa để kết thúc abandoned terminals ([core README:113-137](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L113-L137)).
- Trong recovery, `send/keys/interrupt/attach` trả `unavailable` ("lost, waiting for its new shell") đến khi có event `restarted`; `server stop` parks kept terminals, core start sau đó cấp shell mới; initial spawn timeout giữ `reason:"spawn_pending"`, input/attach `unavailable` cho tới khi holder trả lời ([schema-README:205-216](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L205-L216)).
- **Chưa biết**: reconnect/reattach/old run vs new run live; không thử reconnect/restart.

**D12 — Configuration/endpoints.**
- Unix state: `~/.local/state/herdr-core/<session>/`; config: `~/.config/herdr-core/config.toml`; templates cạnh config; `XDG_STATE_HOME`/`XDG_CONFIG_HOME` override; socket dưới `$XDG_RUNTIME_DIR/herdr-core/`, nếu không có thì `/run/user/<uid>/herdr-core/` nếu tồn tại, nếu không thì trong state dir; tên `<session>.sock`; holder socket bên cạnh; `HC_SOCKET` override client endpoint; `HC_SESSION`; state dir 0700 (core không sửa quyền thư mục đã tồn tại) ([security.md:18-82](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L18-L82)).
- App home `~/.config/herdr-app`, `HERDR_APP_HOME` override (`herdr-app --help`).
- State chứa terminal records, saved screens, history, machine connections, peer records, API documents, logs; có thể chứa secret → không đọc/dump.
- Local observation: `~/.config/herdr-app` tồn tại (có `herdr-app.sock`, `layouts/`, `mods/`, `herdr.d.ts`); `~/.config/herdr-core/templates` tồn tại (3 template); `~/.local/state/herdr-core/default` tồn tại. Không đọc `config.toml`, `settings.json`, `core.json` của default, `keys.json`.
- **Chưa biết**: session/socket đang được bind cho runtime hiện tại (không kiểm tra).

## 5. Read/write/control và authority gate

| Nhóm | Operation (source contract) | Mode | Trạng thái thử |
| --- | --- | --- | --- |
| Read-only Core (chưa được phép live) | `hello`, `rpc.discover`, `events.subscribe`, `doc.get`, `terminal.list/get/read`, `machine.list`, `server.status` | read | blocked — KZ-01 pending; `unsafe` cho đến khi authority rõ |
| App topology read | `herdr-app ls/status`, App API `machines()/spaces()/panes()` | read | blocked (live window) |
| Write | `doc.set`, `terminal.label/keep/rm`, `machine.add/rename/rm` | write | `unsafe` — chưa grant |
| Control | `terminal.send/keys/interrupt/kill/attach`, `terminal.run`, `exec`, `server.stop/restart`, app `pane.split/close`, `terminal.keep/park`, `app.restart` | control | `unsafe` — chưa grant |

Ghi chú: `hc schema`, `--help`, `--skill`, `herdr-app commands` là local help/catalog (trừ disclosure §2.1). Read-only trên Core vẫn cần authority resolution trước khi dùng trực tiếp (plan §4.3 bước 2).

## 6. Unknown / pending / blocked

| Mục | Trạng thái | Ghi chú |
| --- | --- | --- |
| Live `hello`/OpenRPC, version core đang chạy, `features` | pending → blocked | KZ-01 authority; plan §4.3 bước 3 |
| `events.subscribe` trước document read, snapshot + `doc.get` từng machine | pending → blocked | plan §4.3 bước 4; chưa đối chiếu App inventory với topology |
| Machine list, layout state từng máy (`ready/loading/unavailable`), offline coverage | unknown | chưa chạy `herdr-app ls`/`machines()` |
| Non-terminal panes (mod), orphan terminals, đối chiếu App ↔ Core | unknown | cần live read sau authority |
| Read effect của `terminal.read` (nhất là `how="stitched"` cuộn app) | unknown | cần owned target được cấp quyền |
| Send uncertainty, `started=null/false`, text một phần | unknown | cần isolated owned target |
| `seq` reset/epoch khi reconnect/core restart, `missed` thực tế | unknown | chưa có live event stream |
| Reconnect/reattach/keep recovery/old-run-new-run | unknown | cần grant + isolated target |
| Delta pinned schema/runtime: `terminal.list {on}`, `size_control`, `ssh_only`, `denied` kind, 13 method pinned-only | unknown trên runtime | chỉ ghi nhận source drift |
| Holding: KZ-01 authority + policy conflict App vs Core control | pending | [authority-contracts.md](authority-contracts.md) |

## 7. Invalidation conditions

Evidence trong file này invalid khi bất kỳ điều nào xảy ra:
- `herdr-app` khác `0.1.21`, `herdr-core`/`hc` khác `0.1.23`, hoặc pinned revision trong plan §1.1 đổi.
- `herdr-app --skill`, `herdr-app commands`, `hc --skill`, `hc schema` hoặc `~/.config/herdr-app/herdr.d.ts` khác với kết quả `diff` ở §2 (tag match bị phá).
- Có runtime evidence mâu thuẫn (ví dụ `terminal.read` không có `complete`/`how`, `doc` event không có `version`, layout document không nằm trong Core doc `herdr-app`).
- Authority KZ-01 thay đổi scope read/control, hoặc plan/COVERAGE reconcile lại KZ-02.

## 8. Deliverable status

- Đã ghi: capability matrix (file này) + [herdr-runtime-map.md](herdr-runtime-map.md).
- Chưa làm: live evidence nào cho D01–D12; chưa đóng GAP nào; chưa acceptance.
- Checks sau lần sửa cuối: script Python đọc cả hai file kiểm tra link nội bộ tồn tại (11 + 2 link, 0 thiếu) và không có dòng bảng hỏng (`-|`, `||`); `git status --short` không thấy thay đổi nào ngoài các path thuộc quyền ghi hoặc đã thay đổi trước pass (`docs/plans/brief-orchestration.md` modified, `docs/discovery/`/`tasks/` untracked). `pgrep`/`ps` không thấy process `kz02` còn sống, nhưng đây **không** phải bằng chứng không có core tạm nào chạy trong lúc ba lệnh `hc schema` thực thi (§2.1).
