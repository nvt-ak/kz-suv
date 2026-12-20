# KZ-13 — Policy gateway, approvals và final send fence

- Trạng thái: **implemented — scoped policy `delegated-r1`**. Independent Peer `t1vm` **APPROVED**; Main technical acceptance for local policy/UDS, không live Core hoặc Human acceptance.
- Milestone: M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §8.3; §9.1.1; §10 action policy.
- Dependencies: [KZ-01](01-m0-authority-contracts.md), [KZ-07](07-m1-daemon-ownership.md), [KZ-08](08-m1-local-ipc.md), [KZ-12](12-m3-command-ledger.md)
- GAP liên quan: G10,G16,G21.
- Scenario liên quan: T32,T34,T35.

## Phạm vi và công việc

Implement action-scoped authority, current grant/revision và review gates độc lập. Serialize admission và final check/actual write boundary với revocation; không unchecked queue/handoff. Stop đúng scope, queued cancel, known-unsent sau revocation không write; admitted/in-flight và crash ambiguity tách rõ.

## Deliverables

Policy/approval decision records; stop_requested/dispatch_fenced/worker_confirmed_stopped; authenticated revocation path.

## Acceptance

Marker không cấp quyền vượt revocation; persistence failure không bỏ fence. Native disconnected worker không giả stopped, không overlapping reassignment; external publication vẫn cần authority.

## Evidence và authority gate

Runtime contract: [KZ-13 policy gateway](../runtime/docs/policy-gateway.md). Sole writer: KZ-13 room-lead, worktree `task/kz-13-policy`, base `c516f849326686456410a0303e10502593cab8cc`. Frozen candidate manifest SHA-256 `91ba599d13768981480bae29961fe353ccb92867e153789366f92132c34f254d`; reviewed source/patch matched 74 manifest entries before integration. Main verified typecheck/build and 42 scoped tests: `policy`, `commands`, `durable-boundaries`, `ownership`, `ipc`, `migration-backup` (41), plus isolated CLI ready/stop (1). T32/T34/T35 cover gate ordering, durable fencing on stop failure and unknown worker disposition. No claim of live provider stop, actual crash/power loss, or operation when both durable stores fail. Reverify on grant/schema/IPC/send/ownership changes. Peer report captured at `/tmp/kz13-peer-focused.png`; session ended and pane closed via `herdr-app`.

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
