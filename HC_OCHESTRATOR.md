# Herdr layout-first supervisor operating guide

## Purpose
Use inspectable terminal agents to pursue the Human’s objective while preserving independent engineering judgment, visible decisions and verified integration. The Human selected Herdr through `herdr-app`: prepare and verify the entire visible pane layout first, then start each authorized subagent in its assigned pane. Keep Main available for coordination and direct Human steering. This is a procedural workflow, not a claim that an orchestration script already implements it. Herdr is not a source of authority, a permission sandbox, a worktree manager or acceptance. Do not substitute tmux, background workers or `hc run` followed by `terminal.keep`. Verify installed command syntax and caller identity before live actions; see agent-lifecycle.md.

## Read map
| Reference | Use |
| --- | --- |
| hc-ochestrator/research-and-design.md | Public SLP interpretation, evidence, design choices and limits |
| hc-ochestrator/agent-lifecycle.md | Herdr discovery, layout-first procedure, caller identity and lifecycle |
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
4. Inside a Herdr-managed pane, discover installed `herdr-app` capabilities and verify caller identity as described in agent-lifecycle.md; block when unverified. Confirm task-worktree permissions separately. Create or explicitly reuse all required panes, record their returned IDs, and verify layout, cwd and availability before starting any subagent.
5. Allocate one writer per scope and choose capable workers. Start each authorized worker in its existing assigned pane, verify readiness, assign bounded work and obtain identity/scope acknowledgment. Apply the capability and task-based reasoning-effort policy in `hc-ochestrator/model-routing-and-context.md`; do not duplicate or infer routing rules here.
6. Monitor and review without reimplementing worker assignments. Local implementation requires explicit Human direction.
7. Receive challenges and blockers. Resolve evidence-backed design issues; amend affected briefs and obtain acknowledgment.
8. Review the exact candidate and independent findings, integrate deliberately and verify the integrated result.
9. Report measured outcomes, disagreements, unverified areas, running jobs and reserved actions to the Human.
10. Retain recoverable artifacts and owned resources unless cleanup is authorized.

## Non-negotiable distinctions
Submission is not receipt. Receipt is not implementation. Settled agent state is not job completion. A passing check is not sufficient coverage. Independent review is not project acceptance. A worktree is not a sandbox. An instruction is not a permission control.

## Validation status
The layout-first Herdr procedure is the selected operating policy. This documentation change does not implement or validate a runtime adapter. The authoring session lacked `HERDR_ENV=1`; no Herdr discovery, pane creation or agent launch was performed. The Human-provided `herdr-app do pane.split` examples are not yet verified against installed help, and the documented `herdr` interface is not proof of `herdr-app` compatibility. See `hc-ochestrator/runtime-compatibility.md` for remaining capability and live-acceptance gates.
