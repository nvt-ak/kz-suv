# KZ-06 — SQLite schema, migrations và durable ingestion

- Trạng thái: **implemented — scoped technical acceptance; pending authorized process-crash / OS-power validation, chưa full-task runtime-accepted**. Candidate `sqlite-r1` trên base `ef7c8bfaddc52e33f8d0e3caca5f266f13619281`, current-checkout implementation exception. Main sole author/integration owner và accepting Lead; independent Peer `t1v7` initial APPROVED, `t1v8` final-delta APPROVED trong phạm vi static review. Không đóng G03/G23 hoặc coi KZ-05 supervision đã accepted.
- Milestone: M1/M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5; §6.1–6.3; §9.1.
- Dependencies: [KZ-04](04-m0-recovery-persistence-spec.md), [KZ-05](05-m1-runtime-bootstrap.md)
- GAP liên quan: G03,G23.
- Scenario liên quan: T04,T08,T09,T26,T37.

## Phạm vi và công việc

Implement toàn bộ schema groups §6.3 theo contracts, FK/uniqueness/migrations, WAL và synchronous=FULL mọi writer connection. Event/projection/cursor cùng transaction; publish/ACK sau commit. Capture accounting/provenance sources sớm, không đợi M8.

## Deliverables

Versioned migrations; journal/snapshot APIs; transaction boundaries; durability-setting gate; evidence cho từng failure class.

## Implementation receipt — sqlite-r1

### Ownership và candidate

Human task grant: hoàn thiện KZ-06; áp dụng current-checkout exception ghi trong verification policy. Trước sửa: `master`, HEAD/base `ef7c8bfaddc52e33f8d0e3caca5f266f13619281`, working tree clean; main checkout và existing KZ-05 worktree đã inventory. Main chỉ sửa scope persistence/test/task này, không sửa worktree KZ-05; không delegate implementation.

Implementation giữ 4 migration/schema groups hiện có, thêm migration 5 (`durability-schema.ts`), không rewrite migration đã versioned:

- Runtime/topology/sessions/history/workflow/rooms/accountability/execution-provenance/control tables; strict types, FK và scoped uniqueness. Accounting/provenance được giữ từ migrations 3–4, không defer M8.
- `Journal` sở hữu writer connection, verify WAL/FULL/FKs trước migration và mỗi write boundary; SQLite `busy_timeout` được cấu hình. Reader-only backup/manifest connection không trở thành writer.
- `ingest(event, snapshot, acknowledge?, publish?)`: event/projection/cursor một transaction, publish chỉ với event mới, ACK cho committed ingestion/redelivery; callbacks chạy sau commit. Journal order là local commit order; source seq giữ nguyên, cursor theo source/lifetime/epoch, không regress khi source event đến muộn. `lifetimeEvidence` được persist/read lại; không tự tạo upstream ACK/replay guarantee.
- Snapshot read và bounded journal read APIs giữ nguyên. Pre-upgrade `VACUUM INTO` là SQLite-consistent snapshot; manifest ghi schema/journal position/time, external artifacts explicitly excluded và restore recovery required. Backup không bị overwrite. Future schema/gapped migration history fail closed; không tự sửa migration ledger.
- `commitAttempt` commit event/projection/cursor + attempt marker trước callback write; FK giữ command/terminal incarnation đúng. Marker lưu target/run evidence/payload hash, unresolved sau reopen chỉ chuyển uncertain bằng `recoverAttempts`, không auto-resend. Đây là persistence boundary cho KZ-12, không phải complete command gateway/authority validation hoặc quyền live dispatch.
- Không bật daemon capability/dispatch chỉ vì storage API tồn tại. Live ingestion wiring thuộc các consumers KZ-08/10/12; KZ-07 tiếp tục sở hữu daemon fencing.

Candidate SHA-256 của changed source/test files (base + dirty files; không tạo commit):

| File                                           | SHA-256                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `runtime/src/persistence/durability-schema.ts` | `7d09b60b75df09f832e873ce66245b88439d388dcd18832c016cc7efa980712b` |
| `runtime/src/persistence/journal.ts`           | `d3a44416f57a55899b6e0e64875ddfeab4c407bc77073b4949074e8774699432` |
| `runtime/test/migration-backup.test.ts`        | `0ca2aba2d7a8c5fcce382f03a018b0e4710935f7f30cd2cf20d3e6b021c9833b` |
| `runtime/test/durable-boundaries.test.ts`      | `e216d8ecf3e9bd75eec1106e077002d5792fec39fcdd202d4dbbaebbee5aeefd` |

`runtime/src/persistence/migrations.ts`: SHA-256 `c0a6364a69e6782f23ccbdae4649d33219a7b033a4b508c0f540af6e3b98f64a`. Candidate `sqlite-r1-final` bổ sung T09 monotonic snapshot version gate; outdated events vẫn được journal, không overwrite newer authoritative projection. Editor formatting sau initial review đã thay đổi hashes; final hashes ở trên là candidate đã check cuối.

### Executed verification

Node `v24.15.0`; sau code edit cuối:

```sh
cd runtime
npm run typecheck
npm run build
npx vitest run test/persistence.test.ts test/persistence-schema.test.ts test/provenance-schema.test.ts test/workflow-schema.test.ts test/migration-backup.test.ts test/durable-boundaries.test.ts
```

Observed sau T09 edit cuối: typecheck PASS, build PASS; **6 files / 20 tests PASS**, Vitest 3.2.7. npm có warnings config `python`, `//scope`, `//registry`; không ảnh hưởng exit/result. Không chạy whole suite, daemon launch, Core/provider probe, kill/power/storage fault hoặc external publication.

| Failure class / scenario                        | Evidence thực chạy                                                                                                                                | Coverage / limit                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| F01 / source lifetime reset                     | Same seq ở lifetime khác và epoch khác vẫn insert; source-seq absent giữ undefined                                                                | Persistence identity PASS; không chứng minh Core lifetime discovery (KZ-10)                                                              |
| F02 / observation gaps                          | Atomic event/projection/cursor, separate reader thấy dữ liệu trước publish/ACK                                                                    | Local ingestion PASS; live missed-event/refetch/reconciliation chưa kiểm chứng                                                           |
| T08 duplicate / T09 reordered                   | Duplicate chỉ ACK, không publish lần hai; older snapshot version không thay newer projection, cursor không regress, journal giữ arrival order     | Local projection/idempotency PASS; trigger consumer KZ-12 phải giữ dedup riêng                                                           |
| Constraint/COMMIT failure / F06,T26             | Invalid projection, missing command, stale incarnation và deferred FK tại COMMIT rollback; không publish/ACK/write; prior state/cursor giữ nguyên | Transaction failure PASS; deferred-FK dùng isolated temporary test DB, không process/OS/storage fault injection                          |
| F05/F06 / T25,T26 marker recovery               | Separate reader thấy marker trước write; close/reopen chuyển unresolved → uncertain, lần recover hai không resend                                 | Clean reopen PASS; **không phải process-crash proof**, không chứng minh crash-before-write runtime                                       |
| T04 / T37 process crash                         | Không chạy kill/crash                                                                                                                             | Chờ explicit authority cho isolated process-crash validation; không gán nhầm F07 (dual-daemon conflict)                                  |
| T37 OS crash, power loss                        | Không chạy                                                                                                                                        | Chờ explicit authority và isolated environment; WAL/FULL settings không thay thế failure evidence; không gán nhầm F08 (repeated trigger) |
| Migration / backup                              | Readable pre-v5 snapshot + manifest; future/gap schema refusal giữ event cũ                                                                       | Local SQLite snapshot/upgrade PASS; restore/dispatch barrier và artifact reconciliation thuộc KZ-22, chưa runtime-accepted               |
| Accounting/provenance §6.3                      | Usage source uniqueness, tool-attempt FK, schema present từ migrations 3–4                                                                        | Schema/integrity PASS; chưa end-to-end provider metering/reporting; không phải T37                                                       |
| Media failure / lying sync / old backup restore | Không chạy; không có guarantee media recovery                                                                                                     | Ngoài SQLite sync guarantee; không tuyên bố committed events tồn tại trong backup cũ                                                     |

### Independent review và Lead decision

Reviewer interactive được launch qua `herdr-app do tab.new`, terminal `t1v7`, tab `tb850971154ef85bf67f11c447bc8295bb`, selected `kz/room-peer`, thinking `high`, tools read/bash/write giới hạn report-only; không recursive delegation. Route/effort là selected settings, không runtime identity attestation. Read-only review của base + scoped dirty sources/new files và tests; reviewer không chạy checks. Report gốc local `/tmp/kz06-peer-review.md`.

Peer verdict **APPROVED**, không nêu defect: schema/FKs, migration history/backup, WAL/FULL gate, atomic ingestion và post-commit callbacks, lifetime scoping, attempt marker/recovery. Review ghi limits SQLite/filesystem và không hardware/kernel fault injection. Main không nhận câu “crash recovery” trong report như crash evidence: chỉ clean close/reopen đã thực chạy. Không dùng review thay thế process/power validation.

Final-delta review: terminal `t1v8`, tab `tbca33d2ab01fc2c1c62f96e8fb39704af`, interactive `kz/room-peer` / `high`, read/bash/write report-only, cùng authority/bounds. Report `/tmp/kz06-peer-final.md` **APPROVED** trên final hashes: monotonic snapshot gate đáp ứng T09, schema/FKs/migration manifest không có defect được nêu; giới hạn unit transaction + SQLite filesystem sync, không runtime crash attestation. Report nhắc typecheck/build/20-test PASS từ Main receipt; reviewer không chạy các checks đó, không tính như independent execution. Main chấp nhận static judgment này cùng checks Main thực chạy, không nâng thành full-task acceptance. Hai review panes được giữ, không cleanup/signal.

Accepting Lead **Main**: technical acceptance cho persistence API/schema và 20-test candidate; **không full-task/runtime acceptance**, không grant dispatch, không đóng GAP. Invalidation: source/test/dependency/Node/SQLite/schema setting changes, migration history changes, additional writer path hoặc consumer integration thay transaction boundary → rerun affected checks và independent review; runtime evidence mâu thuẫn phải reopen findings. Process và OS/power failure giữ acceptance gates riêng.

## Acceptance

Không dedup source seq xuyên lifetime; không giả journal ordering là upstream order; commit failure không publish/write. Process crash và OS/power validation riêng, fault injection cần authority.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
