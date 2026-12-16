# Runtime capability and compatibility records

## Current status
The tmux-first visible-pane workflow is a target, not verified operational support. `scripts/herdr_orchestrator.py` is a partial legacy core, not a tmux adapter; it needs migration. The current CLI must not be described as supporting tmux, auto-split, provider launch or delivery. A future tmux transport and separate provider adapters must establish those behaviors; tmux output capture is evidence, not lifecycle truth.

| Runtime | Discovery and launch | Prompt delivery and recovery | Live validation |
| --- | --- | --- | --- |
| OMP | Unverified; provider adapter and options not established | Unverified | Requires separate Human authorization |
| Claude Code | Unverified; provider adapter and options not established | Unverified | Requires separate Human authorization |
| Codex | Unverified; provider adapter and options not established | Unverified | Requires separate Human authorization |

For each provider, inspect installed help and configuration, record version, supported options, identity and permission behavior, and separately validate launch, readiness, delivery, acknowledgment, recovery and final evidence under explicit authorization. Never borrow another provider’s flags or treat configuration as proof of behavior. An unsupported or unverified operation blocks that route; do not silently substitute runtime or implement locally. Live acceptance authority is distinct from permission to write the design or implementation.

## Historical backend snapshot
The 2026-12-15 `hc` observations in research-and-design.md are historical only. They are not prerequisites, capability evidence or authorization for the tmux design.
