# KZ-09 — Canonical identity, freshness và registries

- Trạng thái: **implemented — scoped technical acceptance**, candidate `canonical-r1`. Independent Peer `t1vd` **APPROVED**; Main sole writer và named accepting Lead chấp nhận canonical registry/read-model scope. Reviewer session đã kết thúc và pane đã đóng. Chưa claim live adapter integration hoặc full-runtime acceptance.
- Milestone: M2.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.1–5.3; §6.3.
- Dependencies: [KZ-02](02-m0-herdr-discovery.md), [KZ-06](06-m1-sqlite-journal.md)
- GAP liên quan: G04,G08.
- Scenario liên quan: T13,T14,T15.

## Phạm vi và công việc

Implement stable/external IDs, machine/Core identity, lifetime evidence và connection epoch; pane/terminal/process/native session/execution là entities riêng. Fields mang source/times/freshness/coverage/gap/evidence; unknown khi thiếu identity.

## Deliverables

Canonical registries/projections và reconciliation interfaces; mapping history/versioning.

## Implementation receipt — canonical-r1

### Ownership và candidate

Base `3c73a635f145f778b4f7f536a222b21d82a040c8`, branch `master`, checkout sạch trước triển khai; verified worktrees gồm checkout này và KZ-05 riêng. Áp dụng Human-approved current-checkout exception 2026-12-18 tại `hc-ochestrator/verification-and-safety.md`: Main implement tuần tự, không delegate code. Không sửa scope worktree khác. Main là accountable writer và named accepting Lead; independent Peer chỉ review read-only qua `herdr-app`.

Candidate SHA-256:

| File | SHA-256 |
| --- | --- |
| `runtime/src/persistence/canonical.ts` | `26d71ccf1b5014689d0c62343842e0c5f36084149a09df993c9c611c3c18886d` |
| `runtime/src/persistence/journal.ts` | `8e7528e7857610cb1edcdcc1474751220867b9a7f4e896bad48de5b85f4c6e14` |
| `runtime/test/canonical.test.ts` | `653333092b523e0c9c3618f06b585215cfe7d6d76356d64190424d99a2302d4e` |

### Delivered contracts

- `journal.canonical`: canonical stable UUID/external-ID registry với machine/Core scope, optional evidenced terminal incarnation, distinct pane/terminal/process/native session/execution entities; unknown khi thiếu identity evidence, numeric PID-only không thành verified process identity.
- Connection epochs độc lập stable Core ID và observed lifetime/evidence. Reconnect không tự suy luận restart. Native session có thể map từ process mới; execution IDs vẫn riêng.
- Source-separated fact dimensions và provenance; không global last-write-wins, reject older same-source observation. Event history giữ accepted observations; mapping history append-only/versioned.
- Reconciliation records giữ document version, refresh generation, terminal resync/document refetch, coverage/gap. New connection/disconnect invalidates status; partial/offline không closure. Explicit authoritative removal có freshness/coverage gate.
- Registry snapshot và journal event commit cùng existing ingestion transaction, không thêm writer/DB connection hoặc duplicate SQL registry. Existing topology schema là foundation KZ-06; canonical snapshot là read model được chọn cho KZ-09, không promote các bảng chưa populated thành authoritative inventory.
- Consumer contract: [canonical-identity.md](../runtime/docs/canonical-identity.md).

### Checks thực chạy sau code edit cuối

Trong `runtime/`:

```sh
npm run typecheck
npm run build
npx vitest run test/canonical.test.ts test/persistence.test.ts test/durable-boundaries.test.ts test/ipc.test.ts test/lifecycle.test.ts
```

Result: typecheck/build PASS; **5 files, 65 tests PASS** (canonical 6, persistence 4, durable boundaries 10, IPC 7, lifecycle 38). Runtime 2.54s. Canonical cases chạy: machine/Core scoping; missing identity/PID unknown; T13/T14 lifetime versus stable ID versus reconnect; T15 native resume/process replacement và distinct runs; mod/orphan mapping; cross-machine/wrong-kind rejection; source conflict/order/provenance; partial inventory/removal authority; reconciliation refresh/reconnect; reopen durability và mapping versions. npm báo existing config warnings, không check failure.

### Independent review và Lead acceptance

Peer terminal `t1vd`, pane `p8e127dacd4c01e676a3035b3a10d261a`, split từ verified Main pane trong current Main tab. Selected OMP `kz/room-peer`, thinking `high`, interactive read-only tools `read`; required capability independent review. Không recursive delegation. Peer đọc task/source/code/tests, verdict **APPROVED**, `REVIEW_DONE`; coverage static review, không tự chạy checks hoặc chứng minh live adapters. Main kiểm tra verdict trên visible terminal surface và chấp nhận scoped technical implementation.

Human đã yêu cầu cleanup reviewer liên quan: sau verdict/idle, `herdr-app do pane.close` trên đúng owned pane trả `{ "ok": true }`; inventory sau cleanup không còn `t1vd`, Main `t1tb` vẫn giữ nguyên. Session kết thúc cùng terminal theo pane.close contract. Không đóng unrelated peers/panes.

### Coverage, limits và invalidation

G04/G08 có canonical contract + executable evidence; không đóng toàn bộ discovery/runtime GAP. KZ-10/provider bridges chưa supply live inventory, không claim live Core restart detection hoặc runtime reconciliation. Evidence là adapter trust boundary, không tự chứng thực external claims. Freshness metadata không có automatic wall-clock TTL; consumer phải refresh khi stale/gap. Single aggregate/full registry snapshot mỗi mutation: chưa đo large-inventory throughput; không claim performance at scale. Dispatch vẫn cần authority, target binding và fencing riêng; `reconciliationStatus` không cấp quyền dispatch. Process-crash/OS-power acceptance giữ obligation riêng KZ-06.

Invalidate candidate acceptance nếu code/hash đổi; invalidate upstream identity/freshness claims khi machine/source/provider identity hoặc versions đổi, gap/reconnect xuất hiện, evidence bị thu hồi hoặc conflict chưa reconcile. Reconnect bắt buộc terminal resync + document refetch trong epoch mới, không reuse old reconciliation.

## Acceptance

PID không session ID; Core stable id không boot id; connection không chứng minh restart; partial inventory không closure.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
