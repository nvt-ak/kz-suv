# KZ-21 — Durable DAG, bounded context và evidence acceptance

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M6.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §8.2–8.3; §10; delegation.md.
- Dependencies: [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-20](20-m6-room-coordination.md)
- GAP liên quan: G16,G19.
- Scenario liên quan: T20,T21,T27,T28,T32.

## Phạm vi và công việc

Implement objective/scope/constraints/dependencies/artifacts/capabilities/retry contracts và DAG/checkpoints. Context relevance-filtered, bounded từ intent/inventory/ownership/policy/results. Review obligations source-backed, independent reviewer khi yêu cầu, accepting Lead actual identity, dissent/adjudication. Không hardcode roles theo task type.

## Deliverables

Workflow engine/context builder; revision acknowledgment và acceptance records.

## Acceptance

Turn ended/result received/artifact verified/technical accepted/Human accepted tách biệt; author không thay independent reviewer; standalone không bịa Peer/Lead acceptance; full provider swap acceptance chờ recovery contracts liên quan ở 19.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
