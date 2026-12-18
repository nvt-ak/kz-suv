# KZ-15 — Transport/terminal recovery và workflow restore primitives

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M4a.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §9.2; §5.3; companion §7.
- Dependencies: [KZ-09](09-m2-canonical-identity.md), [KZ-10](10-m2-herdr-observation.md), [KZ-11](11-m2-output-capture.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md)
- GAP liên quan: G03,G06,G08,G11,G19.
- Scenario liên quan: T03,T06,T07,T16,T17.

## Phạm vi và công việc

Implement domain-specific recovery states: reconnect/negotiate/resubscribe/refetch, verify terminal/process survival, restore checkpoints/ownership/context. Keep/new shell, planned restart survival và OSC7577 khác native resume.

## Deliverables

Recovery state machine với per-domain evidence/confidence và manual/degraded gates.

## Acceptance

Preserve existing terminal, create_replacement false default; không terminate unknown process; không fake provider recovery từ terminal survival; uncertain commands chặn retry.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
