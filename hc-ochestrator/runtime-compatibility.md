# Runtime capability evidence

This file records evidence, not a second operating procedure. Follow [agent-lifecycle.md](agent-lifecycle.md) for authorization, controlled validation, reuse/invalidation, live binding and recovery. The selected interface remains `herdr-app`; targets are prepared incrementally with no full-layout barrier. This documentation update performs no live validation and changes no installed configuration.

## Source and syntax evidence, not installed acceptance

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
| omp | Unverified through selected interface | Unverified | Controlled validation needed before depending on this route |

For a validated route append installed version/config identity, operation and supported arguments, required capability/model/settings, observed result/evidence pointer, limitations and relevant invalidation conditions. Record `not configurable` for optional effort where applicable; never infer a setting was applied. Live session/worker identities and delivery receipts belong in the task record, referenced here only if appropriate to the authorized evidence scope. Syntax discovery is not execution acceptance.

## Historical observation — not current binding

On 2026-12-15 a terminal-address candidate could not be resolved against the contacted runtime; no Worker launch/control occurred. This is historical evidence only: it neither supplies current identity nor blocks a new correctly bound session. Resolve current live bindings through [agent-lifecycle.md](agent-lifecycle.md).
