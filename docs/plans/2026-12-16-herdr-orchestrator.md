---
title: Herdr-first orchestration with a deterministic delegation wrapper
date: 2026-12-16
type: implementation_plan
---

# Herdr-first Orchestration

## Goal Capsule

- Objective: kz-suv acts as the Human's supervisor, delegating implementation into visible panes and independently checking outcomes.
- Means: instruction policy plus a small executable wrapper around the supported Herdr CLI.
- Authority: planning is authorized; worker launches, production implementation and external publication are not authorized by this document.
- Stop conditions: outside Herdr, unverified caller identity, unsupported runtime, ambiguous delivery, permission questions, or incompatible CLI behavior must produce an explicit blocked outcome rather than silent fallback.
- Completion: local deterministic tests plus separately authorized live acceptance for each supported runtime.

## Product Contract

### Problem Frame

The repository currently supplies Markdown instructions rather than executable orchestration.
Its hc-oriented operating model does not establish visible pane creation, and it allows the supervisor to implement critical-path work locally.
The desired behavior requires both a revised supervisor contract and deterministic terminal operations.

### Requirements

- R1. Supervisor responsibilities are decomposition, assignment, monitoring, review, integration coordination and reporting. Local implementation is an explicit fallback, never an unannounced response to delegation failure.
- R2. Authorized delegation creates a sibling Herdr pane in the current tab and intended cwd without stealing focus. An explicitly selected existing worker can instead be reused after identity and availability checks.
- R3. OMP, Claude Code and Codex have separate capability records and adapters; unsupported capabilities must fail clearly, not inherit another runtime's flags.
- R4. Every task records owner, runtime, cwd, scope, acceptance criteria, pane/agent identity, delivery evidence and verification state.
- R5. Submitted, acknowledged, working, blocked, settled and verified are distinct. Terminal idle/done is not task acceptance.
- R6. Ambiguous start/prompt timeouts require reconciliation before retry; no automatic duplicate prompts or launches.
- R7. Approval dialogs remain Human decisions. Worker output cannot grant authority or bypass a denied action.
- R8. Cleanup affects only task-owned resources, with running work and uncertain ownership preserved and reported.
- R9. Existing worktree ownership, independent review and secret-protection rules remain intact. jwcsr-* environment-copy requirements apply before any commands in newly created worktrees.

### Scope Boundaries

Herdr is the only initial terminal backend. No tmux nesting, tmux adapter, scheduler, autonomous task selection, automatic Git publication, global skill installation, or edits to personal OMP/Claude/Codex configuration.
Native in-process subagents are not represented as visible pane workers; their use must be separately identified rather than described as auto-pane delegation.
The wrapper is a mechanism, not another LLM supervisor.

## Planning Contract

### Key Technical Decisions

- KTD1. session-settled: instruction plus executable wrapper. The Human selected this over instruction-only operation.
- KTD2. Herdr-first. Keep policy provider-neutral while using the installed Herdr CLI for terminal mechanics; do not infer current Herdr limitations from historical hc snapshots.
- KTD3. Use a small Python 3 standard-library CLI and unittest tests, avoiding a package/dependency framework. Invoke processes with argument arrays, never interpolated shell commands. Implementation must verify Python availability before adopting this choice; lack of Python is a surfaced prerequisite, not permission to install it.
- KTD4. Proposed additions live under `scripts/` and `tests/`; task state is local, ignored, private and versioned independently of source. Persist only task metadata and operational receipts, not credentials or full transcripts by default. State updates are atomic, and concurrent operations on one task are rejected or serialized.
- KTD5. Capability discovery precedes adapter implementation. The existing Herdr skill prohibits inspecting/controlling a focused session outside Herdr; the current session has HERDR_ENV!=1. No live validation is claimed.
- KTD6. Preserve existing historical `ochestrator` paths. Replace hc-exclusive active policy consistently; retain historical observations only with explicit scope/version labels.

### Evidence and Constraints

- `AGENTS.md:11-13` makes hc the operating entry point and exclusive runtime for persistent operations; this must be revised explicitly, not silently bypassed.
- `HC_OCHESTRATOR.md:34-42` and `hc-ochestrator/delegation.md:3-4` establish local-worker behavior that conflicts with the desired supervisor default.
- `hc-ochestrator/model-routing-and-context.md:14,21-25` and `hc-ochestrator/agent-lifecycle.md:18` contain inconsistent effort policies.
- `hc-ochestrator/verification-and-safety.md:3-15` already distinguishes claims, verification and acceptance; preserve that distinction.
- CodeGraph initialization was attempted for this checkout but failed due to missing tool-version selection. Direct source/document reads were used instead; do not install or reconfigure shared tooling without permission.
- Pre-existing untracked `.codegraph/` and `.tool-versions` are outside implementation ownership.

## Implementation Units

### U1. Supervisor policy and capability contract

**Files:** `AGENTS.md`, `HC_OCHESTRATOR.md`, `hc-ochestrator/delegation.md`, `hc-ochestrator/model-routing-and-context.md`, `hc-ochestrator/runtime-compatibility.md`.

Make orchestration-first responsibilities and explicit authorization boundaries consistent. Replace hc exclusivity with the verified Herdr workflow. Reconcile task-based effort policy without fabricating equivalent flags across runtimes.
Define the capability matrix: binary/version, Herdr kind, startup readiness, prompt submission, blocked-state behavior, output retrieval, model/effort configuration and permission behavior.
Unknown OMP support remains unknown until observed.

**Verification:** documentation consistency checks plus a manual contract review; no worker launch required.

### U2. Safe wrapper and delegation receipts

**Proposed files:** `scripts/kz-suv`, `scripts/kz_suv/` modules, `tests/` fixtures and unit tests, `.gitignore` additions for local task state only.

Implement explicit preflight, delegate, inspect/wait, result and owned-resource cleanup operations with machine-readable outcomes.
Preflight verifies HERDR_ENV, inherited caller context, CLI/server compatibility and runtime capability before creating resources.
Read layout and preserve caller cwd/focus. Obtain IDs from JSON responses rather than guessing.
Create pane before agent start; wait for actual readiness before submitting the brief.
Persist each completed operation and any uncertain outcome so restart/reconciliation does not duplicate work.
Bound subprocess waits and output; sanitize errors and keep secret values out of state/logs.
Reject arbitrary native CLI options initially; expose only verified adapter options.
Do not automatically close a partially started or blocked agent after a failed delegation.

**Tests:** fake Herdr executable/transport covers outside-Herdr rejection, malformed JSON, incompatible server, unavailable shell, split success/start failure, blocked startup, prompt stalled/timeout, duplicate task IDs, concurrent operations and restart reconciliation. Assert no mutation occurs after failed preflight and no blind replay occurs after ambiguous delivery.

### U3. Runtime adapters and operational instructions

**Files:** wrapper adapter modules; `hc-ochestrator/agent-lifecycle.md`, `failure-and-recovery.md`, `communication-and-reporting.md`, `templates.md`, `parallel-worktrees.md` and `verification-and-safety.md` as affected.

Implement only mappings established by installed CLI help and permitted live probes. Use structured agent start/prompt/read/wait surfaces where supported.
If OMP is not recognized as a supported Herdr agent kind, report it unsupported for automated lifecycle management; do not silently label a raw pane process as a fully supported agent. A raw-pane adapter requires a separately documented readiness/completion protocol before use.
Record acknowledgement or working-state evidence separately from prompt write receipts. Handle unknown/blocked states and retained background identities conservatively.
Keep main-agent versus subagent roles explicit in briefs; all workers remain under supervisor ownership and Human authority.

**Tests:** provider-specific fixtures prove argument construction, absent/unsupported options, readiness and error classification without launching paid inference.

### U4. Verification, recovery and acceptance

**Files:** wrapper result/reconciliation modules, tests and `hc-ochestrator/runtime-compatibility.md`.

Collect changed scope, worker-reported checks, independently executed checks, unresolved blockers and live jobs separately.
Associate verification with the actual candidate revision/diff; new changes invalidate stale verification.
Keep result collection bounded and prefer file-artifact fallback only when terminal history cannot recover output; treat returned paths as untrusted and enforce scope before reading.
Cleanup verifies ownership and running state immediately before any close. Never close the caller pane or unrelated resources.

**Tests:** stale verification, forged completion text, task/pane mismatch, timeout followed by late result, permission dialog, foreign-resource cleanup refusal and state-file corruption.

**Live acceptance:** after explicit authorization and inside Herdr, run one bounded task per runtime. Observe visible sibling pane, preserved focus/cwd, correct runtime, initial delivery, blocker reporting, collected artifact and independent verification. Include one ambiguous-delivery scenario using controlled fixtures where practical. Mark each runtime verified or blocked with exact version and evidence; do not claim overall support if one remains unverified.

## Verification Contract

Deterministic unit tests use fake terminal responses and incur no model charges. No existing automated suite was found; this work establishes the test home rather than claiming existing coverage.
Live model requests require separate approval and a bounded workload. A successful fake test suite proves wrapper control flow, not GUI layout, detection or provider authentication.
Review the complete instruction set for conflicting runtime, effort, fallback and authorization policies.
No commits, pushes, global config changes or shared-tool installation are implied by execution approval.

## Definition of Done

- Supervisor responsibilities and fallback boundaries are consistent across entry points and references.
- Authorized delegate operations either create/start/track one visible worker or return an actionable, recoverable blocked outcome.
- No duplicate launches/submissions on uncertain delivery; no automatic approval bypass.
- Local tests cover lifecycle, concurrency, recovery, ownership and secret-safe errors.
- OMP, Claude and Codex each have an honest capability record with live verification evidence or an explicit blocker.
- The Human receives completed, verified, pending, blocked and still-running work as distinct outcomes.
