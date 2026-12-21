# KZ-16 — OMP provider bridge

- Trạng thái: **implemented, scoped / live functional acceptance incomplete** — activation `c1` và dispatch `dispatch-c1` đã được kiểm chứng với OMP 19.8.2 trên stdio cô lập. Dispatch live vẫn tắt; auto-registration, live Herdr target binding và provider recovery chưa được chấp nhận. Xem [evidence](../docs/discovery/kz16-omp-probe.md) và [functional acceptance record](#functional-acceptance-record).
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

### Dispatch candidate `dispatch-c1`

- Runtime manifest SHA-256 `73bd0f45734d4949eb9269862046bde1f77152389fe115df4d2de9c8cc906d69`, cùng base với activation `c1`. Build và 65 test trong 7 file PASS, gồm delivery receipt từ OMP 19.8.2 thật với mạng bị chặn. Probe riêng từ chối revision sai và session cũ sau `new_session`, đồng thời quan sát `agent_start` cho synthetic payload hợp lệ.
- Entry point nội bộ chỉ gửi một lần cho mỗi binding. Adoption grant không cấp dispatch; lần ghi RPC phải qua dispatch grant, workspace, daemon/coordinator fence và durable attempt marker. Extension kiểm lại native session, activation contract và idle/no pending messages. Chỉ receipt có đúng contract và attempt ID mới xác nhận delivery; không suy ra execution hay task completion. Attempt chưa có receipt được giữ unresolved và chuyển uncertain khi recovery, không tự gửi lại.
- Peer `t1w8`: conditional pass trong phạm vi isolated owned stdio; source bị cắt ở một số phần và manifest không được Peer xác minh độc lập. Main `t1tb` ghi nhận kết quả kiểm thử trong phạm vi cô lập, không ghi full independent review hay live acceptance. Đã đóng pane review và xác minh pane Main còn, các pane probe/review đã vắng mặt.
- Chưa bật dispatch qua daemon startup, IPC hay Herdr live. Chưa xác minh route production hoặc restart/recovery end-to-end. Thay đổi extension/RPC, grant/fence, workspace hoặc route yêu cầu kiểm chứng lại phần bị ảnh hưởng.

### Live dispatch gate — blocked on transport

- Installed surfaces checked: `herdr-app 0.1.21` (`commands`, `ls`), `hc 0.1.23` (`--help`, `schema`) and `omp/19.8.2` (version, RPC reference). `pane.split` and `terminal.open` launch a terminal but expose no dedicated RPC stdio handoff. Core `terminal.attach` attaches to the terminal surface; `machine.exec` is a separate route and does not bind an exclusive OMP channel to a Herdr pane. OMP's documented RPC transport requires its own stdin/stdout. The inspected surfaces do not establish an exclusive RPC channel tied to a visible pane and terminal incarnation.
- The approved canary requires that binding. No canary pane or task prompt was launched, no startup or IPC gate changed, and Dispatch live remains off. Do not substitute paste, terminal attach, or an unbound process. Re-evaluate when a documented handoff is available or a dedicated host design with observable pane/process/session binding is approved and verified.

### Native TUI identity probe

- OMP 19.8.2 ran directly as a TUI in a newly created pane with a temporary offline profile, a network-denying sandbox and one `session_start` extension. No task was submitted. The extension reported its PID, `HC_TERMINAL_ID`, cwd, native session ID, `hasUI: true` and `idle: true`. `herdr-app ls` matched the split receipt; `hc get` reported the same PID both as terminal PID and foreground PID, and its foreground cwd matched the extension. The top-level Core cwd differed, so it is not a substitute for foreground cwd. Probe pane closed; Main confirmed present. Receipt: `/tmp/kz16-tui.lgPfTZZH/` (ephemeral).
- This proves point-in-time pane/terminal/foreground/native-session correlation for a controlled launch, not a dispatch binding. Next route to validate: a narrow local channel to an extension in the native TUI, without handing PTY input to the daemon or replacing the TUI with an RPC renderer. The receiver must verify native session and the operative contract at delivery, invalidate on session/context replacement or channel loss, and emit a correlated receipt. The daemon must verify the live pane/foreground incarnation and serialize the final write through the existing durable attempt and revocation gate. No channel handshake, delivery, or live acceptance is claimed here.

### Offline native TUI channel probe

- In a fresh owned OMP 19.8.2 TUI pane, an ephemeral extension opened a Unix socket in a `0700` directory with a `0600` socket. The App split receipt matched the pane mapping; Core terminal incarnation (`created_ms`), terminal and foreground PID, and foreground cwd were checked before sending. The socket identity reply matched the extension's native session binding. The filesystem modes do not establish protection from other processes running as the same user.
- The offline probe rejected wrong session ID, revision, PID and attempt ID before writing its effect receipt. One valid request reached the extension's handler, called the display-only API without requesting a model turn, wrote an effect receipt and returned the exact binding and attempt. Replay was rejected. The terminal capture did not verify rendering, so `displayed` is only the probe handler's receipt label, not observed UI evidence. The owned probe pane was closed and Main remained present. Ephemeral evidence: `/tmp/kz16-channel.PBUwlxtv/{pane,core,ready,result,effect}.json`.
- Dispatch live remains off. The probe did not submit a task or exercise the daemon ledger/revocation gate, writer authentication, actual session/context replacement, channel loss, or recovery. The next candidate must prove those delivery boundaries and observe the intended TUI effect before live acceptance. Changes to the OMP extension/API, Herdr mappings, launch configuration or channel invalidate the affected evidence.

### Native transport candidate `native-c1`

- Base `92c49008f1c181f792d42d7d415159ad0155260d`; scoped manifest SHA-256 `0ce2f3007ad8ab389c81281a86f0ba94d4013522265b255bd7f27b54d5d58745`. Internal daemon attachment joins a connected local socket to the existing attempt ledger, stop/revocation and ownership gates. It requires a trusted caller to provide the launch key, expected native identity and a synchronous live-target check. The native extension invalidates on session/context changes or owner disconnect; authenticated acceptance is a delivery receipt, not execution or task completion.
- `npm run build` and `test/omp.test.ts`: 12/12 PASS. The native cases use a real Unix socket and SQLite journal with an extension context fixture: one accepted attempt, duplicate dispatch refused, wrong key, session-switch event, channel loss, revocation at admission and foreground replacement. The installed OMP regression covers **RPC stdio**, not this native candidate end to end.
- Independent Peer `t1wk` returned static PASS, with no deployment or live runtime verification; Main records only the isolated candidate result. The review pane was closed and confirmed absent, with Main still present. Handback and manifest: `/tmp/kz16-native-review.tPAHdm6C/` (ephemeral).
- Dispatch remains off at startup and on public IPC. No production launcher/live-target verifier was wired, no native TUI task was submitted, and no live canary or recovery acceptance is claimed. Reverify on changes to the launch/identity contract, OMP extension, Herdr binding or authority path.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
