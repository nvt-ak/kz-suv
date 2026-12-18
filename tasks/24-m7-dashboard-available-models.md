# KZ-24 — Dashboard với available read models

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M7.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) ADR-012; M7.
- Dependencies: [KZ-22](22-m7-backup-restore.md), [KZ-23](23-m7-web-gateway.md)
- GAP liên quan: G08,G14.
- Scenario liên quan: ADR-012/M7 actual-browser checks; T23 output metadata hiển thị đúng khi được sử dụng.

## Phạm vi và công việc

Implement Overview, Task detail, topology và Decisions/approvals trên read models M0–M6 đã sẵn sàng; timeline/artifacts/freshness/orphans/uncertainty hiện rõ. M8 accounting/audit chưa có projection phải ghi unavailable, không mock data hoặc 0.

## Deliverables

Actual localhost surfaces và actual-browser verification evidence; backup/restore/long-lived operations evidence liên quan.

## Acceptance

M7 không claim final dashboard complete; UI không auto-create room layout hoặc bypass authority/uncertain gates.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
