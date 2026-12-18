# KZ-20 — Task intake, logical rooms và multi-session coordination

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M6.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.4; §8.3; companion §1–§9.
- Dependencies: [KZ-09](09-m2-canonical-identity.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-15](15-m4a-recovery-foundation.md)
- GAP liên quan: G17,G18,G19.
- Scenario liên quan: T27,T29,T30,T31,T33,T39.

## Phạm vi và công việc

Implement registered task/logical room và lifecycle created/active/suspended/blocked/completed/archived; attachment dimension riêng, no parked state. Một active coordinator mỗi task; observer/handover/room dependencies và cross-room logged communication. Conversation-only không bắt buộc room.

## Deliverables

Room/member/resource/dependency registry, explicit continuation/handover và ownership transfer.

## Acceptance

Zero sessions không mất task/grant/approval; room không sandbox, không tự tạo folder/pane/reviewer. Main-tab policy giữ nguyên trừ Human thay đổi optional layout.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
