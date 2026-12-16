# Herdr-first agent lifecycle

## Discovery and identity
Delegation requires explicit Human authorization. Before terminal control, discover the installed Herdr CLI and relevant command help, verify the caller identity and current tab, and record the evidence. Missing Herdr context, unresolved identity, incompatible CLI behavior or an unsupported runtime blocks delegation; never spoof identity or adopt another owner’s pane. Static research and permitted documentation can continue. The concrete Herdr adapter is not yet validated: this document specifies a target workflow, not working commands or automatic pane creation.

Record task/attempt and brief revision, authority, owner, runtime/model and supported effort, coordinator and worker identity, repository/base/candidate, absolute cwd and worktree, writable scope, acceptance criteria, permissions and resource bound. Capture returned identities rather than guessing. Apply model-routing-and-context.md and prepare worktrees separately under parallel-worktrees.md.

## Intended launch and delivery
For an authorized new worker, create a visible sibling pane in the current tab at the intended cwd without stealing focus, start the selected runtime and submit a bounded brief only after readiness is verified. Alternatively reuse an explicitly selected worker only after verifying identity, availability, scope and cwd. Neither path is currently established as operational; do not substitute historical `hc` commands for verified Herdr operations. Native in-process subagents are separately identified and are not visible pane delegation.

Record pane and agent identity and delivery evidence. Distinguish submitted, acknowledged, working, blocked, settled and verified; idle or done is not acceptance. Require acknowledgment of task, revision, scope and reporting route before substantive work. Inspect actual output and preserve completeness warnings. Approval dialogs are Human decisions; never bypass them with prompts or keystrokes.

## Reconciliation and cleanup
An ambiguous start or prompt timeout is not proof of non-delivery. Inspect identity, state and evidence before any retry; if uncertainty remains, block and request direction, without duplicate launch or prompt. Waits do not imply cancellation. Review the actual candidate and independently verify acceptance. Preserve work and evidence; clean up only task-owned resources when ownership and completion are established and cleanup is authorized. Live launch, delivery and recovery validation require separate Human authorization.
