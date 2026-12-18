# Herdr runtime map — M0 / KZ-02 (m0-r1)

Trạng thái: **discovery pass — source/local-help only**, chưa runtime-accepted, chưa technical acceptance. Không thay [herdr-capability-matrix.md](herdr-capability-matrix.md); không chứa runtime proof.

## 1. Ranh giới

Baseline §3.3 gồm incidental historical process observations (`ps`) bên cạnh help/catalog/path checks; không phải inventory, identity validation hoặc live Core probe. Không mở rộng evidence đó thành current runtime proof. Khả năng `hc schema` từng liên hệ shared runtime tại §5.1 vẫn là unresolved authority caveat, không được coi là safe validated command.

Current revision direct-tasks-r1 retains the m0-r1 source/local-help baseline below. Human conditionally approved published Core integration on 2026-12-18, not live probes. Current runtime control is still gated on capability validation, policy/permission gateway and target binding. No endpoint, topology completeness, process lifetime or installed-version refresh is claimed here. Main's independent-review pane mapping through `herdr-app` is not all-machines discovery evidence.

- Chỉ đọc local help/catalog, tài liệu pinned và kiểm tra tồn tại đường dẫn. Không `hello`, không `events.subscribe`, không `doc.get`, không `herdr-app ls/status`, không attach/read/send, không socket scan, không restart/probe.
- Revision pinned: herdr-app `11ca88ff7f968cf7bb6503b9707893ebb7b53bef`, herdr-core `0a7e36a674b8c9eca175cfac48331ae3c1078768` ([plan](../plans/brief-orchestration.md) §1.1); đi trước tag đã cài (app 21 commit, core 40 commit).
- Cài đặt quan sát: `herdr-app 0.1.21`, `herdr-core`/`hc 0.1.23` (§3); trùng byte với help/API ở tag tương ứng (§3.2).

## 2. Sơ đồ runtime (source-supported, không phải trạng thái live)

| Lớp | Sở hữu gì | Bound/storage (source) | Không sở hữu |
| --- | --- | --- | --- |
| Herdr App (`herdr-app 0.1.21`) | Window, spaces/tabs/panes presentation, project topology document `herdr-app` mỗi machine | `~/.config/herdr-app` (`HERDR_APP_HOME`); App API mod trong `herdr.d.ts` | Terminal process; không phải state authority cho terminal |
| Herdr Core (`herdr-core 0.1.23`, CLI `hc`) | JSON-RPC API, terminal records, events, documents, machines, files/exec | State `~/.local/state/herdr-core/<session>/`; socket `<session>.sock`; config `~/.config/herdr-core/config.toml`; `HC_SESSION`, `HC_SOCKET`, `XDG_STATE_HOME`, `XDG_CONFIG_HOME`; docs trong `docs.json` | Không diễn giải document của App |
| Holder | Chạy chương trình terminal; sống qua core restart/update | Socket riêng cạnh client socket; inherited cleanup token; holder loss → abandon cleanup | Không phải API endpoint cho client |
| Provider (Claude/Codex/OMP) | Tiến trình trong terminal; native session/approval/status riêng | OSC 7501 cho status; `identity` chỉ là `TERM_PROGRAM`; template trong `~/.config/herdr-core/templates/` | Không do Herdr quản lý session; thuộc KZ-03/bridges |

Căn cứ: [herdr-app --help/SKILL](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/SKILL.md); [core README:113-137](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L113-L137); [security.md:18-82](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L18-L82); [schema/README.md:21-64](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L21-L64); [mirror.rs](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror.rs); [mirror_sync.rs](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror_sync.rs); [machines.md](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/machines.md).

## 3. Cài đặt quan sát trên máy này (local observation)

### 3.1. Đường dẫn

| Thành phần | Quan sát | Ghi chú |
| --- | --- | --- |
| Binaries | `/Users/nvt/.local/bin/herdr-app`, `herdr-core`, `hc` (Mach-O arm64) | `hc` và `herdr-core` là binary khác nhau; `herdr-core --version` in `hc 0.1.23` |
| App home | `~/.config/herdr-app` tồn tại: `AGENTS.md`, `herdr.d.ts`, `gpui-kit.d.ts`, `herdr-app.sock`, `installed.json`, `layouts/`, `mods/`, `themes/`, `settings.json`, `keys.json`, … | chỉ liệt kê tên; không đọc nội dung config/keys |
| App layouts/mods đã cài | `layouts/{main,relevo,terminals,win98}.json`; nhiều mod (`agents`, `files`, `pane`, `confirm`, …) | không phải bằng chứng layout hiện tại đang dùng |
| Core config | `~/.config/herdr-core` tồn tại; `templates/{kz-admin-reviewer,kz-api-reviewer,kz-web-reviewer}.md` | không có `config.toml` quan sát được trong thư mục này (chỉ thấy templates) |
| Core state | `~/.local/state/herdr-core/default` tồn tại (`docs.json`, `terminals.json`, sockets, logs) | không đọc nội dung; đây là state của runtime đang chạy, ngoài phạm vi pass |
| Scratch pass này | `/tmp/kz02/` (source tải về, help capture, state scratch từ `hc schema` cô lập) | ngoài repo; không xóa |

Version: `herdr-app 0.1.21`; `herdr-core 0.1.23`. Không kiểm tra version của runtime đang chạy (không `server.status`/`hello`).

### 3.2. Đối chiếu installed ↔ tag ↔ pinned

| Artifact | Installed | Tag khớp | Pinned |
| --- | --- | --- | --- |
| `herdr-app --skill` | 264 dòng | trùng byte `v0.1.21 src/SKILL.md` | chưa so |
| `herdr-app commands` | 81 command | (tag app không tải trọn repo) | — |
| `herdr-app --version` | `0.1.21` | tag `v0.1.21` = `4e6c8b3b…` | `11ca88ff…`, ahead 21 |
| `~/.config/herdr-app/herdr.d.ts` | 564 dòng | trùng byte `v0.1.21 api/herdr.d.ts` | 578 dòng, thêm `systemNotify`/`withdrawSystemNotification`/`nextSystemNotificationClick` |
| `hc --skill` | 379 dòng | trùng byte `v0.1.23 crates/herdr-core/src/SKILL.md` | chưa so |
| `hc schema` (3 lần chạy, xem §5.1) | 36 method, version `0.1.23` | trùng sau canonicalize `v0.1.23 schema/hc.openrpc.json` | 49 method: thêm 13 method (`machine.access`, `machine.block`, `network.*` ×9, `stream.check`, `stream.open`); thêm param `terminal.list.on`, `terminal.attach.size_control`, `machine.rm.ssh_only`; thêm error kind `denied` (11 method) |
| `herdr-app --version`/`hc --version` | như trên | tag core `v0.1.23` = `d2148434…` | `0a7e36a6…`, ahead 40 |

Kết luận: installed help/API **tương đương tag đã phát hành**, không tương đương pinned. Mọi contract pinned phải được coi là "source-supported nhưng chưa chắc có trên runtime cài đặt".

### 3.3. Process quan sát được (không điều khiển)

Chỉ `ps` để xác nhận process nền không bị pass này tác động; không dùng chúng làm target:
- Một tiến trình Herdr desktop app đang chạy và một tiến trình `herdr-core connect` là con của nó.
- Một holder `herdr-core hold --socket …/herdr-core/default/default.holder.5ae431f4.sock` (state `default`).
- Một SSH control master + `herdr-core connect` trên máy `jwcsr-dev` (có thể là added machine).
- Một tiến trình `/opt/homebrew/opt/herdr/bin/herdr server` (Herdr khác, không phải `herdr-core`; không đụng tới).

Không thấy process `kz02` nào còn sống sau pass này. Đây là kiểm tra theo tên process **sau khi** lệnh kết thúc; nó không loại trừ một core tạm đã khởi động và thoát trong lúc ba lệnh `hc schema` chạy (§5.1). Không dùng các process trên cho live read.

## 4. Mô hình topology và identity (source-supported)

| Entity | ID/khóa | Ghi chú |
| --- | --- | --- |
| Core | `CoreInfo.id` random cố định, reset khi wipe state; `name` mặc định hostname | `hello`, `server.status`; không phải danh tính người |
| Space/Tab/Pane | `id` chuỗi; remote có prefix `machine/`; tab `index` từ 1 | Trong document `herdr-app` mỗi machine; chọn/focus/zoom/settled là state riêng của từng screen ([herdr.d.ts](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/api/herdr.d.ts) mô tả `TabInfo`/`SpaceInfo`) |
| Pane content | `terminal`, `mod`, `tab`/context, `agent` | [layout.rs:16-39](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/layout.rs#L16-L39); mod/agent/context là non-terminal pane |
| Terminal | `address` `t7` trên core, `machine/t7` remote; `name`, `labels`, `parent` | `Terminal.address` "forever on this core"; `identity` chỉ là `TERM_PROGRAM`+version |
| Orphan terminal | Live terminal không có pane trong layout document | Nguồn: sub-agent/terminal tạo ngoài pane; `terminal.park` bỏ pane và tắt core keep; `terminal.keep` gắn lại pane |
| DNS/OS process | `pid`, `foreground`, `cwd`, `argv` (trong Terminal record) | PID không phải session/run identity (plan §2 invariant 2) |

Document topology: App đọc/ghi `doc.get {name:"herdr-app", on}`/`doc.set {..., version}` CAS từng machine; conflict được xử lý bằng đọc lại; một máy lỗi decode → layout `"unavailable"` ([mirror_sync.rs:75-107](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror_sync.rs#L75-L107), [mirror.rs:10-38](https://github.com/herdrdev/herdr-app/blob/11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/mirror.rs#L10-L38)). Không có API Core nào liệt kê pane; chỉ App biết pane — nên coverage topology là ghép App document + Core terminal list, không suy từ `herdr-app ls` một mình (plan §4.2).

## 5. Transport, events và documents (source-supported)

| Thành phần | Contract |
| --- | --- |
| Transport Unix | Unix socket của core; `hc connect` nói cùng protocol qua stdin/stdout; plain mode JSON-RPC 2.0 một message/dòng; `hello {framed:true}` chuyển framed mode ([schema/README:21-64](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L21-L64)) |
| Framed mode | frame `[channel u32 LE][kind u8][len u32 LE][payload]`; kind DATA/CREDIT/CLOSE/RESIZE/FOCUS/FACTS/AUTOMATIC_INPUT/SIZE_CONTROL; param `terminal.attach.size_control` chỉ có ở pinned ([schema/README:47-64](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L47-L64)) |
| Event subscription | `events.subscribe` optional `terminal`, `children_of`, `labels`, `docs`; reply snapshot (`seq` + terminals) và ở framed mode thêm `channel`; notification `event`/`heartbeat` (15 s)/`missed`; `seq` +1 theo thứ tự ([schema/README:155-225](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L155-L225)) |
| Remote event continuity | `missed` của remote stream và mỗi lần thiết lập event subscription (kể cả lần đầu) báo local là `missed`; phải refetch document trên mọi watched machine ([schema/README:261](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L261)) |
| Documents | `doc.get {name, on?}` → `{value, version}` (unwritten: `{null,0}`); `doc.set` CAS version, stale → `conflict`; `null` xóa value giữ version; ≤1 MiB; lưu `docs.json` atomic, sống qua restart/handover, mất khi wipe; file hỏng → `docs.json.bad` ([schema/README:226-258](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L226-L258)); API-only không có CLI verb |
| Attach/observe | `terminal.attach` trả channel; first paint + raw output; `observe` watch-only không type/resize; `resumed` cho reconnect; `resize_notifications` cần mọi core hỗ trợ; human DATA claim control ([schema/README:65-154](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L65-L154)) |

Thứ tự an toàn theo plan §4.3: authority (KZ-01) → live `hello`/OpenRPC → `events.subscribe` trước `doc.get` từng machine → terminal snapshot → đối chiếu App inventory, giữ orphan/non-terminal → chỉ reconnect/recovery/send trên owned target được cấp quyền.

### 5.1. Disclosure: ba lần `hc schema`

Lệnh được chạy ba lần: (1) môi trường mặc định, output `/tmp/kz02/hc-schema.json`; (2) `HC_SESSION=kz02-nonexistent-session` + XDG `/tmp/kz02/iso`; (3) `HC_SESSION=kz02-probe2` + XDG `/tmp/kz02/iso2`, output `/dev/null`. Lần 1–2 trả cùng document 36 method; lần 3 chỉ ghi nhận exit code 0, output không được giữ nên không so sánh được.

- Lần 2 và 3 **đã khởi tạo state scratch**: `/tmp/kz02/iso/state/herdr-core/kz02-nonexistent-session/` (kể cả socket file) và `/tmp/kz02/iso2/state/herdr-core/kz02-probe2/`.
- Lần 1 có thể đã liên hệ socket của runtime dùng chung (session `default`): schema README nói `hc schema` hoặc `rpc.discover` trả document **từ core đang chạy**.
- Không chứng minh được không có core tạm: kiểm tra process theo tên chỉ chạy sau khi lệnh kết thúc. Trạng thái: **unresolved**, cần Main/Lead đánh giá so với gate authority.
- Không đọc/sửa terminal, không `ls/status/get/read/send/events/connect/attach`, không quét socket, không restart.

## 6. Lifecycle/recovery (source-supported)

- Trạng thái terminal `live|finished`; `reason` kết thúc gồm `exited, killed, server_stop, host_shutdown, signaled, holder_lost, stopped_by_restart` (OpenRPC 0.1.23).
- `terminal.keep`: restart như shell sau loss kể cả signal không exit code; exit có code/kill tường minh đóng; recovery sau grace delay, trừ core stop/restart hoặc Windows session shutdown; stream loss phải reattach sau event `restarted`.
- `restore_screen` mặc định false; saved screen chỉ dùng một lần; `hc read` bao gồm old output ([core README:48-72](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/README.md#L48-L72)).
- `hc update`/`server restart`/app restart giữ terminals; `hc server stop` parks kept terminals; holder loss dùng inherited cleanup token.
- `seq` khởi động lại theo mỗi core process; reconnect phải lấy snapshot mới. Trong recovery, `send/keys/interrupt/attach` trả `unavailable` tới khi có `restarted` ([schema/README:205-224](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md#L205-L224)).
- Máy remote: core local giữ connection, core remote sở hữu process/history/files; SSH auth fail → `needs_login`, retry 2/5/10 phút; `machine.connect` dial ngay ([machines.md:111-169](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/machines.md#L111-L169)).

## 7. Runtime unknowns, pending, blocked

| Mục | Trạng thái | Cách đóng (khi được phép) |
| --- | --- | --- |
| Selected live window/machine/session binding | unknown | Lifecycle binding + `herdr-app status`/`ls`; KZ-01 trước |
| Live `hello`, core version đang chạy, features | blocked | Plan §4.3 bước 3, sau authority |
| Machines đã add, layout state từng máy, offline coverage | unknown | `doc.get` từng machine + `machines()` sau khi subscribe |
| Orphan terminals và non-terminal panes trên layout hiện tại | unknown | Đối chiếu App inventory ↔ `terminal.list` |
| Selected endpoint/socket path thật của runtime | unknown (không scan) | Bind theo lifecycle policy, không quét socket |
| Read effect của `terminal.read` (stitched cuộn full-screen app) | unknown | Owned isolated target |
| Send uncertainty/`started` null/false, timeout sau khi paste | unknown | Owned isolated target |
| `seq`/`missed` thực tế, phát hiện core process mới (source: `seq` reset mỗi core process) | unknown | Live subscription trên target được cấp quyền |
| Recovery `keep`/reattach/restored screen live | unknown | Owned target + grant |
| Khác biệt pinned ↔ installed (`on`, `size_control`, `ssh_only`, `denied`, `stream.*`, `network.*`) | unknown | Đối chiếu live `hello`/OpenRPC với binary |

Không mục nào ở trên được coi là supported/runtime proof. Không GAP nào được đóng bởi pass này.

## 8. Invalidation conditions

- Version binary đổi (`herdr-app` ≠ 0.1.21, `herdr-core` ≠ 0.1.23) hoặc help/catalog không còn trùng tag như §3.2.
- Plan §1.1 pinned revision đổi, hoặc App/Core thay đổi document schema/`doc` contract/event contract.
- Live evidence sau này mâu thuẫn contract trong §4–§6 (phải ghi conflict, không tự tái xác nhận).
- KZ-01 authority resolution mở read/control scope khác với §1.
