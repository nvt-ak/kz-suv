# KZ-17 — Claude provider bridge

- Trạng thái: **blocked** — [Claude discovery](../docs/discovery/provider-capability-matrix.md#42-claude-code-21332) chỉ ghi nhận hook hiện có ở mức observation, không có registration/ack theo revision đã xác minh. Chưa có quyền chạy provider probe cô lập hoặc sửa hook cấu hình.
- Milestone: M5.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §8; §10.1–10.2; M5; companion §2.
- Dependencies: [KZ-03](03-m0-provider-discovery.md), [KZ-09](09-m2-canonical-identity.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md)
- GAP liên quan: G04,G07,G13,G20,G24.
- Scenario liên quan: T15,T22,T38.

## Phạm vi và công việc

Implement Claude activation/attach, native identity, ack, execution/approval observation theo verified Claude contracts; structured usage/provenance với source semantics. Không sao chép assumption hooks/resume từ OMP.

## Deliverables

Claude bridge, versioned capability/evidence matrix và functional acceptance record.

## Acceptance

Không infer consent từ app name; provider approval observation khác Human authorization; limitations không đủ functional exit.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
