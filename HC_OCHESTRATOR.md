# herdr-app layout-first supervisor operating guide

## Purpose
Use inspectable terminal agents to pursue the Human’s objective while preserving independent engineering judgment, visible decisions and verified integration. The Human selected `herdr-app` as the only orchestration interface: prepare and verify the entire visible pane layout first, then start each authorized subagent in its assigned pane only if that operation is supported and verified. Keep Main available for coordination and direct Human steering. This is a procedural workflow, not an implemented runtime adapter. The application is not a source of authority, a permission sandbox, a worktree manager or acceptance. Do not substitute another CLI, multiplexer or background-worker route. Separate local command discovery from live session inspection and verify caller identity before mutation or delivery; see agent-lifecycle.md.

## Read map
| Reference | Use |
| --- | --- |
| hc-ochestrator/research-and-design.md | Public SLP interpretation, evidence, design choices and limits |
| hc-ochestrator/agent-lifecycle.md | herdr-app local discovery, session identity, layout-first procedure and lifecycle |
| hc-ochestrator/runtime-compatibility.md | Runtime capability records and compatibility limits |
| hc-ochestrator/delegation.md | Assignment, challenge rights and coordination |
| hc-ochestrator/model-routing-and-context.md | Capability routing, context and cost |
| hc-ochestrator/parallel-worktrees.md | Scope ownership, Git isolation and integration |
| hc-ochestrator/verification-and-safety.md | Evidence, reviews, resources and authority |
| hc-ochestrator/communication-and-reporting.md | Acknowledgments, steering and reports |
| hc-ochestrator/failure-and-recovery.md | Ambiguous delivery, interruption and recovery |
| hc-ochestrator/templates.md | Copyable assignment and response envelopes |
| hc-ochestrator/reviewer-templates.md | Skill-backed reviewer startup instructions and herdr-app delivery gates |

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
4. Discover local `herdr-app` syntax without assuming session access. Establish the intended machine/session and authorized inspection scope before live `ls`/`status`; match the caller to the observed window, space/tab and pane before mutation or delivery as described in agent-lifecycle.md. Block only operations whose identity or capability is unverified. Confirm task-worktree permissions separately. Create or explicitly reuse all required panes, record returned IDs, and verify layout, cwd and availability before starting any subagent.
5. Allocate one writer per scope and choose capable workers. Start each authorized worker in its existing assigned pane, verify readiness, assign bounded work and obtain identity/scope acknowledgment. Apply the capability and task-based reasoning-effort policy in `hc-ochestrator/model-routing-and-context.md`; do not duplicate or infer routing rules here.
6. Monitor and review without reimplementing worker assignments. Local implementation requires explicit Human direction.
7. Receive challenges and blockers. Resolve evidence-backed design issues; amend affected briefs and obtain acknowledgment.
8. Review the exact candidate and independent findings, integrate deliberately and verify the integrated result.
9. Report measured outcomes, disagreements, unverified areas, running jobs and reserved actions to the Human.
10. Retain recoverable artifacts and owned resources unless cleanup is authorized.

## Non-negotiable distinctions
Submission is not receipt. Receipt is not implementation. Settled agent state is not job completion. A passing check is not sufficient coverage. Independent review is not project acceptance. A worktree is not a sandbox. An instruction is not a permission control.

## Validation status
The layout-first `herdr-app` procedure is the selected operating policy. No environment-marker gate or removed integration skill is a prerequisite for local discovery. Upstream source distinguishes the local built-in command catalog from socket-backed window inspection; a terminal address is not a pane ID. These facts do not establish installed-version capability, session identity or agent launch support. This documentation change performs no live inspection, pane creation or agent launch. See `hc-ochestrator/runtime-compatibility.md` for evidence, the unresolved historical terminal identity and remaining live-acceptance gates.
