# KZ-25 — Usage/cost normalization và attribution

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.1; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-20](20-m6-room-coordination.md)
- GAP liên quan: G20.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Normalize provider cumulative/delta/reset/replay và cache/reasoning overlap theo source contract; dedup native resume và parent/child aggregation. Multi-task session chỉ phân bổ có evidence, còn lại shared/unallocated. Billed cost tách estimate, pricing version/currency/effective model rõ.

## Deliverables

Usage observations/projections + correction/rebuild APIs và coverage-aware read model.

## Acceptance

Unknown khác zero; replay không double count; missing attribution không chia đều; estimate không giả invoice; không cam kết exact total khi thiếu bridge fields.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
