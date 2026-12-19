# KZ-07 — Single dispatch owner và fencing

- Trạng thái: **implemented — scoped technical acceptance, candidate `ownership-r1`; chưa full-runtime accepted**. Independent Peer `t1v9` APPROVED, Main named accepting Lead chấp nhận phạm vi local ownership/fencing đã kiểm thử. Reviewer session đã kết thúc và pane đã đóng. Current-checkout exception tại verification policy áp dụng; không đóng KZ-05 supervision hoặc claim live Core dispatch.
- Milestone: M1/M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.4; §7; §9.
- Dependencies: [KZ-05](05-m1-runtime-bootstrap.md), [KZ-06](06-m1-sqlite-journal.md)
- GAP liên quan: G09,G11.
- Scenario liên quan: T18,T31.

## Phạm vi và công việc

Implement persistent ownership/generation và fencing tại command gateway/resource reassignment. Serialize concurrent startup và stale coordinator access. Không tuyên bố internal fence ngăn external same-user agents tự ghi.

## Deliverables

Daemon ownership và per-task coordinator ownership contracts/implementation; handover evidence.

## Implementation receipt — ownership-r1

### Authority và candidate

Human grant: hoàn thiện KZ-07 và kết thúc các reviewer sessions liên quan, đóng pane của chúng khi implemented. Base `ef7c8bfaddc52e33f8d0e3caca5f266f13619281`, branch `master`, current checkout; policy exception 2026-12-18 cho phép Main implement tuần tự. KZ-06 changes hiện hữu được giữ nguyên; không reset/stash/switch worktree. Main là sole author/integration owner và accepting Lead; independent Peer `t1v9`, owned pane `p71c8b16034ea3e11078aec4b2f478556`, selected `kz/room-peer`, high thinking, direct interactive qua `herdr-app`. Settings là lựa chọn launch, không runtime attestation. Không recursive delegation, service install, external publication hoặc live-target fault injection.

### Contract và implementation

- Migration 6 thêm durable `ownership_history`; generations daemon/coordinator/resource không reset khi chuyển owner. `BEGIN IMMEDIATE` serialize ownership transitions giữa các SQLite connections.
- `Journal.ownership`: acquire/release daemon, explicit reconciliation trước enableDispatch; per-room coordinator acquisition/handover có expected generation và prior-disposition evidence. Lease expiry không tự takeover, không thay evidence worker stopped.
- `Journal.commitAttempt` bắt buộc `DispatchFence`, kiểm tra daemon/coordinator/command-room trong transaction ghi marker; sau commit, revalidate tại synchronous write-initiation boundary giữ SQLite writer reservation. Handover không chen vào check/write boundary; stale marker không auto-resend và recovery vẫn uncertain.
- Resource reassignment kiểm tra current global resource generation và prior disposition, release old ownership rồi cấp generation mới trong cùng transaction. Unknown/expired lease không tự release writer.
- Daemon lifecycle lấy persistent ownership sau process lock, kiểm tra token khi heartbeat và release trước nhả lock. Persistent owner chưa clean release chặn restart cho đến verified reconciliation qua ownership contract; không suy luận chết từ lease/PID. Process readiness và all dispatch capabilities vẫn không tuyên bố live readiness; Core adapter/IPC/authority gateway chưa thuộc task này.

### Checks đã chạy

`cd runtime && npm run typecheck && npm run build && npx vitest run test/ownership.test.ts test/durable-boundaries.test.ts test/migration-backup.test.ts test/persistence.test.ts test/persistence-schema.test.ts test/workflow-schema.test.ts test/provenance-schema.test.ts test/lifecycle.test.ts test/continuation.test.ts test/fixr3.test.ts test/cleanup.test.ts`

PASS typecheck/build; **96/96 tests, 11 files**, 3.11s Vitest. Initial fixture lỗi tên cột command đã sửa trước successful final run. Includes T18 simultaneous worker-thread startup connections (one owner/one refused), stale daemon/coordinator reconnect trước/sau reopen, handover vs synchronous send serialization, command-room mismatch, T31 expired daemon/resource lease refusal và generation-CAS reassignment. Regression marker durable-before-write/commit-failure-no-write, uncertainty recovery, migration backup và daemon lifecycle callers cùng chạy PASS.

### Independent review và Lead acceptance

Independent Peer `t1v9` trả **APPROVED**, không blocking findings; [report](../docs/discovery/kz07-ownership-peer-review.md) giữ nguyên output. Report có typo `runtime/src/persistence/daemon.ts`; file integration thực tế là `runtime/src/daemon.ts`. Main accepting Lead chỉ chấp nhận scoped invariants theo checks và limits dưới đây, không kế thừa claim tổng quát “all architectural contracts”/security guarantee trong report. Non-empty evidence là caller assertion, không độc lập chứng minh reconciliation hoặc worker stopped.

Cleanup theo explicit Human grant: `herdr-app do terminal.kill --terminal t1v9` PASS (`ok:true`), sau đó `pane.close` đúng owned pane PASS (`ok:true`); final `herdr-app ls` filter trả `[]`, không còn terminal/pane đó. Không đóng Main hoặc reviewer panes của task khác.

### Coverage / limits / invalidation

Đây là internal same-user fence, không OS sandbox: không ngăn external agents cùng user tự ghi hoặc bypass SQLite. Prior disposition/reconciliation là evidence do trusted caller cung cấp; API không tự attestation worker stopped, không tự grant authority. Callback chỉ synchronous initiation, không bảo vệ completion/async queue hoặc atomic target-side run binding. Marker có thể tồn tại dù fence từ chối write; recovery giữ uncertain bảo thủ. Runtime chưa có verified live Core dispatch route nên tests là local SQLite/process-lifecycle acceptance, không chứng minh provider stop, launchd restart, process-crash/OS-power durability hoặc live takeover. KZ-12/13/14 vẫn sở hữu full ledger/policy/resource workflow integrations. Re-review/re-run khi schema, ownership APIs, final write boundary, authority gateway, Node/SQLite hoặc lifecycle lock/recovery contracts đổi.

## Acceptance

Hai startups không dispatch song song; stale reconnect không dispatch; lease expiry không chứng minh worker stopped.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
