# KZ-08 — UDS gateway và bounded protocol

- Trạng thái: **implemented — scoped technical acceptance**, candidate `ipc-r2`. Independent Peer `t1vb` và final-delta Peer `t1vc` **APPROVED**; Main sole author và named accepting Lead chấp nhận phạm vi local IPC đã kiểm thử. Cả hai reviewer sessions đã kết thúc và panes đã đóng. Current-checkout exception 2026-12-18 áp dụng. Không claim full-runtime acceptance hoặc live Core dispatch.
- Milestone: M1/M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §7; ADR-012.
- Dependencies: [KZ-05](05-m1-runtime-bootstrap.md), [KZ-06](06-m1-sqlite-journal.md), [KZ-07](07-m1-daemon-ownership.md)
- GAP liên quan: G09,G10,G14.
- Scenario liên quan: T24.

## Phạm vi và công việc

Implement daemon.sock với directory/socket permissions, client auth và protocol negotiation; đầy đủ message envelope/families §7. Bounded payload/queue, backpressure, local dedup, heartbeat/timeouts, resubscribe và snapshot/replay contracts.

## Deliverables

Authenticated local IPC API; documented version/bounds/errors và consumers contract.

## Implementation receipt — ipc-r2

### Ownership, authority và candidate

Human yêu cầu hoàn thiện KZ-08 và kết thúc reviewer sessions/panes liên quan khi implemented. Base `4ef8380d782884b41960653fb0ffcfae25a0dd4d`, branch `master`; checkout sạch trước triển khai. Áp dụng Human-approved current-checkout exception trong `hc-ochestrator/verification-and-safety.md`, không tạo worktree mới hoặc delegate implementation. Main là sole writer/integration owner và named accepting Lead. Không launch daemon trên data thật, không install/load service, không fault injection hoặc live Core control.

Candidate identity: [content hashes](../docs/discovery/kz08/ipc-r2.sha256). Contract nguồn đã đọc: plan §7, ADR-012, COVERAGE G09/G10/G14 và T24; dependency receipts KZ-05/06/07. KZ-05 supervision và KZ-06 crash/power acceptance vẫn mở.

### Delivered contract

- Real `runtime/daemon.sock` bind trước readiness; directory/socket/token permissions kiểm tra fail closed, existing socket path không tự xóa. Private local bearer token, source binding và version negotiation; same-user **không phải sandbox**, không claim peer-UID attestation từ Node.
- Protocol v1 đầy đủ envelope và families; strict payload/direction validation, bounded UTF-8 NDJSON frames, bounded clients/output queue, backpressure pause/drain, heartbeat/timeouts configurable qua JSON `ipc`.
- Durable local receipt/dedup migration 7; ACK/result chỉ sau COMMIT; duplicate reconnect giữ receipt, key/content conflict fail closed. `record.intent` và reconcile request chỉ ghi durable pending request; không giả thực hiện Core command/reconciliation. KZ-12/13/15 sở hữu dependent execution gates.
- Snapshot + global watermark trong read transaction, append-only journal replay theo exclusive cursor; aggregate snapshot không phải global snapshot. Consumer reconnect/resubscribe từ applied cursor, không tự retry commands; optional disconnect callback. Restore/replaced journal phải invalidate saved cursors.
- Redacted public event/snapshot payloads; gateway không có Core connection/credential proxy. Producer không được persist arbitrary unclassified raw credentials; same-user filesystem access nằm ngoài boundary.
- Consumer/version/bounds/error/limitations contract: [local-ipc.md](../runtime/docs/local-ipc.md).

### Checks thực chạy sau code edit cuối

`runtime`: `npm run typecheck` PASS; `npm run build` PASS; `npx vitest run test/ipc.test.ts test/config.test.ts test/lifecycle.test.ts test/continuation.test.ts test/cleanup.test.ts test/fixr3.test.ts test/persistence.test.ts test/persistence-schema.test.ts test/migration-backup.test.ts test/durable-boundaries.test.ts test/ownership.test.ts` **107/107 PASS, 11 files**, 2.71s (Node 24.15.0).

IPC tests chạy real temporary UDS + SQLite: wrong token/version/source binding; no ACK on locked writer transaction; commit-visible receipt and reconnect dedup/conflict; forbidden Core action; ordered replay, redacted snapshot/watermark và reconnect applied cursor; future cursor; malformed/oversized/fragmented input; insecure token/directory; existing socket refusal; silent-client expiry, max clients và queue disconnect. Lifecycle caller verifies localIpc readiness, dispatch still unavailable. Migration fixture updated to remove migration-7 table when simulating old schema. Initial check caught stale upgrade fixture (`ipc_receipts already exists`), fixed and rerun green. npm emits existing environment/user-config warnings (`python`, `//scope`, `//registry`), not test failures.

### Review, coverage và invalidation

Independent Peer `t1vb`, interactive `kz/room-peer`, selected thinking high, read-only through `herdr-app`: **APPROVED**, zero blocking findings, `REVIEW_DONE`; [observed report](../docs/discovery/kz08/peer-r1.png). Its session/pane ended using owned `pane.close`. Final delta reviewer `t1vc`, cùng interactive route/model/read-only setting, **APPROVED**, `REVIEW_DONE`; [observed report](../docs/discovery/kz08/peer-r2.png) xác nhận lifecycle opening/close guard, readiness output và consumer disconnect signal. Peer reports cite Main-run checks, không phải independent rerun. Main accepting Lead chấp nhận scoped candidate sau đối chiếu source và 107/107 integrated tests. `pane.close` đã kết thúc session và đóng pane của cả `t1vb`/`t1vc`; subsequent `herdr-app ls` trả `[]` cho hai terminal IDs. Main pane giữ nguyên; không đụng peers/panes khác. Selected thinking high là CLI setting, không claim independent runtime attestation. Thay đổi route/model/config hoặc code liên quan invalidate affected evidence.

Scoped acceptance không đóng T24 backup/restore/history/artifact/recovery-barrier obligations của KZ-22, web auth của KZ-23, live Core command policy/fencing/ledger của KZ-12/13 hoặc KZ-05 supervision. Không claim OS-power/process-crash acceptance. G09/G10 chỉ có local IPC portion evidence; G14 supervision vẫn mở. Protocol, auth, redaction, queue limits, journal schema/replacement, lifecycle hoặc candidate code thay đổi invalidate affected checks/review. Integration/release/Human acceptance không được suy ra từ Peer approval.

## Acceptance

No ACK before commit; same-user UDS không sandbox; client không truy cập raw Core credentials; permission/protocol errors fail closed.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
