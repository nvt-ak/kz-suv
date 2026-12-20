# KZ-16 — OMP provider bridge

- Trạng thái: **blocked** — [OMP discovery](../docs/discovery/provider-capability-matrix.md#41-omp-v1980) chưa xác minh registration/activation và ack theo revision. Chưa có quyền chạy provider probe cô lập; không dùng OSC/app status hay phiên room-lead làm bằng chứng thay thế.
- Milestone: M5.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §8; §10.1–10.2; M5; companion §2.
- Dependencies: [KZ-03](03-m0-provider-discovery.md), [KZ-09](09-m2-canonical-identity.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md)
- GAP liên quan: G04,G07,G13,G15,G20,G24.
- Scenario liên quan: T15,T22,T38.

## Phạm vi và công việc

Implement OMP activation/attach, native identity, ack, execution/approval observation theo verified OMP contracts. Thu structured usage/provenance sớm theo coverage. Automatic registration chỉ khi mechanism verified; manual pane không auto-adopt.

## Deliverables

OMP bridge, versioned capability/evidence matrix và functional acceptance record riêng discovery.

## Acceptance

Không giả TSP native hoặc OSC7577 là installed support; thiếu capability giữ blocked/incomplete, không fake fallback.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
