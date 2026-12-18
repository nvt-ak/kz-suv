# Terminal session lifecycle và recovery risk register — M0 / KZ-04 (m0-r2)

Trạng thái: **specification draft, documentation-only**, chưa technical acceptance, chưa runtime-accepted. Không phải grant launch/control/fault-injection/read live Core. Không GAP nào được đóng bởi tài liệu này.

Nguồn contract: [plan §4.2](../plans/brief-orchestration.md), §5.1–5.4, §6.1–6.3, §7, §8, §9.1–9.2, §13, §14; [COVERAGE.md](../../tasks/COVERAGE.md); [verification-and-safety.md](../../hc-ochestrator/verification-and-safety.md).

Inputs đã đọc trong pass này (không coi là đã nghiệm thu): [authority-contracts.md](authority-contracts.md), [herdr-capability-matrix.md](herdr-capability-matrix.md), [herdr-runtime-map.md](herdr-runtime-map.md), [provider-capability-matrix.md](provider-capability-matrix.md), [m0-launch-receipt.md](m0-launch-receipt.md).

## 1. Ranh giới bằng chứng

Current documentation revision `recovery-r1` retains baseline m0-r2 contracts and historical observations. KZ-01/02 documentation acceptance does not establish runtime proof; conditional Core integration remains gated by capability validation, permission gateway and target binding. No provider probes, fault injection or service loading were performed for this revision. Historical unknowns remain unknown unless the owning implementation task supplies executed evidence.

| Mức | Trong tài liệu này | Kiểm chứng |
| --- | --- | --- |
| Source-supported | Contract trích từ plan/pinned revisions qua ba artifacts KZ-02/KZ-03; mọi trích dẫn giữ nguyên nhãn của nguồn | Đọc trực tiếp repo trong pass này |
| Local help observation | Version/help/catalog đã cài (`herdr-app 0.1.21`, `hc 0.1.23`, `omp 19.8.0`, `claude 2.1.332`, `codex-cli 0.166.0`) — chỉ chứng minh surface tồn tại | Kế thừa từ KZ-02/KZ-03; pass này **không chạy lại** binary nào |
| Runtime proof | **Không có** | Pass này không `hello`, không `events.subscribe`, không `doc.get`, không attach/read/send, không `ls/status`, không restart, không fault injection |

Hệ quả bắt buộc: mọi bảng dưới đây mô tả **hợp đồng cần implement và bằng chứng cần thu**, không mô tả hành vi đã quan sát. Trạng thái capability giữ `not_discovered`/`partially_supported`/`unsafe` đúng như nguồn.

## 2. Entity, identity và incarnation contract

Không đồng nhất năm entity ([plan:64](../plans/brief-orchestration.md), [plan:199-217](../plans/brief-orchestration.md)).

| Entity | Stable ID (kz-suv) | External ID | Incarnation / lifetime evidence | Fact owner | Khi thiếu evidence |
| --- | --- | --- | --- | --- | --- |
| CoreInstance / Machine | `core_instance_id` (local UUID) | `CoreInfo.id`, machine name | `hello` version + connection epoch + quan sát process lifetime; `CoreInfo.id` **không** là boot ID | Core | Giữ `unknown`; không suy ra restart từ connection mới |
| Space / Tab / Pane | `pane_id` nội bộ | App document id, remote prefix `machine/` | `topology_version` của document; document refresh generation | App (read-only) | Pane không có terminal vẫn là entity hợp lệ |
| TerminalSession | `terminal_id` nội bộ | Core terminal record id | **Chưa có evidence incarnation id** (U01); link pane↔terminal có thể đổi | Core | Giữ `unknown`; không bind theo pane id |
| ProcessObservation | `process_observation_id` | PID + start time + executable + cwd | PID đơn lẻ **không** là identity; cần start time/executable evidence | OS | Không adopt/send theo identity cũ (T13) |
| ProviderSession | `provider_session_id` nội bộ | OMP `--session-id`/JSONL header `id`; Claude `sessionId`; Codex `session_meta.session_id` — **static only** | Provider-native evidence; Herdr không cung cấp native session id ([herdr-capability-matrix §D07](herdr-capability-matrix.md)) | Provider bridge | Giữ `not_discovered`; không dùng OSC app/status làm identity |
| AgentExecution / Run | `execution_id` | Provider run/turn evidence nếu có | Run identity tách khỏi session và terminal | Provider bridge | Terminal id không đổi **không** chứng minh run không đổi (T15) |
| Workflow / Task / Room / ResourceOwnership / Command | kz-suv UUID | — | Journal sequence nội bộ, ownership generation | kz-suv | Không suy trạng thái task từ terminal/provider status |

Quy tắc bắt buộc:

1. External ID chỉ unique trong đúng machine/instance scope; PID không là primary key ([plan:311](../plans/brief-orchestration.md)).
2. Không tạo generation authoritative khi không xác minh được lifetime ([plan:216](../plans/brief-orchestration.md)).
3. Field thiếu evidence mang `freshness = unknown` và evidence reference, không mang giá trị mặc định ([plan:222-232](../plans/brief-orchestration.md)).

## 3. Sáu dimension trạng thái độc lập

Không dùng một enum `running/disconnected/completed` ([plan:220](../plans/brief-orchestration.md)). Mỗi dimension có state riêng + `freshness` + `last_verified_at` + evidence:

| Dimension | Giá trị hợp lệ | Nguồn chứng minh |
| --- | --- | --- |
| lifecycle (task/room) | `created → active → (suspended \| blocked) → active → completed → archived` | kz-suv workflow; `blocked` giữ uncertain commands và ownership |
| connectivity | `connected \| disconnected \| reconnecting \| unknown` | transport/kết nối adapter |
| terminal_runtime | `present \| gone \| keep \| lost \| unknown` | Core events/snapshot |
| process | `observed_running \| observed_exited \| unknown` | OS facts + identity evidence |
| agent/provider | `working \| blocked \| idle_reported \| unknown` | OSC/provider status; thiếu status **không** suy ra idle/completed ([plan:69](../plans/brief-orchestration.md)) |
| consistency | `fresh \| stale \| reconciling \| gap` | document version, seq, reconciliation state |

## 4. Recovery state machine

`healthy → suspected → disconnected → reconnecting → reconciling → (session_recovery | workflow_recovery) → healthy | degraded | manual_required` ([plan:405-428](../plans/brief-orchestration.md)).

```mermaid
stateDiagram-v2
    healthy --> suspected: heartbeat/missed/transport error
    suspected --> disconnected: confirmed loss
    suspected --> healthy: revalidated
    disconnected --> reconnecting: retry trong bound
    reconnecting --> reconciling: transport restored
    reconciling --> healthy: snapshot+refetch khớp
    reconciling --> session_recovery: provider identity cần verify
    reconciling --> workflow_recovery: checkpoint/ownership cần verify
    session_recovery --> degraded: resume không chứng minh được
    workflow_recovery --> manual_required: uncertain command / authority
    degraded --> manual_required: cần Human
```

Bắt buộc:

- Mỗi transition ghi evidence + confidence theo domain; không có cờ `recovered` dùng chung cho cả chuỗi ([plan:426-428](../plans/brief-orchestration.md)).
- Transport recovery **không** tự dispatch.
- `keep`/new shell, Core restart/process survival, OSC 7577 conditional restart và provider session resume là bốn kết quả khác nhau; không suy cái này từ cái kia.

## 5. Failure class register

Mỗi class: tín hiệu phát hiện → evidence cần → hành động tự động được phép → hành động bị cấm → owner → scenario/GAP.

| ID | Failure class | Detection | Evidence cần | Auto allowed | Cấm | Owner | Scenario/GAP |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | Core lifetime đổi / `seq` reset | snapshot `seq` regress hoặc hello lifetime khác | lifetime evidence + epoch mới | Resubscribe, snapshot/refetch, mở epoch mới | Dedup xuyên lifetime; suy thứ tự event chưa nhận | KZ-06, KZ-10 | T06 / G03 |
| F02 | Missed events / notification gap | `missed` + fresh snapshot | gap record + snapshot reconciliation | Refetch snapshot, derive lại projection | Giả backlog đầy đủ; publish ACK trước commit | KZ-06, KZ-10, KZ-15 | T08, T09 / G03 |
| F03 | Document refresh fail, terminal stream healthy | doc version không tăng / lỗi doc.get | doc coverage + pending reconciliation | Giữ topology `stale`, chặn dependent actions | Trình bày snapshot cũ như hiện trạng | KZ-10 | T17 / G08 |
| F04 | Disconnect trong command delivery | mất response sau write | attempt marker + outcome evidence | Chuyển `uncertain`, chặn resend | Auto-resend, coi `failed` để retry | KZ-12 | T05 / G05 |
| F05 | Daemon crash sau socket write, trước response/submitted | restart + unresolved marker | durable marker tồn tại | Marker → `uncertain` | Suy "chưa gửi" từ thiếu `submitted` | KZ-06, KZ-12 | T25 / G05,G09 |
| F06 | Attempt marker commit fail / crash trước write | commit error | persistence failure evidence | Không write; giữ unresolved | Bỏ fence, cấp lại authority, write tiếp | KZ-06, KZ-12 | T26 / G23 |
| F07 | Hai daemon/trigger cùng dispatch | ownership row conflict | CAS/fence token + generation | Fence loser, từ chối admission | Hai dispatch owner song song | KZ-07 | T07, T18 / G09 |
| F08 | Repeated snapshot/reconnect kích hoạt lại task cũ | trigger trùng trên snapshot lặp | trigger dedup key + ledger | Dedup, bỏ qua trigger | Re-dispatch task đã activate | KZ-12 | T16 / G09 |
| F09 | Provider không resume được / `keep` ≠ resume | resume attempt fail hoặc không có capability | per-provider resume proof | Vào `degraded`/`manual_required` | Fake recovery; dùng pane/keep làm proof | KZ-15, KZ-19 | T10 / G06 |
| F10 | Provider rerun, terminal id không đổi | run/turn evidence mới | execution identity evidence | Invalidate binding cũ, tạo execution mới | Dùng terminal id làm run identity | KZ-09, KZ-16–18 | T15 / G04 |
| F11 | Lease hết hạn, writer disposition chưa rõ | lease timeout | verified stop/quarantine evidence | Đánh dấu `unknown_writer`, giữ resource | Reassign overlapping writer chỉ vì lease hết | KZ-14, KZ-15 | T12 / G11 |
| F12 | Restore từ stale snapshot | backup manifest cũ hơn live | snapshot manifest + post-snapshot gap | Recovery mode, generation mới, chặn dispatch | Replay task chỉ từ restored ledger; coi command thiếu = chưa gửi | KZ-22 | T24, T36 / G22 |
| F13 | Durability class chưa kiểm chứng | chưa có evidence per class | process-crash / OS-power evidence riêng | Khai báo `unverified` | Dùng WAL làm durability proof; tuyên bố accepted class | KZ-06, KZ-22 | T37 / G23 |
| F14 | Human stop/revocation đua với final send boundary | revocation + in-flight attempt | serialized boundary evidence | Cancel queued, block known-unsent | Write dưới revoked authority; tự phục hồi grant | KZ-13 | T34, T35 / G21 |
| F15 | Daemon started nhưng chưa ready | process up, adapters/state chưa reconcile | readiness evidence | Trả `started` ≠ `ready` | Coi started = ready; dispatch trước readiness | KZ-05 | G14 |
| F16 | Unknown process trong pane / orphan terminal | process không khớp identity evidence | identity + ownership evidence | Giữ unknown, không adopt | Adopt/send theo stale identity; kill rộng | KZ-09, KZ-10 | T13, T22 / G04 |

## 6. Locking, fencing và ownership

| Contract | Nội dung | Trạng thái | Owner |
| --- | --- | --- | --- |
| `daemon_ownership` | Một row duy nhất: `owner_id`, `generation`, `fence_token`, `pid`, `started_at`, `lease_expires_at`; acquire bằng CAS; bump `generation` khi acquire/restore | Contract defined; mechanism **chưa chọn** (U04) | KZ-07 |
| Dispatch admission | Không admission nếu không giữ `generation` hiện tại; mọi side-effect command kiểm fence tại gateway | Contract defined | KZ-07, KZ-12 |
| Resource ownership | `ownership_mode`, `lease`, `fence_token` trên registry chung, không nằm trong room | Contract defined | KZ-14 |
| Lease expiry | → `unknown_writer`; reassign chỉ sau verified disposition hoặc quarantine | Contract defined | KZ-14, KZ-15 |
| Restore barrier | Restore bump generation, invalidate dispatch bindings, giữ coverage gap tới khi reconcile | Contract defined | KZ-22 |
| Non-guarantee | Internal fence **không** ngăn agent same-user tự ghi file; không tuyên bố sandbox ([plan:333-335](../plans/brief-orchestration.md), G10) | Contract defined | KZ-01, KZ-07 |

## 7. Timeout và queue bound contract

Mọi bound cấu hình được, có default ghi trong config schema, và phải đo khi implement. Giá trị dưới đây **không** phải default đã chọn nếu cột "Default" ghi `chưa chọn`.

| Bound | Nguồn / evidence | Default | Bắt buộc khi vượt bound |
| --- | --- | --- | --- |
| Event heartbeat | 15 s (`events.subscribe` notification) — source-supported | 15 s (theo source) | `suspected`; không suy disconnect ngay |
| Missed-event threshold | suy từ heartbeat | chưa chọn (U05) | Snapshot refetch + gap record |
| Reconnect backoff | không có trong source | chưa chọn (U05) | Bounded retry, không dispatch |
| Send quiet window | ~3 s quiet; draft người dùng ≤60 s — source-supported | theo source | Phân loại `uncertain` |
| `terminal.wait` timeout | check-in `ended:false`, không phải proof | chưa chọn (U05) | Giữ `working`/unknown, không kết luận done |
| Command queue depth / payload cap | plan §7 yêu cầu bounded | chưa chọn (U05) | Backpressure + từ chối rõ ràng |
| Attach/read scope | chọn lọc theo terminal cần phân tích | chưa chọn (U05) | Không attach toàn bộ |
| Artifact retention / redaction | plan §6.2 | chưa chọn (U05) | Từ chối ghi vượt cap |
| Readiness timeout | plan §7 (started ≠ ready) | chưa chọn (KZ-05) | Trả `not_ready` + reason |

## 8. Endpoint compatibility và negotiation

- Installed (`herdr-app 0.1.21`, `hc 0.1.23`) **không** tương đương pinned (`11ca88ff`, `0a7e36a6`): pinned có thêm `terminal.list {on}`, `terminal.attach {size_control}`, `machine.rm {ssh_only}`, error kind `denied`, `stream.*`, `network.*`; installed `hc schema` = 36 method vs pinned 49 ([herdr-runtime-map §3.2](herdr-runtime-map.md)).
- Bắt buộc: negotiate `hello`/OpenRPC version trước khi dùng method/param; capability registry ghi version + evidence + limitation; param không có trên runtime → **không dùng**, khai báo coverage thiếu.
- `terminal.list {on}` thiếu ⇒ inventory all-machine là `partially_supported`, không được trình bày như full coverage (G02).
- Error kind `denied`/protocol error ⇒ fail closed, không retry mù ([T24](../../tasks/COVERAGE.md)).
- Không dispatch nếu không xác minh required durability settings hoặc negotiation chưa đạt ([plan:290](../plans/brief-orchestration.md)).

## 9. Security decisions (không phải sandbox)

| Quyết định | Nội dung | Nguồn |
| --- | --- | --- |
| S-D1 | UDS cùng user **không** là sandbox chống malicious same-user process | [plan:327](../plans/brief-orchestration.md), G10 |
| S-D2 | Runtime dir/socket giới hạn quyền; kiểm tra existing path permission + client authorization trước dùng | [plan:322-325](../plans/brief-orchestration.md) |
| S-D3 | Không dùng `force` để vượt `blocked` (permission/câu hỏi) | [herdr-capability-matrix §D09](herdr-capability-matrix.md) |
| S-D4 | Browser không chạm raw Core socket/credentials; chỉ loopback HTTP/live-update của gateway | [plan:100](../plans/brief-orchestration.md) |
| S-D5 | Loopback ≠ authentication: kiểm Host/Origin, CSRF cho mutation, bảo vệ session, không credential trong URL/log | [plan:115](../plans/brief-orchestration.md) |
| S-D6 | Artifact filesystem có retention/redaction; SQLite giữ metadata/reference; không lưu raw output vô hạn hoặc secrets | [plan:284](../plans/brief-orchestration.md) |
| S-D7 | Approval bind action/scope/revision + authenticated actor; provider approval ≠ Human authorization | [plan:115](../plans/brief-orchestration.md), [authority-contracts §6](authority-contracts.md) |
| S-D8 | Stop chỉ trên verified target/scope; không kill rộng, không restart shared runtime | [plan:397-404](../plans/brief-orchestration.md) |

## 10. Unknowns register

| ID | Unknown | Vì sao chặn | Owner | Gate đóng |
| --- | --- | --- | --- | --- |
| U01 | Terminal incarnation id có tồn tại trong Core contract không | Không xác minh được terminal mới vs cũ sau `keep`/restart | KZ-02 → KZ-10 | Live `hello`/snapshot trên target được cấp quyền |
| U02 | `keep` thực sự giữ process nào (shell hay agent) | Không được dùng `keep` làm resume proof | KZ-02, KZ-19 | Owned target + grant |
| U03 | Send `started=false/null` phân loại thế nào | Ảnh hưởng uncertainty gate | KZ-02, KZ-12 | Owned isolated target |
| U04 | Cơ chế single-writer/fencing cụ thể (file lock / SQLite CAS / UDS lock) | KZ-05/KZ-07 không thể chốt contract vận hành | KZ-07 + Human (H5) | ADR có evidence |
| U05 | Toàn bộ bound ở §7 chưa có giá trị | Không thể test backpressure/timeout | KZ-05, KZ-08 | Config schema + đo |
| U06 | Supervision macOS (launchd hay khác) | Started≠ready, login/crash recovery chưa có cơ chế | KZ-05 + Human (H5) | ADR + bounded proof |
| U07 | SQL layer/migration (SQL migrations vs Drizzle) | KZ-06 chờ; KZ-05 không được pin trước | Human (H10) | Persistence spike |
| U08 | Provider native session/resume cho cả ba provider | G06 chưa đóng; recovery level Provider bị chặn | KZ-03 → KZ-16–19 | Provider proof có grant |
| U09 | All-machines inventory coverage | Không được claim full coverage | KZ-02 → KZ-10 | Live `terminal.list {on}` nếu có |
| U10 | Durability failure class nào đã kiểm chứng | Không được tuyên bố accepted class | KZ-06, KZ-22 | Process-crash + OS/power evidence riêng |
| U11 | Conditional Core integration approved; control edge still disabled | Capability validation, policy/permission gateway và target binding chưa proven | KZ-10/KZ-13; Lead Main | Ba conditions proven theo D-L7; không live-probe grant |
| U12 | Ba lần `hc schema` của KZ-02 có chạm shared Core không | Có thể ảnh hưởng tính hợp lệ của evidence đã thu | Main/Lead đánh giá | Xác nhận từ Main; không tự tái xác nhận |

## 11. Acceptance mapping (contract defined ≠ proven)

| Scenario | Contract ở đây | GAP | Implementation owner | Trạng thái |
| --- | --- | --- | --- | --- |
| T04 daemon crash ingestion | §6, §7 | G03,G23 | KZ-06 | Contract defined; runtime unproven |
| T05 disconnect trong delivery | §5 F04, §6 | G05 | KZ-12 | Contract defined; runtime unproven |
| T06 Core restart | §4, §5 F01 | G03 | KZ-06, KZ-10, KZ-15 | Contract defined; runtime unproven |
| T07 daemon restart | §6 | G09 | KZ-07 | Contract defined; runtime unproven |
| T10/T11 provider resume | §4, §5 F09 | G06 | KZ-15, KZ-19 | Blocked (U08) |
| T12 overlapping writer | §6 | G11 | KZ-14, KZ-15 | Contract defined; runtime unproven |
| T13 unknown process | §2, §5 F16 | G04 | KZ-09, KZ-10 | Contract defined; runtime unproven |
| T24/T36 restore | §6, §5 F12 | G22 | KZ-22 | Contract defined; runtime unproven |
| T25/T26 attempt marker | §5 F05,F06, §6 | G05,G09,G23 | KZ-06, KZ-12 | Contract defined; runtime unproven |
| T34/T35 Human stop | §5 F14 | G21 | KZ-13 | Contract defined; runtime unproven |
| T37 durability classes | §5 F13 | G23 | KZ-06, KZ-22 | Blocked (U10) |
| G14 started≠ready | §7 | G14 | KZ-05 | Contract defined; runtime unproven |

## 12. Invalidation conditions

- `herdr-app` ≠ `0.1.21` hoặc `hc` ≠ `0.1.23`, hoặc plan §1.1 pinned revision đổi.
- Plan §5/§6/§7/§9/§13/§14 đổi contract hoặc thêm/bớt GAP.
- Live evidence sau này mâu thuẫn §8 → ghi conflict, không tự tái xác nhận tài liệu này.
- [authority-contracts.md](authority-contracts.md) hoặc KZ-02/KZ-03 artifacts được sửa: các bảng dẫn xuất phải reconcile lại.

## 13. Handback

- Author: KZ-04 worker, route `kz/room-peer-lite` (selector theo argv/catalog, không tự attest), một writer cho hai path `docs/discovery/terminal-session-lifecycle.md` và `docs/discovery/integration-decisions.md`.
- Kết quả pass này: entity/identity contract, sáu dimension, recovery state machine, 16 failure class, locking/fencing, bounds, endpoint compatibility, security decisions, 12 unknowns, acceptance mapping.
- Không chạy probe, không tạo worktree, không sửa code, không đóng GAP, không tuyên bố acceptance.
- Review obligation: independent Peer + named accepting Lead (Main) theo [COVERAGE.md](../../tasks/COVERAGE.md); tài liệu này không tự cấp.
