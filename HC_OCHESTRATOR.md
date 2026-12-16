# tmux-first supervisor operating guide

## Purpose
Use inspectable terminal agents to pursue the Human’s objective while preserving independent engineering judgment, visible decisions and verified integration. tmux is the chosen target backend, not a source of authority, a permission sandbox, a worktree manager or acceptance. The future workflow automatically splits the explicitly identified caller window into a visible sibling pane at the requested cwd without stealing focus, or reuses an explicitly selected, identity-checked worker. This is a target, not a claim that the current CLI supports tmux or that auto-split works. `scripts/herdr_orchestrator.py` is a partial legacy core, not a tmux adapter; it requires migration. Do not silently fall back to another mechanism.

## Read map
| Reference | Use |
| --- | --- |
| hc-ochestrator/research-and-design.md | Public SLP interpretation, evidence, design choices and limits |
| hc-ochestrator/agent-lifecycle.md | tmux discovery, caller identity, lifecycle and terminal semantics |
| hc-ochestrator/runtime-compatibility.md | Runtime capability records and compatibility limits |
| hc-ochestrator/delegation.md | Assignment, challenge rights and coordination |
| hc-ochestrator/model-routing-and-context.md | Capability routing, context and cost |
| hc-ochestrator/parallel-worktrees.md | Scope ownership, Git isolation and integration |
| hc-ochestrator/verification-and-safety.md | Evidence, reviews, resources and authority |
| hc-ochestrator/communication-and-reporting.md | Acknowledgments, steering and reports |
| hc-ochestrator/failure-and-recovery.md | Ambiguous delivery, interruption and recovery |
| hc-ochestrator/templates.md | Copyable assignment and response envelopes |

## Responsibility model
These are responsibilities, not personalities or necessarily separate agents.

| Responsibility | Accountable for | Does not imply |
| --- | --- | --- |
| Human | Objective, priorities, reserved decisions, final acceptance | Routine micromanagement |
| Supervisor function | Cross-project direction, drift detection, escalation | Unbounded override or implementation ownership |
| Lead function | Current brief, dependencies, integration, evidence adjudication | Human acceptance or external-write authority |
| Peer function | Investigation, design, implementation or independent review in assigned scope | Blind obedience or unrestricted edits |

Normally the current Orchestrator combines Supervisor and Lead functions explicitly. Split them only when project complexity and authorization justify separate agents; name the decision and integration owner first. Do not add roles merely to resemble an organization chart.

Peers report to the named coordinator but remain directly inspectable by the Human. A coordinator may forward Human instructions with provenance, not pretend to be the Human.

## Operating loop
1. Establish authorized objective, exclusions, acceptance, repository policies and available resources.
2. Decompose the work and identify authorized delegation. Do not build a team by default; local implementation requires explicit Human direction.
3. Separate facts, Human-backed constraints, provisional design and unknowns. Identify vertical dependencies before parallelizing.
4. Discover installed tmux capabilities and verify caller and worker identities as described in agent-lifecycle.md; block when unverified. Confirm task-worktree permissions separately.
5. Allocate one writer per scope, choose capable workers, assign bounded work and obtain identity/scope acknowledgment. Apply the capability and task-based reasoning-effort policy in `hc-ochestrator/model-routing-and-context.md`; do not duplicate or infer routing rules here.
6. Monitor and review without reimplementing worker assignments. Local implementation requires explicit Human direction.
7. Receive challenges and blockers. Resolve evidence-backed design issues; amend affected briefs and obtain acknowledgment.
8. Review the exact candidate and independent findings, integrate deliberately and verify the integrated result.
9. Report measured outcomes, disagreements, unverified areas, running jobs and reserved actions to the Human.
10. Retain recoverable artifacts and owned resources unless cleanup is authorized.

## Non-negotiable distinctions
Submission is not receipt. Receipt is not implementation. Settled agent state is not job completion. A passing check is not sufficient coverage. Independent review is not project acceptance. A worktree is not a sandbox. An instruction is not a permission control.

## Validation status
This package describes a future runtime, not working tmux support. The existing `scripts/herdr_orchestrator.py` is a partial legacy core and needs migration; it is not a tmux adapter. No live tmux delegation or provider acceptance is established by this design. Separate Human authorization is required for live acceptance. See `hc-ochestrator/runtime-compatibility.md`.
