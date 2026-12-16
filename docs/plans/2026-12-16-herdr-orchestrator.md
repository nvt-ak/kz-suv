---
title: tmux-first supervisor and provider-neutral orchestration plan
date: 2026-12-16
status: design
---

# tmux-first Supervisor Orchestration

The filename is historical and retained for existing links. The chosen target is tmux, not Herdr. This document specifies future work; it does not assert that the current CLI supports tmux or that automatic splitting works. `scripts/herdr_orchestrator.py` is a partial legacy core, not a tmux adapter, and requires migration. No implementation or live acceptance is authorized by this plan.

## Objective and boundaries

The orchestrator is the Human's supervisor, not an implementation worker: it frames and delegates bounded assignments, coordinates, challenges and independently verifies outcomes. It must not treat blocked delegation as permission to do the worker's implementation itself. The Human retains authority over product decisions, permissions, approvals and external effects. Workers receive explicit scope, acceptance criteria, reporting route and resource limits; they may challenge instructions but cannot expand their authority.

The target backend automatically creates visible sibling tmux panes while preserving the caller's focus, with an explicit route for reusing an identified available worker. tmux is transport, not an authority source, permission sandbox, worktree manager or acceptance judge. No Herdr environment or service is a prerequisite. Do not silently substitute a different backend or provider when a capability is unavailable.

## Target architecture

- A supervisor owns durable task and attempt records, assignment revisions, authority, resource ownership, evidence, reconciliation and independent verification. Separate provider-neutral interfaces cover transport, provider launch/readiness/delivery, lifecycle evidence and storage. Provider-specific OMP, Claude Code and Codex adapters discover and record their own supported versions, command-line options, identity and permission behavior; unsupported options block rather than being borrowed from another provider.
- A future tmux adapter verifies the caller's explicit pane ID and corresponding window/session on the intended server. It targets that verified window explicitly with `split-window`, specifies the intended absolute cwd, captures the returned pane ID and avoids selecting the new pane. Never infer identity from whichever pane happens to be active. Verify ownership and context before subsequent actions; missing or ambiguous caller context blocks launch. Existing worker reuse requires explicit selection and identity, availability, scope and cwd checks.
- Provider adapters start the selected runtime and establish readiness using verified provider-specific behavior. Submission records evidence separately from acknowledgement. A paste, keystroke or Enter is not proof the task was received or accepted; require an acknowledgment of task, revision, scope and reporting route. Screen or `capture-pane` output is potentially incomplete observational evidence, not lifecycle truth. Preserve completeness warnings and reconcile against identity and other available evidence.
- States distinguish prepared, submitted, acknowledged, working, blocked, settled and independently verified. Idle, pane existence, process exit or a worker's success claim alone is not task acceptance. Protect secrets and preserve evidence, candidate revisions, existing work and ownership boundaries.
- Approval prompts are always Human decisions. Never automatically answer, bypass or infer approval from an instruction. Separate worktree authorization from delegation and follow repository worktree rules; cleanup requires explicit authority and confirmed ownership.

## Delivery uncertainty and recovery

Persist attempt identity and intent before side effects; serialize competing operations on a task and record returned identities. A timeout or interruption during launch or prompt submission may mean the action occurred. Do not automatically replay a launch, paste or submission. Reconcile with recorded identities, provider evidence and bounded terminal observation. If delivery remains uncertain, mark blocked and obtain Human direction rather than guessing. Waiting does not cancel work. Recovery must survive process restart without duplicate side effects or loss of evidence.

## Migration and implementation sequence

1. Inventory the partial legacy core, existing contracts and deterministic tests; identify reusable orchestration logic and Herdr-specific coupling. Preserve existing behavior until migration is deliberately implemented and tested. Do not describe the legacy script as a tmux adapter.
2. Define transport and provider interfaces, task/attempt persistence, ownership and explicit state transitions; isolate legacy backend assumptions. Specify capability failures and secret-safe diagnostics.
3. Implement the tmux adapter with explicit caller context, target and returned pane IDs, cwd and focus preservation; fail closed on missing identity or capability. Implement independently selectable OMP, Claude Code and Codex adapters against observed provider capabilities, not shared assumed flags.
4. Implement delivery acknowledgement, bounded observation, durable uncertainty and restart reconciliation. Keep approvals manual and make cleanup ownership-aware.
5. Add deterministic tests with fakes for targeting, cwd, focus, provider compatibility, state transitions, concurrency, output truncation, approvals, timeout/no-replay, restart and ownership. Verify that existing tests and contracts are intentionally migrated rather than implying live support.
6. Update capability records and operational documentation only when supported by evidence. Roll out incrementally; report blocked providers individually and retain an explicit recovery path.

## Acceptance and authority

Local deterministic checks establish implementation properties, not live provider support. Separately authorized live acceptance must use a bounded task for each provider, record versions and evidence, and verify the intended caller context, visible sibling split, preserved focus and cwd, provider readiness, acknowledgement, output limitations, blocker handling and independently checked artifact. Exercise ambiguous delivery with controlled fixtures where practical; never auto-handle approvals. A provider remains unverified or blocked until its own evidence is recorded. Permission to edit this plan or implement it does not authorize launching, controlling or testing live agents.

## Open decisions

Confirm the exact supported tmux versions and portable command options, provider readiness and acknowledgment mechanisms, persistence and concurrency strategy, and safe recovery when the server or caller pane disappears. Resolve these from implementation and tests; do not assert unverified runtime capabilities.
