# KZ-10 — Core, topology và OS observation adapters

- Trạng thái: **implemented — scoped partial library `observation-r1`**, independent Peer approved và Main/Lead accepted; **chưa live runtime-accepted**.
- Milestone: M2.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §3; §4; §5.3; §6.1.
- Dependencies: [KZ-02](02-m0-herdr-discovery.md), [KZ-08](08-m1-local-ipc.md), [KZ-09](09-m2-canonical-identity.md)
- GAP liên quan: G01,G02,G03,G08,G13.
- Scenario liên quan: T01,T02,T06,T14,T17.

## Phạm vi và công việc

Implement negotiated Core events/snapshots và read-only App document theo machine; version-aware opaque topology schema, OS process facts khi cần. Subscribe trước reads; remote reconnect/missed refetch docs và resync terminals. Không doc.set layout.

## Deliverables

Adapters với health/capability matrix, partial inventory và orphan/non-terminal projections.

## Implementation receipt — observation-r1

### Ownership và authority

Main là sole writer và named accepting Lead; áp dụng current-checkout exception 2026-12-18 tại `hc-ochestrator/verification-and-safety.md`, không delegate implementation. Branch `master`, base `3c73a635f145f778b4f7f536a222b21d82a040c8`. Trước sửa đã xác minh worktrees; giữ nguyên KZ-05 worktree và toàn bộ KZ-09 changes (`journal.ts`, canonical implementation/tests/docs, task 09). Scope mới chỉ `runtime/src/observation/`, `runtime/test/observation.test.ts`, `runtime/docs/herdr-observation.md`, task này. Không live Core probes, launch target, fault injection hoặc control dispatch.

### Delivered contract

- Explicit Unix read transport, bounded JSON-RPC, negotiated generation/version/Core identity/methods; separate plain subscription connection vì subscription chuyển sang notifications-only. Không tự tìm endpoint/start Core.
- Per-machine observer với independent terminal/topology health, capability evidence, partial coverage, document version và refresh generation. Subscribe trước doc reads; missed/event/heartbeat advancement resubscribe terminal snapshot + refetch document; in-flight race invalidates generation.
- Opaque document retained; pinned App schema decode, unknown schema fail-closed; nested topology, orphan/non-terminal/unmapped projections. Không `doc.set` hoặc layout mutation. Terminal facts không bị hạ vì topology failure.
- Canonical identity/facts/mapping history, stale marking và new epoch khi reconnect. Dependent target gate chặn stale/unresolved/non-terminal/finished targets; đây không phải authorization grant.
- Explicit local PID OS observation bằng bounded `ps`, PID + start-time identity (second resolution), lookup failure unknown; không suy provider/session/agent.
- Consumer contract/limits: [herdr-observation.md](../runtime/docs/herdr-observation.md).

### Checks và coverage

Sau code/test edit cuối: `cd runtime && npm run typecheck` **PASS**; `npx vitest run test/observation.test.ts test/canonical.test.ts` **PASS — 28 tests (22 observation + 6 canonical), 480 ms**. Isolated Unix protocol-contract server là test fixture, không evidence installed runtime support. Local OS self-PID lookup chạy thật trong test. Không whole suite hoặc shared-runtime mutation.

Executable coverage: subscribe-before-read; topology unavailable/unknown schema; missing doc capability; failed subscription no doc read; finished target gate; missed/remote-establishment signal; event + heartbeat resync; read race; disconnect/reconnect epoch; partial inventory not closure; machine namespace collisions; opaque null doc; invalid/deep topology bounds; PID identity; transport response bound/disconnected requests. T01/T02/T06/T14/T17 chỉ đạt adapter contract scope; provider/output observer effects, all-machine/live remote behavior thuộc dependent tasks/runtime gate.

### Candidate hashes (SHA-256)

| Path | Hash |
| --- | --- |
| `runtime/src/observation/core.ts` | `410e2097ebadfd997509635c22baabe07722b25ee7b312e21f12bfd05af354d5` |
| `runtime/src/observation/herdr.ts` | `c13eb1902b0dbed252a2c4198be432ed1d8b5807095af615e64730e3fccc3c13` |
| `runtime/src/observation/process.ts` | `1468896b2e4f2bf27e8fabfc20d17a3e2856f0699d3440673e3e141541a04a72` |
| `runtime/test/observation.test.ts` | `da1570812e92e10bec731e18e07c3aac5e01fc71fa7b4f9a9a5b4385152979b5` |

Canonical atomic-batch delta `runtime/src/persistence/canonical.ts`: SHA-256 `32859d265472eccfaa59247f02ebe47cce3cdc03e2a40e254e8d127b22460a97`. Scope mở rộng trực tiếp để loại bỏ partial durable projection; không sửa contracts identity của KZ-09.

### Review và limits

Peer round 1: **CHANGES_REQUESTED** — unsupported `hello.name` và option-set-dependent raw topology không chứng minh visible mapping. Đã bỏ unsupported param; option-dependent nodes fail-closed, giữ opaque doc và healthy terminals, thêm regression check. Các body từng bị reader elide được yêu cầu đọc lại theo bounded ranges trong final-delta review. Candidate source formatting changed during session; hashes trên pin đúng bytes đã kiểm tra cuối.

Peer round 2: **CHANGES_REQUESTED** B2/B3/B4 — projection success trước persistence loops, version/generation mới lẫn panes cũ khi decode fail, và bỏ sót `Node.floating`. Đã commit success fields sau loops, clear projected panes/version/generation trên failure, giữ opaque doc, gate non-empty floating như unavailable topology. Regression tests cho floating terminal và persistence rejection đều PASS; không nâng partial projection thành full App support.

Peer round 3: **CHANGES_REQUESTED** M1 — từng canonical mutation commit riêng có thể để lại fresh partial mapping khi persistence lỗi giữa refresh. Đã thêm synchronous staged `CanonicalRegistry.batch`, một journal commit cho terminal/projection/invalidation; rollback bỏ staged state. Commit-failure regressions inject tại `journal.ingest`, đọc lại durable snapshot/latest mappings, và kiểm tra notification không throw. Khi durable invalidation thất bại, durable history cũ không thể được ghi stale; in-memory gate đóng. Consumer khác phải kiểm tra continuity/current observer health, không coi historical freshness là live authority.

Final Peer verdict: **APPROVED for scoped partial library**, M1 batch/disconnect paths closed, conditional on documenting outage history, missing disconnect receipt, no auto refresh/reconnect and floating/options fail-closed. Main/accepting Lead accepts this scope after those limitations were documented in `runtime/docs/herdr-observation.md`. Final verdict evidence: `/tmp/kz10-verdict-final.png`. Không coi approval này là installed-runtime acceptance. Disconnect commit failure regression, refresh-only rollback và full observer batch paths đã được kiểm tra.

Independent interactive Peer `t1vf`, pane `pc8702d524332b638e24b158f92d417a7`, model selected `kz/room-peer`, thinking `high`; required capability independent review; no recursive delegation. Route follows `hc-ochestrator/runtime-compatibility.md`. Main không approve permission UI thay Human; blocked bash request được cancel và reviewer được hướng dẫn read-only review.

Không claim daemon auto-enable/live endpoint acceptance, global inventory complete, authoritative closure, replay, remote network transport, provider identity hay dispatch readiness. Mỗi remote machine cần explicit separately bound connection; không gửi param `on` không tồn tại trong `events.subscribe`. Invalidate source/runtime claims khi endpoint/Core/machine/schema/version/binding thay đổi, reconnect/gap hoặc candidate hash đổi. Full-runtime acceptance vẫn phụ thuộc authorized capability validation của KZ-02.

### Peer cleanup receipt

Theo explicit Human grant: `herdr-app do pane.close --pane pc8702d524332b638e24b158f92d417a7` trả `ok: true` (command đóng pane và kết thúc terminal/session `t1vf`). `herdr-app ls` sau đó không còn pane/terminal này; Main và các terminal không liên quan được giữ nguyên.

## Acceptance

Terminal snapshot và App doc không giả atomic; topology failure không hạ healthy terminal facts; dependent controls bị gate khi target mapping stale.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
