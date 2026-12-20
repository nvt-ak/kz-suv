# KZ-14 — Resource registry và verified execution workspaces

- Trạng thái: **in_progress**. Room-lead `t1vp` đang làm việc trong worktree `task/kz-14-resources`; chưa handoff, review hoặc runtime acceptance.
- Milestone: M3/M6.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.4; §9; companion §3–§6; verification-and-safety.md.
- Dependencies: [KZ-07](07-m1-daemon-ownership.md), [KZ-09](09-m2-canonical-identity.md), [KZ-13](13-m3-policy-stop-revocation.md)
- GAP liên quan: G11,G17.
- Scenario liên quan: T12,T19.

## Phạm vi và công việc

Implement global resource registry gồm worktree, port/db/service/cache/external scope. Code-changing assignments có dedicated verified task worktree; read-only pin candidate; docs không bắt buộc worktree. Không đổi cwd Human, stash/reset hoặc reuse occupied writer.

## Deliverables

Ownership/preparation/handover APIs và execution workspace allocation; one accountable writer mỗi changing scope.

## Acceptance

Khác file không đủ shared writable checkout; lease expiry không proof stopped; same repo khác isolated resources không bị lock toàn repo vô cớ; cleanup cần grant riêng.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
