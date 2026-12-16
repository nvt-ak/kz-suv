# herdr-app capability and identity records

## Selected interface and validation status

Use `herdr-app` only. Prepare and verify the complete visible pane layout before
launching authorized subagents into their assigned existing panes. Main
coordinates; Reviewer and Tester are optional role assignments. The procedural
authority is [agent-lifecycle.md](agent-lifecycle.md).

This is an operating policy, not an implemented adapter or proof of application
agent-lifecycle support. No environment-marker gate or removed integration skill
is required for local command discovery. Missing markers do not establish that
the Human is using another application. This policy update performs no live
window inspection, split, launch, prompt delivery or recovery experiment.

## Discovery and live-session boundaries

Upstream application revision `3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885` supplies
these source-level facts; installed-version behavior still needs verification:

| Operation or identity | Evidence | Gate / remaining verification |
| --- | --- | --- |
| `herdr-app commands` | `src/control.rs` prints the built-in catalog before socket connection; `src/SKILL.md` documents use without an open window | Local discovery allowed without session identity; does not establish live capability |
| `herdr-app --help` | Local syntax discovery entry point | Inspect installed syntax; do not invoke the bare application |
| `herdr-app ls` / `herdr-app status` | `src/SKILL.md` identifies running-window inspection | Establish intended machine/session and authorized read-only scope before calling; match caller to actual window, space/tab and pane before mutation |
| Optional `$HC_TERMINAL_ID` | `src/SKILL.md` defines a terminal address, explicitly not a pane ID | Candidate only; verify machine/session and terminal-to-pane mapping; absence does not prove the Human is outside the application |
| `herdr-app do pane.split --direction right/down` | Human-provided layout examples, not installed-version acceptance | Verify installed arguments, explicit source pane, cwd/focus behavior and returned IDs after identity verification |
| Launch/read/message/wait for an agent | Upstream describes the application as window control, not a complete agent lifecycle interface | Verify each required operation independently; if unavailable, block that route and obtain Human direction without substituting another CLI |
| Reviewer startup-file loading | Repository contains skill-backed Markdown startup instructions | Not a verified application schema, discovery path or launch API; do not infer support from symlinks or pane splitting |

Sources:
- [Application identity and control instructions](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/SKILL.md)
- [Local catalog before socket connection](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/control.rs)

## Unresolved historical identity

On 2026-12-15 a terminal-address candidate could not be resolved against the
contacted runtime. No Worker launch/control occurred. The unresolved address is
not a pane ID or verified current caller identity. Do not reuse it or infer that
the runtime contacted was the correct machine/session. Resolve a fresh mapping
within the intended, authorized inspection scope before any live mutation.

## Provider records

| Provider | Launch into assigned pane | Readiness / brief acknowledgment | Status |
| --- | --- | --- | --- |
| Claude Code | Unverified through the selected interface | Unverified | Must validate before delegation |
| Codex | Unverified through the selected interface | Unverified | Must validate before delegation |
| omp | Unverified through the selected interface | Unverified | Must validate before delegation |

For each provider, record actual installed help/version evidence, caller and
worker identities, model/profile and supported effort, cwd, launch target,
readiness, delivery result, acknowledgment, output inspection and cleanup
semantics. A role label, command default or quiet screen is not capability or
readiness evidence. Readiness precedes manual delivery. If a verified API
already delivered the brief, inspect that call's readiness/delivery result and
wait for identity/scope/revision acknowledgment without resending.

Never infer support from another provider or interface. Unsupported operations
block that route; they do not authorize alternate runtimes, local implementation,
application restart/upgrade or an unrelated live acceptance experiment.
