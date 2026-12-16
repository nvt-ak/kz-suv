# Runtime capability and compatibility records

## Current status
The Herdr-first visible-pane workflow is a target, not verified operational support. The concrete Herdr CLI adapter is blocked pending verified CLI contracts; runtime-independent wrapper work does not prove pane creation, focus behavior, prompt delivery, authentication or task completion. No live Herdr calls or worker launches were performed for this documentation change.

| Runtime | Discovery and launch | Prompt delivery and recovery | Live validation |
| --- | --- | --- | --- |
| OMP | Unverified; adapter and native options not established | Unverified | Blocked pending separate Human authorization and bounded live validation |
| Claude Code | Unverified; adapter and native options not established | Unverified | Blocked pending separate Human authorization and bounded live validation |
| Codex | Unverified; adapter and native options not established | Unverified | Blocked pending separate Human authorization and bounded live validation |

For each runtime, inspect current installed help and configuration, record version, supported options, identity and permission behavior, and separately validate launch, readiness, delivery, acknowledgment, recovery and final evidence under explicit authorization. Never borrow another provider’s flags or treat configuration as proof of behavior. An unsupported or unverified operation blocks that route; do not silently substitute runtime or implement locally.

## Historical hc snapshot, 2026-12-15
`hc` and `herdr-core` reported 0.1.23 and resolved to the same binary. Help, core status and templates were inspected; the template list was empty, and the supplied `HC_TERMINAL_ID` did not resolve. Codex help exposed several options, but profile contents and live behavior were not audited. No worker was launched or controlled. These observations concern that historical core only; they neither define current Herdr pane capabilities nor authorize a launch. Recheck current capability and identity for each session.
