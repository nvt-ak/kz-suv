# Runtime capability evidence

This file records evidence, not a second operating procedure. Follow [agent-lifecycle.md](agent-lifecycle.md) for authorization, controlled validation, reuse/invalidation, live binding and recovery. The selected interface remains `herdr-app`; prepare each target incrementally in the current Main tab, with no full-layout barrier.

## Current installed execution evidence

Observed versions: `herdr-app 0.1.21`, `omp 19.7.0`. Reuse the following syntax while this capability evidence remains valid; do not run `omp --help` on every task or guide read. Rediscover only missing syntax or relevant version/configuration changes or contradictory behavior.

The Human requested direct interactive mode for all delegated workers after the successful retry. Launch policy is owned by [agent-lifecycle.md](agent-lifecycle.md); the commands below are the reusable interactive syntax, not permission to launch.

Start an interactive Peer in the authorized project cwd, optionally supplying the assignment as a positional startup message:

```sh
exec omp --model "kz/room-peer" "$brief"
```

For a read-only assignment, the observed interactive retry selected model `kz/room-peer`, thinking `low`, and tools limited to `read`. Model/effort flags were selected, not independently attested by the runtime. This read-only tool list does not authorize an implementation assignment; choose tools and effort under the actual grant.

`pane.split` accepts no folder argument. Build argv with the authorized absolute cwd and brief as separate arguments so shell metacharacters in either are not evaluated:

```sh
argv_json=$(jq -cn --arg cwd "$authorized_cwd" --arg brief "$brief" \
  '["/bin/bash", "-c", "cd \"$1\" && shift && exec omp --model kz/room-peer --thinking low --no-session --no-tools --tools read \"$@\"", "slp-worker", $cwd, $brief]')
herdr-app do pane.split --direction right --pane "$verified_current_pane_id" --argv "$argv_json"
```

This splits the verified Main pane in its current tab, not a new tab or space. It runs OMP interactively without `-p`/`--print`, an output pipeline or a process timeout. `--no-session` does not select print mode; the observed interactive worker remained available after handback. Do not resend a startup brief already delivered through argv.

### Observed interactive retry — 2026-12-16

The retry created a right-hand pane in the verified Main tab. The fresh Peer visibly acknowledged the task/revision, read `HC_OCHESTRATOR.md`, returned the requested exact sentence and Vietnamese explanation, and emitted `REVIEW_DONE`. The terminal showed a 6.8-second turn and then `idle`, with the interactive pane still open. Main inspected the actual surface and compared the response with the source before technical acceptance. Receipts and screenshots are retained in the authorized task conversation; opaque pane/terminal IDs are historical evidence, not reusable live bindings.

This establishes the bounded interactive smoke test, not code-implementation capability, native parent messaging or a lifecycle wait API. The earlier three-invariant report/review was not fully accepted: the reviewer missed incorrect source line references despite reporting PASS.

### Historical one-shot observations — not launch recipes

Earlier print-mode workers piped output through `tee`: they initially displayed only `Working...`, later returned reports with exit 0, and their panes disappeared after process exit. A log-wait operation timed out; that did not prove the worker was stuck or the split had failed. One attempt to split a completed worker's vanished pane returned `no pane`; Main refreshed its binding before launching elsewhere. These observations do not establish the cause of the Human-reported slowness and do not justify repeating that launch mode.

Older receipts include exit 0 in `/tmp/slp-smoke-01-author-a3.log` and `/tmp/slp-smoke-01-doc-author-r4.log`, and exit 130 after handback in `/tmp/slp-smoke-01-doc-r5.log`; that last handback was not successful completion. These ephemeral logs are not durable prerequisites. Structured parent messaging and native lifecycle wait remain unverified; retained logs do not establish those APIs.

## Upstream source and syntax evidence

Upstream revision `3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885` supplies these source-level facts:

| Operation / identity | Evidence | Remaining gap |
| --- | --- | --- |
| `herdr-app commands` | `src/control.rs` handles catalog before socket connection; `src/SKILL.md` documents local use | Installed syntax/version evidence when needed |
| `herdr-app --help` | Local syntax-discovery entry point | Installed syntax; do not invoke bare application |
| `ls` / `status` | `src/SKILL.md` describes live-window inspection | Intended authorized session and actual caller mapping |
| `$HC_TERMINAL_ID` | Terminal address, explicitly distinct from pane ID | Current machine/session and terminal-to-pane binding |
| `pane.split --direction right/down` | Historical Human layout examples | Installed explicit-target/cwd/focus semantics and observed result; layout examples are not launch requirements |
| Agent launch/read/delivery/wait | Application described as window control, not a complete lifecycle API | Verify only needed operations; window control alone proves none of these |
| Reviewer startup-file loading | Repository has Markdown adapters | No verified loading schema/API; optional if verified delivery supplies instructions |

Sources: [application control instructions](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/SKILL.md), [catalog implementation](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/control.rs).

## Provider execution evidence

| Provider | Launch into assigned existing pane | Readiness / brief acknowledgment | Evidence status |
| --- | --- | --- | --- |
| Claude Code | Unverified through selected interface | Unverified | Controlled validation needed before depending on this route |
| Codex | Unverified through selected interface | Unverified | Controlled validation needed before depending on this route |
| omp | Existing-pane launch unverified; current-tab atomic split+argv observed | ACK and completed report with exit 0 observed for r4, not r5 | Partial capability evidence only; r5 exited 130, latency cause unresolved; independent review and Lead acceptance of final documentation not completed |

For a validated route append installed version/config identity, operation and supported arguments, required capability/model/settings, observed result/evidence pointer, limitations and relevant invalidation conditions. Record `not configurable` for optional effort where applicable; never infer a setting was applied. Live session/worker identities and delivery receipts belong in the task record, referenced here only if appropriate to the authorized evidence scope. Syntax discovery is not execution acceptance.

## Historical observation — not current binding

On 2026-12-15 a terminal-address candidate could not be resolved against the contacted runtime; no Worker launch/control occurred. This is historical evidence only: it neither supplies current identity nor blocks a new correctly bound session. Resolve current live bindings through [agent-lifecycle.md](agent-lifecycle.md).
