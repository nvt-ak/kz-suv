# KZ-11 — Bounded output observations và artifacts

- Trạng thái: **implemented — scoped library `output-r1`**, independent Peer approved và Main/Lead accepted; **chưa live runtime-accepted**.
- Milestone: M2.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §6.2; §4 D05.
- Dependencies: [KZ-02](02-m0-herdr-discovery.md), [KZ-06](06-m1-sqlite-journal.md), [KZ-09](09-m2-canonical-identity.md)
- GAP liên quan: G12.
- Scenario liên quan: T23.

## Phạm vi và công việc

Implement verified observer attach/read modes; repaint, truncation, gap và completeness metadata. Enforce permitted reads vì read có thể tương tác; diagnostic retention/redaction, references thay raw unbounded output.

## Deliverables

Output collector và artifact metadata/retention handling; source limitations.

## Implementation receipt — output-r1

### Ownership và authority

Main là sole author và named accepting Lead, theo current-checkout exception 2026-12-18 tại `hc-ochestrator/verification-and-safety.md`. Trước edit: checkout `master`, base `23b0d183ac627a0eef249ab4c06789aff876fb0d`, working tree sạch; verified KZ-05 worktree được giữ nguyên. Không delegate implementation; không live Core attach/read, launch target, input/resize, fault injection hoặc external publication. Human yêu cầu hiện tại cấp cleanup cho reviewer session/pane liên quan, không cho pane khác.

### Delivered scope

- `runtime/src/observation/output-wire.ts`: explicit Unix framed transport, bounded hello/frame, finite RPC timeout; stream output chỉ CREDIT/CLOSE, không keys/resize/focus/facts.
- `output.ts`: selected verified target; exact hello generation/Core/version/method negotiation, `observe:true`; permission/lifecycle revalidation trước/sau async và frame ingress. No implicit reconnect; caller dùng KZ-10 lifecycle evidence trước tạo collector mới.
- Pinned `terminal.read` không có passive-only switch: chỉ gọi khi có `interacting-read` permission trước RPC; unsupported observe fail closed, không fallback. Giữ source complete/how/why riêng local truncation; repaint possible-unmarked, initial-history gap và context confidence partial; không gọi paint stream là transcript.
- Default không giữ text. Optional `output-artifacts.ts` yêu cầu explicit scrubber, owned exclusive directory, TTL/file/byte quota; generic redaction bổ sung, files 0600/directory 0700. Cross-frame bounded capture; vượt bound bỏ toàn diagnostic, không giữ cut secret prefix. SQLite chỉ metadata/references/hash/deletion receipts. Prune startup/write/explicit maintenance; idle physical expiry cần caller schedule.
- Consumer contract và source limitations: [output-capture.md](../runtime/docs/output-capture.md). Đây là library, chưa daemon-wired hoặc installed capability acceptance.

### Frozen candidate, checks và independent review

Candidate `output-r1`, manifest [output-r1.sha256](../docs/discovery/kz11/output-r1.sha256) gồm ba source files, focused test và consumer docs. Sau edit code/test cuối: `cd runtime && npm run typecheck` **PASS**; `npx vitest run test/output.test.ts test/redact.test.ts test/persistence.test.ts` **PASS — 3 files, 28 tests**, output riêng 13 cases. Focused run ~410 ms; không whole suite/live probe. Sau review `shasum -a 256 -c docs/discovery/kz11/output-r1.sha256` **PASS — toàn bộ 5 files**.

Coverage T23: coalesced attach reply/data, repaint uncertainty, local truncation, no raw default, read permission denial/no RPC, unsupported observe/no fallback, exact version mismatch, invalid read metadata, authority invalidation sau hello, source screen working/blocked/error và stitched gap/unaligned, cross-frame redaction, quota/TTL pruning và cut-secret discard. Isolated protocol-contract server không thay thế installed runtime acceptance. Generic redactor không chứng minh scrub mọi arbitrary secret; explicit domain scrubber vẫn bắt buộc khi opt-in.

Independent Peer `t1vg` qua `herdr-app`, pane `p5c6047b34598f0bfc1449bce0df0183c`, same Main tab; route `omp --model kz/room-peer --thinking low --no-session --no-tools --tools read`, interactive, no recursive delegation. Main cung cấp source scope/frozen manifest và checks; Peer read-only kiểm tra độc lập, verdict **APPROVE**, `REVIEW_DONE`, không blocker. Quan sát actual surface và retained [peer-r1.png](../docs/discovery/kz11/peer-r1.png). Peer không chạy checks: test results ở trên là Main-run, không phải attestation độc lập. Main/Lead accepts candidate này với limits đã ghi, không claim Human/runtime acceptance.

Invalidation: code/dependency/source/protocol changes, endpoint/Core/version/binding/incarnation/epoch changes, missed/reconnect, revoked permission, redaction/retention policy change. Reverify affected candidate/authority trước collection hoặc reattach; không tự kích hoạt dependent controls.

### Reviewer cleanup

Theo explicit Human request, sau verdict và lưu screenshot: `herdr-app do pane.close --pane p5c6047b34598f0bfc1449bce0df0183c` trả `ok:true`; operation kết thúc terminal/session `t1vg` và đóng pane. `herdr-app ls` sau đó xác nhận reviewer không còn, Main `t1tb`/`pfd1f88cf53c2f8b9cfda15769c51812b` vẫn còn. Không đóng pane/session khác.

## Acceptance

Không gọi stream full immutable transcript; no secrets default; unsupported safe read không bị thay bằng interacting read không được phép.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
