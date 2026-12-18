# KZ-06 — SQLite schema, migrations và durable ingestion

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M1/M3.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5; §6.1–6.3; §9.1.
- Dependencies: [KZ-04](04-m0-recovery-persistence-spec.md), [KZ-05](05-m1-runtime-bootstrap.md)
- GAP liên quan: G03,G23.
- Scenario liên quan: T04,T08,T09,T26,T37.

## Phạm vi và công việc

Implement toàn bộ schema groups §6.3 theo contracts, FK/uniqueness/migrations, WAL và synchronous=FULL mọi writer connection. Event/projection/cursor cùng transaction; publish/ACK sau commit. Capture accounting/provenance sources sớm, không đợi M8.

## Deliverables

Versioned migrations; journal/snapshot APIs; transaction boundaries; durability-setting gate; evidence cho từng failure class.

## Acceptance

Không dedup source seq xuyên lifetime; không giả journal ordering là upstream order; commit failure không publish/write. Process crash và OS/power validation riêng, fault injection cần authority.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
