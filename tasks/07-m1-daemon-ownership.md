# KZ-07 — Single dispatch owner và fencing

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M1/M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.4; §7; §9.
- Dependencies: [KZ-05](05-m1-runtime-bootstrap.md), [KZ-06](06-m1-sqlite-journal.md)
- GAP liên quan: G09,G11.
- Scenario liên quan: T18,T31.

## Phạm vi và công việc

Implement persistent ownership/generation và fencing tại command gateway/resource reassignment. Serialize concurrent startup và stale coordinator access. Không tuyên bố internal fence ngăn external same-user agents tự ghi.

## Deliverables

Daemon ownership và per-task coordinator ownership contracts/implementation; handover evidence.

## Acceptance

Hai startups không dispatch song song; stale reconnect không dispatch; lease expiry không chứng minh worker stopped.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
