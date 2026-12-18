# KZ-11 — Bounded output observations và artifacts

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M2.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §6.2; §4 D05.
- Dependencies: [KZ-02](02-m0-herdr-discovery.md), [KZ-06](06-m1-sqlite-journal.md), [KZ-09](09-m2-canonical-identity.md)
- GAP liên quan: G12.
- Scenario liên quan: T23.

## Phạm vi và công việc

Implement verified observer attach/read modes; repaint, truncation, gap và completeness metadata. Enforce permitted reads vì read có thể tương tác; diagnostic retention/redaction, references thay raw unbounded output.

## Deliverables

Output collector và artifact metadata/retention handling; source limitations.

## Acceptance

Không gọi stream full immutable transcript; no secrets default; unsupported safe read không bị thay bằng interacting read không được phép.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
