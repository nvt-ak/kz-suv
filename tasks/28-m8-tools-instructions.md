# KZ-28 — Tool và instruction provenance projections

- Trạng thái: planned; chưa triển khai, chưa runtime-accepted.
- Milestone: M8.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §10.2; M8.
- Dependencies: [KZ-06](06-m1-sqlite-journal.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-20](20-m6-room-coordination.md), [KZ-27](27-m8-quality-ledger.md)
- GAP liên quan: G24.
- Scenario liên quan: T40,T41,T42,T43.

## Phạm vi và công việc

Implement tool call/attempt/source identities/retries/times/outcomes; skill/rule ID/hash/source revision/scope/precedence và available/loaded/claimed/verified levels. Source trace thiếu coverage unknown; valid overrides không violation. Mediated timeout link actual §9 ledger; observed native timeout uncertain provenance/correlation có evidence, không fabricate pre-write attempts.

## Deliverables

Provenance capture/projections và evidence-linked compliance/effectiveness assessments.

## Acceptance

Analytics không retry; safety denial không agent fault; tool success và agent misinterpretation riêng; no raw sensitive payload default; no causal claims từ skill presence/correlation.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
