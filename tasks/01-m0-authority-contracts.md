# KZ-01 — Authority và implementation-ready contracts

- Trạng thái: blocked; worker đã ACK m0-r1; phiên hiển thị `Session-only model: kz/room-peer-lite` nhưng request tiếp tục lỗi `All credentials for model gemini-3.8-flash-high are cooling down`; chưa xác định backend mapping/fallback, chưa technical-accepted. Evidence: [M0 receipt](../docs/discovery/m0-launch-receipt.md).
- Milestone: M0.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §1; §2; §4; §14.
- Dependencies: Không có prerequisite task; phải giữ authority boundaries của nguồn.
- GAP liên quan: G10,G18.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Đối chiếu selected herdr-app policy với proposed Core control; ghi từng authority decision còn thiếu. Chốt scope machines/workspaces, review obligation source, read/control boundaries và reserved approvals. Giữ ADR-012 là hướng đã được Human chốt; không tự chọn framework/auth/service supervisor/SQL layer khi chưa có evidence.

## Deliverables

ADR decision register; contract dependency map; các quyết định cần Human cùng lựa chọn/trade-off có nguồn. Không sửa operating policy hoặc cấp launch authority bằng task record.

## Acceptance

Contracts phân biệt proposal/source support/runtime proof; Core control chỉ mở sau authority resolution; optional room-layout không chặn logical rooms.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
