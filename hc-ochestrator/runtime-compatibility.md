# Runtime capability evidence

This file records evidence, not a second operating procedure. Follow [agent-lifecycle.md](agent-lifecycle.md) for authorization, controlled validation, reuse/invalidation, live binding and recovery. The selected interface remains `herdr-app`; prepare each target incrementally in the current Main tab, with no full-layout barrier.

## Current installed execution evidence

Observed versions: `herdr-app 0.1.21`, `omp 19.7.0`. Reuse the following syntax while this capability evidence remains valid; do not run `omp --help` on every task or guide read. Rediscover only missing syntax or relevant version/configuration changes or contradictory behavior.

Start an interactive Peer in the authorized project cwd:

```sh
omp --model "kz/room-peer"
```

Observed read-only one-shot form (`brief` contains the assignment):

```sh
omp --model "kz/room-peer" --thinking low --no-session --no-tools --tools read -p "$brief"
```

The one-shot form produced an acknowledgment, report and exit 0. Model/effort flags were selected, not independently attested by the runtime. This read-only tool list does not authorize an implementation assignment; choose tools and effort under the actual grant.

Split the verified Main pane in its current tab, not a new tab or space:

```sh
herdr-app do pane.split --direction right --pane "$verified_current_pane_id" --argv "$argv_json"
```

`pane.split` accepts no folder argument. For an interactive worker, `argv_json` can contain the following JSON; replace the project path with the authorized absolute cwd, quoting it for the shell:

```json
["/bin/bash", "-c", "cd '/absolute/authorized/project' && exec omp --model \"kz/room-peer\""]
```

Current-tab split, returned pane/terminal mapping, acknowledgment and a completed report with exit 0 were observed. A later attempt ended with exit 130 after emitting a handback; its handback is not successful completion. Human reported slow pane creation and an apparent error; cause remains unresolved. Do not treat this route as an end-to-end SLP PASS.

Receipts remain in the authorized task conversation; local logs `/tmp/slp-smoke-01-author-a3.log` and `/tmp/slp-smoke-01-doc-author-r4.log` show exit 0, while `/tmp/slp-smoke-01-doc-r5.log` shows exit 130. These logs are ephemeral, not durable capability prerequisites or reusable live identities. Structured parent messaging and native lifecycle wait remain unverified; reading a retained log does not establish those APIs.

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
