# KZ-16 — Isolated OMP capability evidence

Candidate `probe-r1`, 2026-12-20: installed `omp/19.8.2`, `herdr-app 0.1.21`, Node `24.15.0`, kz-suv base `7e3be21593d73ac9f3009515858eb3537226bf0c`. **Discovery only; functional acceptance incomplete.** This supplements the [19.8.0 baseline](provider-capability-matrix.md#41-omp-v1980).

## Scope and executed checks

Human authorized the isolated OMP probe. Main used a dedicated pane per attempt in its verified tab, a temporary cwd/profile/session directory, a credential-free environment and a sandbox denying network access. Each child was bounded to 12 seconds. The first attempt exited before `ready`: OMP requires a selected model even without a model turn. The one corrective retry configured an offline-only model at `127.0.0.1:1`; it did not send a model prompt, approve any action or use any pre-existing OMP session. Both probe panes were absent from the tab after exit; Main remained.

| Capability | Result for 19.8.2 | Limit |
| --- | --- | --- |
| RPC startup and shutdown | PASS: `ready` advertised protocol 1 with support for 1 and 2; stdin EOF led to `session_shutdown` and process exit 0. | Default wire protocol only; no reconnect or v2 negotiation tested. |
| Native session identity | PASS: `get_state.sessionId` matched `session_start`; `new_session` changed the ID and emitted `session_switch`. | No pane-to-daemon identity binding, native turn identity, resume or persistence replay verified. |
| Explicit extension loading and slash command | PASS: extension loaded via `--no-extensions -e`; `prompt` routed a local slash command and its handler observed the exact probe task, scope and revision with native session ID. | RPC success is admission, not operative ack. The handler only recorded probe arguments; there was no daemon grant, registration, or activation. |
| Execution and approval observation | Not tested. | No authenticated/local model turn, real approval request or verified approval lifecycle. |
| Structured usage and provenance | Not tested. | No model/tool usage, replay dedup, instruction visibility or pricing coverage established. |
| Automatic registration | Not verified. | A startup event is not consent. No manual pane was adopted. |

Evidence originals: `initial-stderr`, `frames.jsonl`, `work/extension.jsonl`, `result` and both pane receipts under local probe directory `/tmp/kz16-omp.Y9sjyLqB` (ephemeral). Sources: installed OMP `rpc.md`, `extensions.md` and `extension-loading.md`, plus `omp --help`.

Invalidate affected results on binary, wire protocol, extension loader, startup/model settings or session schema changes; revalidate target binding on change of pane, terminal, session or daemon connection. Do not generalize this probe to an interactive/manual pane, Claude or Codex.

## Functional acceptance gate

The probes on this page are discovery evidence, separate from the [KZ-16 candidate acceptance record](../../tasks/16-m5-omp-bridge.md#functional-acceptance-record). Candidate c1 verifies daemon-side binding and exact-revision acknowledgment against real OMP in isolated owned stdio; no live Herdr or dispatch acceptance.

## Model-backed addendum — `probe-r2`

Same installed versions and kz-suv base. After separate Human approval, Main launched one OMP RPC UI process in a fresh scratch profile and owned pane, with one prompt to `kz/room-peer`, only `read,write` enabled, no ambient extensions, and a filesystem write sandbox. The only prompt content was synthetic; the profile's copied provider config was removed after the run. The process exited 0 on stdin EOF; the probe terminal and pane were absent afterward while Main remained.

| Capability | Executed result | Limit |
| --- | --- | --- |
| Model and tool execution observation | PASS: `agent_start`, `turn_start`/`turn_end` and terminal `agent_end`; matching `tool_execution_start`/`tool_execution_end` IDs for a successful fixture read. | One RPC connection and session; not daemon delivery, reconnect or a stable native run identity across sessions. |
| Native tool approval observation | PASS: `extension_ui_request` with `approval: true` referenced the same `toolCallId` as the gated write. The host sent cancellation, the call ended with `isError: true`, and the output file did not exist. | No approval was granted or impersonated. Positive approval, remembered grants and arbitrary tool coverage were not exercised. |
| Structured usage and provenance | Partial: assistant `message_end` carried `usage` and `responseId`; the same observations also appeared in `turn_end`. One response ID was `chatcmpl-keepalive`. | Do not count both event families, assume global uniqueness of `responseId`, or claim replay-safe attribution, pricing or instruction visibility. |

Sanitized event receipt: `evidence.jsonl`, `result` and `pane.json` under `/tmp/kz16-omp-model.aulhT2iC` (ephemeral). Revalidate approval UI and usage/event semantics on provider route, OMP version/protocol or relevant policy setting changes. No daemon was contacted and no existing pane was adopted.
