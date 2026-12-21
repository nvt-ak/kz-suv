# KZ-16 — OMP provider bridge

- Trạng thái: **implemented, scoped / live functional acceptance incomplete** — candidate `c1` bind và ghi ack chính xác qua daemon cô lập và OMP 19.8.2 thực. Dispatch, auto-registration, live Herdr target binding và provider recovery chưa được chấp nhận. Xem [evidence](../docs/discovery/kz16-omp-probe.md) và [functional acceptance record](#functional-acceptance-record).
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

## Functional acceptance record

- Candidate `c1`: base `7e3be21593d73ac9f3009515858eb3537226bf0c`; runtime manifest SHA-256 `851937bc73657951e66e22d3f921fe8b5dd3176782dcf0363d1887fd7d1c42fa`. Main `t1tb` accepts the isolated scope after independent Peer `t1w4` PASS. Peer session ended and its pane was verified absent after close.
- Executed: TypeScript build and 51 scoped tests PASS, including real installed OMP 19.8.2 with a credential-free offline profile, real daemon and SQLite journal. Negative cases: wrong pane/revision, revocation between receipt and commit, and session switch. Integrated test fixtures establish owned stdio and topology; they do not prove live Herdr process-to-pane binding. The model-backed probe is separate from the integrated activation run.
- The bridge records activation only after exact extension acknowledgment, local command completion, a second native session check and current grant validation. It never returns approval decisions or enables task dispatch. It records partial event evidence, not replay-safe accounting, complete trace coverage or recovery acceptance. No auto-registration or manual-pane auto-adoption.
- Invalidate affected evidence on changes to the OMP binary, RPC/extension contracts, grant/revision checks, target identity or ownership, and journal attribution. New target or connection requires explicit revalidation.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
