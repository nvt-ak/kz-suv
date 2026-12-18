# Integration decisions và implementation handoff — M0 / KZ-04 (m0-r2)

Trạng thái: **specification draft, documentation-only**, chưa technical acceptance, chưa runtime-accepted. Không phải grant launch/control/fault-injection/publication. Không GAP nào được đóng bởi tài liệu này.

Nguồn contract: [plan §4.2](../plans/brief-orchestration.md), §7, §9.1–9.2, §11, §14; [COVERAGE.md](../../tasks/COVERAGE.md); [authority-contracts.md](authority-contracts.md); [verification-and-safety.md](../../hc-ochestrator/verification-and-safety.md).

Bổ sung [terminal-session-lifecycle.md](terminal-session-lifecycle.md) để đủ 5 discovery outputs §4.2 (ba artifacts còn lại: [herdr-capability-matrix.md](herdr-capability-matrix.md), [herdr-runtime-map.md](herdr-runtime-map.md), [provider-capability-matrix.md](provider-capability-matrix.md)).

## 1. Ranh giới bằng chứng

### Current revision recovery-r1

Main tiếp nhận documentation candidate từ baseline m0-r2; các observations, proposed decisions và implementation-handoff sections bên dưới là historical baseline, không phải current inventory. KZ-01 và KZ-02 đã technical-accepted ở phạm vi documentation, không runtime. Conditional Core integration được Human duyệt không mở control: capability validation, permission gateway và target binding vẫn bắt buộc; không grant provider probe/fault injection/service loading.

`runtime/package.json` hiện tồn tại với TypeScript, Zod, Pino, Vitest và lockfile; các câu “manifest chưa tồn tại” trong §5/§8 là historical observations, không quyết định hiện hành. Runtime bootstrap candidate không tự đóng supervision hay durability gates; KZ-05 receipt quyết định current implementation acceptance. Giữ Node 24.15.0, không đổi stack hay SQL layer trong documentation reconciliation.

Toàn bộ là **contract/decision proposal** trích từ plan và artifacts KZ-01/02/03 đã đọc; không có probe nào được chạy trong pass này; không tuyên bố runtime proof nào. Evidence level của từng decision ghi rõ trong cột "Evidence level".

## 2. Quyết định persistence và storage (theo plan §6.3)

| ID | Decision | Nội dung | Evidence level | Owner | Gate / invalidation |
| --- | --- | --- | --- | --- | --- |
| D-P1 | Database path | `~/.local/share/kz-suv/kz-suv.db`; WAL files cùng thư mục | Proposed (plan:287) | KZ-06 | Path đổi khi Human/OS quyết khác |
| D-P2 | SQLite settings | `journal_mode=WAL`, `synchronous=FULL` trên **mọi** writer connection, `foreign_keys=ON`, `busy_timeout` cấu hình được | Proposed (plan:289) | KZ-06 | Phải verify runtime mỗi connection; không dispatch nếu không verify được |
| D-P3 | Transaction boundary | Event + projection + ingestion cursor commit **cùng** một transaction; publish local event/ACK **chỉ sau** commit | Proposed (plan:290) | KZ-06, KZ-08 | Crash trước commit không được báo durable |
| D-P4 | Migration | Versioned migrations; backup trước migration rủi ro | Proposed (plan:289) | KZ-06 | SQL layer/migration chưa chọn (H10/U07) |
| D-P5 | Durability contract | Phân biệt transaction atomicity / daemon-process crash / OS-power loss; cam kết có điều kiện (filesystem tôn trọng SQLite sync); không bảo đảm trước media failure / restore backup cũ | Proposed (plan:291) | KZ-06, KZ-22 | Mỗi failure class cần evidence riêng (T37, G23); WAL không phải proof |
| D-P6 | Backup | SQLite-consistent snapshot + manifest (schema, journal position, artifact coverage, thời điểm); không copy riêng main DB đang WAL | Proposed (plan:293) | KZ-22 | Restore ≠ restart; xem D-R4 |
| D-P7 | Restore recovery mode | Sau restore: generation ownership mới, invalidate dispatch bindings, giữ post-snapshot gap, reconcile grants/revocations/ownership/commands trước khi mở dispatch | Proposed (plan:293) | KZ-22 | Command thiếu trong backup **không** là evidence chưa gửi (T36) |
| D-P8 | Schema groups | Runtime (`schema_migrations`, `machines/core_instances`, `adapter_health`, `connection_epochs`); Topology (`workspaces`, `tabs`, `panes`, `topology_versions`, mapping history); Sessions (`terminal_sessions`, `process_observations`, `provider_sessions`, …); Control (`commands`, `workflow_triggers`, `resource_ownership`, `daemon_ownership/fencing`) | Proposed (plan:295-302) — danh sách **không** phải migration hoàn chỉnh | KZ-06 | Reconcile với KZ-09 khi định nghĩa entity |
| D-P9 | Uniqueness | External ID unique trong machine/instance scope; journal event id và aggregate sequence unique; command idempotency key chỉ dedup local submission | Proposed (plan:308-311) | KZ-06, KZ-09, KZ-12 | Không diễn giải thành target-side exactly-once |
| D-P10 | Artifact storage | SQLite giữ metadata/reference; filesystem giữ diagnostic artifacts có retention/redaction; không raw output vô hạn/secrets mặc định | Proposed (plan:284) | KZ-11, KZ-06 | Bound retention chưa chọn (U05) |

## 3. Quyết định locking / fencing / operational lifecycle

| ID | Decision | Nội dung | Evidence level | Owner | Gate |
| --- | --- | --- | --- | --- | --- |
| D-L1 | Single dispatch owner | Một `daemon_ownership` row, acquire CAS, bump `generation`, `fence_token`; hai startup đồng thời ⇒ một loser bị fence | Proposed (plan:329-331) | KZ-07 | Cơ chế cụ thể chưa chọn (U04, H5) |
| D-L2 | Gateway fence | Command gateway + resource reassignment kiểm fence/generation trước admission và trước side-effect socket write | Proposed (plan:331, §9.1) | KZ-07, KZ-12 | — |
| D-L3 | Lease ≠ stop proof | Lease timeout không chứng minh writer cũ dừng; cần verified disposition/quarantine trước reassign | Proposed (plan:427) | KZ-14, KZ-15 | — |
| D-L4 | Started ≠ ready | Daemon process started không đồng nghĩa adapters healthy, state reconciled hoặc dispatch ready; trả `started` và `ready` tách biệt kèm reason | Proposed (plan:336) | KZ-05 | G14; supervision chưa chọn (U06) |
| D-L5 | Browser lifecycle độc lập | UI đóng không dừng daemon; provider đổi không mất journal/grants/checkpoints | Proposed (plan:336, ADR-012) | KZ-05, KZ-23 | — |
| D-L6 | Supervision macOS | Cần ADR có evidence cho startup/login/crash recovery; chưa chọn launchd hay khác | Open (plan:335, H5) | KZ-05 + Human | Bằng chứng bounded trên máy này |
| D-L7 | Control edge chưa mở | Human đã conditionally reconcile published Core integration; control vẫn disabled đến khi capability validation, permission gateway và target binding proven | Conditional decision; not runtime proof | KZ-01/10/13 | Không chặn skeleton KZ-05; không grant live probes |

## 4. Quyết định command/trigger/endpoint (tóm tắt; chi tiết ở [terminal-session-lifecycle.md](terminal-session-lifecycle.md))

| ID | Decision | Evidence level | Owner |
| --- | --- | --- | --- |
| D-C1 | Durable pre-write attempt marker trước mọi side-effect socket write; commit fail ⇒ không write | Proposed (plan:385-393) | KZ-06, KZ-12 |
| D-C2 | Sau restart: mọi unresolved attempt không có outcome → `uncertain`, không auto-resend, kể cả crash trước write/submitted | Proposed (plan:387) | KZ-12 |
| D-C3 | `submitted` không chứng minh nhận/thực thi; delivery và execution là hai dimension riêng | Proposed (plan:385) | KZ-12 |
| D-C4 | Trigger dedup chống snapshot/reconnect kích hoạt lại task cũ | Proposed (plan:391) | KZ-12 |
| D-C5 | Negotiate `hello`/OpenRPC version; method/param không có trên runtime thì không dùng; coverage thiếu khai báo rõ | Proposed (plan §3, §7) + KZ-02 §3.2 | KZ-10 |
| D-C6 | Revocation serialize với admission và final send boundary; marker commit không cấp quyền gửi bất chấp revocation | Proposed (plan:397-404) | KZ-13, KZ-12 |

## 5. Quyết định stack và dependency

| ID | Decision | Nội dung | Evidence level | Owner | Gate |
| --- | --- | --- | --- | --- | --- |
| D-S1 | Runtime | Node.js `24.15.0` đã pin trong `.tool-versions`; máy này quan sát `node --version` = v24.15.0; TypeScript modular monolith | Proposed (plan:623); version observed local | KZ-05 | Không thay đổi `.tool-versions` nếu chưa có authority |
| D-S2 | Validation/logging/test | Zod, Pino (log có redaction), Vitest; typed internal events | Proposed (plan:623) | KZ-05 | Chưa pin dependency nào: **chưa có `package.json`/`tsconfig.json`/lockfile** trong repo (quan sát pass này) |
| D-S3 | Dependency pin | Chưa chọn/pin; quyết định trong manifest khi implementation được phép | Open (plan:623, H10) | KZ-05 | Manifest chưa tồn tại |
| D-S4 | SQL layer | SQL migrations trực tiếp hoặc Drizzle sau persistence spike | Open (H10) | KZ-06 + Human | Middleware/projection phụ thuộc lựa chọn này |
| D-S5 | Không thêm hạ tầng | Không Temporal/Redis/NATS/Kafka khi chưa có nhu cầu chứng minh | Proposed (plan:623) | KZ-05 | — |
| D-S6 | Runtime layout | `~/.local/share/kz-suv/{kz-suv.db, logs/, artifacts/, snapshots/, runtime/daemon.sock}`; runtime dir/socket hạn chế quyền | Proposed (plan:317-325) | KZ-05, KZ-08 | Kiểm tra existing path permission + client auth |

## 6. ADR status (không đổi nhãn của nguồn)

ADR-001…011 là **proposal**; ADR-012 chỉ chốt **hướng** localhost web dashboard, chưa phải acceptance/launch ([authority-contracts §3](authority-contracts.md)). KZ-04 không tuyên bố ADR nào được chấp nhận.

## 7. Contract dependency map (bổ sung cho [authority-contracts §4](authority-contracts.md))

| Contract | Owner chính | Phụ thuộc | Trạng thái |
| --- | --- | --- | --- |
| Entity/identity contract | KZ-09 | KZ-02 (D03/D04), KZ-06 schema | Contract defined (§2 lifecycle doc); runtime unknown |
| Failure class register | KZ-04 (đây) → KZ-06/10/12/15/22 | Evidence per class | Contract defined; runtime unproven |
| Bounds/timeouts | KZ-05, KZ-08 | Config schema + đo | Open (U05) |
| Fencing mechanism | KZ-07 | H5/U04 | Open |
| Supervision | KZ-05 | H5/U06 | Open |
| Restore recovery | KZ-22 | D-P6/D-P7 | Contract defined; runtime unproven |

## 8. Implementation handoff — KZ-05 (Daemon lifecycle, configuration và supervision)

Đây là **handoff đề xuất**, không phải grant. Mọi bước dưới đây chờ Main gán scope và Human/worktree authority.

### 8.1 Worktree / base

- Repo: `/Users/nvt/Documents/Workspace/kz-suv` (root). Quan sát pass này: branch `master`, HEAD `7279d6d258503c33448d39fc0b236389c74bcf10`, **worktrees hiện có: chỉ main checkout**; `.worktrees/` tồn tại và rỗng; `git status`: `M docs/plans/brief-orchestration.md` (đã sửa trước pass này, không phải của KZ-04), `?? docs/discovery/`, `?? tasks/`.
- Dedicated worktree phải được tạo/verify bởi Main (hoặc người được giao) trước khi launch writer code, theo [verification-and-safety.md](../../hc-ochestrator/verification-and-safety.md): không sửa code trong main checkout, không stash/reset/switch branch đang chiếm.
- Đề xuất: worktree riêng cho KZ-05 dưới `.worktrees/kz-05-…` (hoặc vị trí Main chọn), base từ commit có chứa docs/tasks hiện tại (hiện **chưa** commit: `docs/discovery/` và `tasks/` đang untracked) — cần Main quyết base ref trước khi tạo worktree.
- Ownership resources ngoài file: chưa có port/DB/service nào được cấp; KZ-05 chỉ được dùng runtime dir test cô lập dưới thư mục tạm, không chạm `~/.local/share/kz-suv/` thật cho tới khi có authority.

### 8.2 Owned code paths (dự kiến, chưa tồn tại)

| Path | Vai trò | Ghi chú |
| --- | --- | --- |
| `package.json`, lockfile, `tsconfig.json` | Manifest + scripts | Chưa tồn tại; pin dependency cần authority (D-S3) |
| `src/daemon/main.ts` (hoặc entrypoint tương đương) | Runtime entrypoint | — |
| `src/config/` | Config schema (Zod) + validate | Paths theo plan §7 |
| `src/logging/` | Pino structured redacted logs | Không ghi secrets/credentials |
| `src/lifecycle/` | `start`/`status`/`stop`/`config`/`logs` + readiness | Started ≠ ready (D-L4) |
| `tests/` | Vitest cho các edge case bên dưới | — |
| `docs/adr/` (nếu Main đồng ý) | ADR supervision | Cần evidence trước khi chốt |

Không path nào thuộc KZ-06 trở đi (schema SQLite chi tiết, journal, gateway UDS, ledger) — KZ-05 chỉ tạo skeleton chạm tới những phần đó khi Main mở scope.

### 8.3 Manifest / checks (chưa tồn tại, chỉ liệt kê khi implementation được phép)

- `package.json` scripts: `typecheck` (`tsc --noEmit`), `lint` (nếu chọn), `test` (`vitest run`), `build` (`tsc`) — chưa có manifest nên chưa chạy được check nào.
- Checks tối thiểu phải chạy sau khi implement: `node --version` khớp `24.15.0`; config validation reject/accept; `start` trả trước khi `ready`; readiness gate; `stop` chỉ dừng process thuộc ownership hiện tại; hai lần start đồng thời ⇒ không hai dispatch owner (chờ KZ-07); không restart Herdr shared runtime.
- Test cô lập: dùng HOME/XDG tạm, không chạm `~/.local/share/kz-suv` thật, không mở socket Core.

### 8.4 Unresolved gates trước khi KZ-05 code được viết

| Gate | Blocker | Cần ai |
| --- | --- | --- |
| G-A | Worktree dedicated chưa tồn tại; base ref chưa chốt (docs/tasks đang untracked) | Main |
| G-B | Manifest/dependency pin chưa tồn tại; cần authority thêm dependency | Main + Human (nếu policy yêu cầu) |
| G-C | Supervision mechanism (launchd hay khác) chưa chọn + ADR evidence (U06) | KZ-05 + Human (H5) |
| G-D | Fencing mechanism chưa chọn (U04) — KZ-05 không tự chọn thay KZ-07 | KZ-07 |
| G-E | SQL layer/migration chưa chọn (U07/H10) — chờ persistence spike | KZ-06 + Human |
| G-F | Conditional Core integration approved (D-L7/U11); capability validation, policy/permission gateway và target binding phải proven trước control; không live-probe grant. Không chặn skeleton không mở control | KZ-10/KZ-13; Lead Main |
| G-G | Bounds/timeout defaults chưa có (U05) — config schema phải để tham số hoá, không hardcode không có căn cứ | KZ-05 + KZ-08 |
| G-H | `.tool-versions` đã pin Node 24.15.0 nhưng chưa có manifest; cần xác nhận không sửa `.tool-versions` | Main |

### 8.5 Điều KZ-05 **không** được làm theo tài liệu này

- Không chạy hai dispatch owner; không stop/restart Herdr shared runtime; không mở Core control edge; không sửa policy/credentials/config ngoài scope; không tự chốt ADR supervision khi chưa có evidence; không tuyên bố G14 đã đóng.

## 9. Unknown / pending / blocked

| ID | Item | Trạng thái | Đóng bằng |
| --- | --- | --- | --- |
| X1 | Toàn bộ runtime proof cho D01–D12 | blocked (policy/authority) | Bounded probe trên target được cấp quyền |
| X2 | Conditional Core integration (D-L7/U11) | Control disabled đến khi capability validation, policy/permission gateway và target binding proven; không live-probe grant | KZ-10/KZ-13; Lead Main |
| X3 | Supervision macOS + fencing mechanism | open | ADR có evidence |
| X4 | SQL layer/migration + dependency pin | open | Persistence spike + authority |
| X5 | Provider activation/resume/ack cho cả ba provider | blocked | Provider proof có grant |
| X6 | Ba lần `hc schema` của KZ-02 (có thể chạm shared Core) | unresolved — Main/Lead đánh giá | Xác nhận từ Main |

## 10. Checks cho tài liệu này

- Chỉ hai file thuộc quyền ghi của KZ-04 được tạo: `docs/discovery/terminal-session-lifecycle.md`, `docs/discovery/integration-decisions.md`.
- Không chạy binary provider/Core, không kết nối socket, không tạo worktree, không sửa code, không đổi `.tool-versions`.
- Kiểm tra sau lần sửa cuối: link tương đối tồn tại, không dòng bảng hỏng, `git status --short` không có thay đổi nào ngoài hai path trên và các thay đổi đã có trước pass (`docs/plans/brief-orchestration.md` modified, `docs/discovery/`/`tasks/` untracked).

## 11. Invalidation conditions

- Plan §6/§7/§9/§14 hoặc [authority-contracts.md](authority-contracts.md) đổi.
- Manifest/dependency/toolchain đổi sau khi implementation bắt đầu.
- Bất kỳ evidence runtime nào mâu thuẫn contract ở trên → ghi conflict, không tự xác nhận.

## 12. Handback

- Author: KZ-04 worker, route `kz/room-peer-lite` (selector theo argv/catalog, không tự attest).
- Deliverables: hai discovery outputs trong scope; handoff KZ-05 kèm gates, owned paths dự kiến, manifest checks chưa tồn tại, unknowns.
- Chưa có independent Peer review, chưa technical acceptance; Main là accepting Lead. Không GAP nào được đóng.
