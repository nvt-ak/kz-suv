# KZ-19 — Per-provider native resume acceptance

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M4b.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §9.2; M4b; companion §7.
- Dependencies: [KZ-15](15-m4a-recovery-foundation.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md)
- GAP liên quan: G06,G19.
- Scenario liên quan: T10,T11,T21,T38.

## Phạm vi và công việc

Thực hiện acceptance riêng OMP/Claude/Codex ngay khi bridge tương ứng sẵn sàng; không đợi cả ba để bắt đầu phần độc lập. Verify native session/context/run binding, resume failure và provider switching với grants/checkpoints/uncertain commands preserved.

## Deliverables

Three provider recovery evidence records và explicit unsupported/manual outcomes.

## Acceptance

Full ba-provider recovery chưa complete khi một provider blocked trừ Human đổi scope; không replacement nếu chưa verify old session disposition/authority.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
