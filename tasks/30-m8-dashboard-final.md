# KZ-30 — Populate final accountability và provenance surfaces

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) ADR-012; §10.1–10.2; M8.
- Dependencies: [KZ-24](24-m7-dashboard-available-models.md), [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-28](28-m8-tools-instructions.md), [KZ-29](29-m8-audit-improvements.md)
- GAP liên quan: G20,G24.
- Scenario liên quan: T23.

## Phạm vi và công việc

Populate Usage/performance, Quality/audit, Task detail Tools/instruction provenance và Overview usage/cost aggregates bằng retained evidence. Filters task/execution/provider/model, evidence drilldown, findings decisions/severity/audit actions và effectiveness coverage.

## Deliverables

Final six mandatory dashboard surfaces và actual-browser verification; available/unallocated/unknown/partial không đồng nhất.

## Acceptance

Không mock data để claim complete; thiếu provider data là limitation visible, không zero/compliance pass; pending effectiveness không fabricate success.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
