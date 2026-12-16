# Herdr-first supervisor operating guide

## Purpose
Use inspectable terminal agents to pursue the Human’s objective while preserving independent engineering judgment, visible decisions and verified integration. Herdr is the preferred terminal mechanism, not a source of authority, a permission sandbox, a worktree manager or acceptance. The intended workflow creates a visible sibling pane in the current tab and requested cwd without stealing focus, or reuses an explicitly selected, identity-checked available worker. This is a target contract, not currently verified operational support: the concrete Herdr adapter and live runtime validation remain blocked. Do not claim auto-split works or silently fall back to another mechanism.

## Read map
| Reference | Use |
| --- | --- |
| hc-ochestrator/research-and-design.md | Public SLP interpretation, evidence, design choices and limits |
| hc-ochestrator/agent-lifecycle.md | Herdr discovery, caller identity, lifecycle and terminal semantics |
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
4. Discover installed Herdr capabilities and verify caller and worker identities as described in agent-lifecycle.md; block when unverified. Confirm task-worktree permissions separately.
5. Allocate one writer per scope, choose capable workers, assign bounded work and obtain identity/scope acknowledgment. Apply the capability and task-based reasoning-effort policy in `hc-ochestrator/model-routing-and-context.md`; do not duplicate or infer routing rules here.
6. Monitor and review without reimplementing worker assignments. Local implementation requires explicit Human direction.
7. Receive challenges and blockers. Resolve evidence-backed design issues; amend affected briefs and obtain acknowledgment.
8. Review the exact candidate and independent findings, integrate deliberately and verify the integrated result.
9. Report measured outcomes, disagreements, unverified areas, running jobs and reserved actions to the Human.
10. Retain recoverable artifacts and owned resources unless cleanup is authorized.

## Non-negotiable distinctions
Submission is not receipt. Receipt is not implementation. Settled agent state is not job completion. A passing check is not sufficient coverage. Independent review is not project acceptance. A worktree is not a sandbox. An instruction is not a permission control.

## Validation status
This package is documentation, not an installed runtime. The following is a historical snapshot, not a current health gate; repeat capability and identity checks for each orchestration session as described in hc-ochestrator/agent-lifecycle.md and hc-ochestrator/runtime-compatibility.md. On 2026-12-15, installed `hc` / `herdr-core` 0.1.23 help, skill, focused command help, templates and core status were inspected. Both executable aliases resolve to the same binary. The core reported 0.1.23 and the template list was empty. The supplied `HC_TERMINAL_ID` did not resolve in that core, so no Worker launch/control was attempted. Live delegation remains unverified; see hc-ochestrator/runtime-compatibility.md.
