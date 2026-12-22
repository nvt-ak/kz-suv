# KZ-19 — Per-provider native resume acceptance

- Trạng thái: **acceptance blocked** — đã đối chiếu từng provider và ghi outcome dưới đây; chưa provider nào có native resume/context/run binding runtime proof. Không complete M4b hoặc ba-provider recovery.
- Milestone: M4b.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §9.2; M4b; companion §7.
- Dependencies: [KZ-15](15-m4a-recovery-foundation.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md)
- GAP liên quan: G06,G19.
- Scenario liên quan: T10,T11,T21,T38.

## Phạm vi và công việc

Thực hiện acceptance riêng OMP/Claude/Codex ngay khi bridge tương ứng sẵn sàng; không đợi cả ba để bắt đầu phần độc lập. Verify native session/context/run binding, resume failure và provider switching với grants/checkpoints/uncertain commands preserved.

## Deliverables

Three provider recovery evidence records và explicit unsupported/manual outcomes.

## Acceptance

Full ba-provider recovery chưa complete khi một provider blocked trừ Human đổi scope; không replacement nếu chưa verify old session disposition/authority.

## Per-provider recovery evidence — 2026-12-22

Candidate: checkout `master` tại `558999b`; runtime package `0.1.0`, installed `omp/19.8.6`, Claude Code `2.1.332`, `codex-cli 0.178.0`. Evidence level: source inspection, installed version queries and existing scoped OMP delivery record only; **không chạy native resume, provider switch, fault injection hoặc control trên live target**. Version queries không xác nhận resume capability. Không sử dụng phiên Human đang chạy làm fixture.

| Provider | Bridge/candidate evidence | Native resume/context/run outcome | Failure/manual outcome |
| --- | --- | --- | --- |
| OMP | [KZ-16](16-m5-omp-bridge.md): bounded authenticated delivery và native ack trong owned pane cho KZ-17; [probe](../docs/discovery/kz16-omp-probe.md) ghi identity/event trong một RPC connection. Matrix ghi `--restore`, `--session-id` và JSONL `id`/`cwd` (baseline v19.8.0; installed hiện tại 19.8.6). | **NOT VERIFIED**: không có thử nghiệm resume sau gián đoạn trên cùng native session, đối chiếu context/checkpoint/run identity và authority sau attach. Ack của một delivery không chứng minh resume. | **MANUAL_REQUIRED**; không auto-resume/replace/resend. Chưa exercise failure của `--restore` trên owned session. |
| Claude | [KZ-17](17-m5-claude-bridge.md): candidate bridge còn static, chưa independent Peer/Lead functional acceptance. Matrix v2.1.332 mô tả `--resume <id>`, `--session-id`, transcript `sessionId`; installed cùng version. | **NOT VERIFIED**: CLI/help và transcript shape không chứng minh session còn sống, context được phục hồi, hoặc run binding qua restart. | **MANUAL_REQUIRED**; không adopt hook/pane hay thử resume trên phiên không sở hữu. Không có failure-path runtime proof. |
| Codex | [KZ-18](18-m5-codex-bridge.md): bridge blocked vì thiếu registration/ack runtime evidence. Matrix ghi `codex resume`, rollout `session_meta.session_id`; baseline v0.166.0, installed v0.178.0 và sampled rollout trước đó v0.172.0. | **NOT VERIFIED**: version drift vô hiệu suy diễn capability; không có bound native session/context/run proof. | **UNSUPPORTED/UNVERIFIED for automated recovery → MANUAL_REQUIRED**; không chọn app-server/hook/resume route từ help hoặc rollout cũ. Không có failure-path runtime proof. |

### Coverage and acceptance boundary

- T10: fail-closed manual outcome cho cả ba; **chưa test** lỗi native resume thực tế. T11: **chưa đạt** cho cả ba; native identity và restored context chưa được đối chiếu trên resumed session. T21: **chưa đạt**; không có provider switch test chứng minh grant, checkpoint, uncertain commands còn nguyên. T38: **blocked đúng contract**; completed discovery hoặc OMP dispatch không thay full three-provider acceptance. G06/G19 vẫn mở.
- Foundation [KZ-15](15-m4a-recovery-foundation.md) có transport/terminal/workflow barriers nhưng chưa runtime acceptance. `runtime/src/observation/recovery.ts` trả `manual_required` cho route `provider-native` khi không có native evidence; không nâng terminal survival thành provider recovery. `runtime/src/persistence/recovery.ts` giữ checkpoint/ownership và chặn uncertain attempts; static implementation không phải proof provider switching.
- Không tạo replacement: chưa xác minh old session disposition, quyền đối với phiên cũ hoặc action-scoped authority. Không chiếm coordinator, không dispatch, không replay uncertain send. Independent Peer review và named accepting Lead cho candidate functional tương ứng vẫn phải hoàn tất; evidence record này không phải Peer acceptance.
- Gate để hoàn tất: với từng provider trên owned isolated session được cấp quyền, ghi native session ID + context snapshot + run binding trước/sau resume, thất bại resume (explicit degraded/manual), reconcile checkpoint/grant/uncertain attempts qua switch và xác nhận old session disposition/authority trước bất kỳ replacement. KZ-17/18 cần bridge functional gate trước; không cho một provider blocked được tính là full M4b.
- Invalidation: thay CLI/bridge revision hoặc session schema, hooks/config, Core/App binding, operative grant/revision, process/session incarnation, checkpoint hay command-ledger state; phải tái xác minh theo từng provider. Installed version lệch baseline đặc biệt ở OMP/Codex, không dùng static baseline để promote support.

### Checks actually performed

Source contract §8, §9.2, M4a/M5/M4b và T10/T11/T21/T38, companion §7, `tasks/COVERAGE.md`, three bridge tasks, provider capability matrix và recovery implementation đã được đọc; `git status --short --branch`, `git worktree list`, `omp --version`, `claude --version`, `codex --version`, và read-only Herdr inventory đã chạy. Không chạy test/provider resume: documentation-only acceptance record; các runtime assertions ở trên giữ **NOT VERIFIED**. Herdr inventory chỉ có Main pane `t1tb` trong tab 1 và pane `t1z0` chưa xác định ownership trong tab 2; không có pane Peer review KZ-19 xác minh được để kết thúc/đóng an toàn. Không tự đóng pane khác task.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
