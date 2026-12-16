# Runtime capability and compatibility records

## Selected procedure and validation status

The Human selected Herdr through `herdr-app`: create and verify the complete visible pane layout before launching subagents into their assigned existing panes. Main coordinates; Reviewer and Tester are optional role assignments. The procedural authority is agent-lifecycle.md.

This is a documented operating choice, not a claim that a local script implements it. The authoring session lacked `HERDR_ENV=1`, so no Herdr CLI discovery, server inspection, split, launch or prompt delivery was performed. Do not inspect/control Herdr from outside a managed pane or force the environment variable to bypass that boundary.

| Interface or operation | Evidence | Remaining gate |
| --- | --- | --- |
| `herdr-app do pane.split --direction right/down` | Human-provided examples | Check installed help inside Herdr; verify explicit target, cwd, focus and returned IDs |
| `herdr-app` agent launch into existing panes | Requested workflow, no verified syntax | Discover supported operation and validate provider identity/readiness |
| `herdr` pane/agent CLI | Herdr skill documents split followed by start in an existing pane | Not evidence of `herdr-app` command or JSON compatibility; no silent binary substitution |

## Provider records

| Runtime | Launch into assigned pane | Prompt delivery and recovery | Live validation |
| --- | --- | --- | --- |
| OMP | Unverified | Unverified | Requires authorized task and managed Herdr session |
| Claude Code | Unverified | Unverified | Requires authorized task and managed Herdr session |
| Codex | Unverified | Unverified | Requires authorized task and managed Herdr session |

For each provider, inspect installed help/configuration and record version, supported options, model/profile/effort, identity and permission behavior. Validate launch, readiness, delivery, acknowledgment, recovery and final evidence separately. Never borrow another provider's flags or treat configuration, terminal output or an idle badge as proof of acceptance. An unsupported or unverified operation blocks that route; do not substitute a runtime or implement the worker's assignment locally.

## Historical routes

The earlier tmux target and the 2026-12-15 `hc` observations in research-and-design.md are historical, not capability evidence or the selected operating route. `hc run` followed by `terminal.keep` is not this layout-first procedure. Documentation does not authorize starting a server, upgrading the application or running an unrelated live acceptance experiment.
