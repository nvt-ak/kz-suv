# KZ-23 — Authenticated loopback web gateway và live read contract

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M7.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) ADR-012; §7; §14.
- Dependencies: [KZ-08](08-m1-local-ipc.md), [KZ-10](10-m2-herdr-observation.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md)
- GAP liên quan: G10,G14.
- Scenario liên quan: T23,T24,T32.

## Phạm vi và công việc

Chọn framework/port/auth/transport qua contract decision không tự coi đã chốt. Implement loopback HTTP endpoint riêng browser không kết nối UDS; session/Host/Origin/CSRF, no credentials URL/log. Snapshot version/cursor + bounded live updates/replay hoặc snapshot on expired cursor.

## Deliverables

Authenticated web API, read projections và policy-controlled mutations; browser không raw Core socket/provider credentials.

## Acceptance

Browser close không stop daemon; disconnected stream stale/unknown; unauthorized mutation bị từ chối; approval bind authenticated authorized actor/action/scope/revision.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
