# tmux-first agent lifecycle

## Discovery and identity
Delegation requires explicit Human authorization. The future adapter must verify installed tmux capabilities and an explicit caller pane ID and its window/session context before control. Missing or ambiguous context, ownership, capability or provider identity blocks delegation; never infer the target from the active pane, spoof identity or adopt another owner’s pane. Static research and permitted documentation may continue. The current CLI does not provide a validated tmux adapter.

Record task/attempt and brief revision, authority, owner, runtime/model and supported effort, caller pane/window/session and worker pane identity, repository/base/candidate, absolute cwd and worktree, writable scope, acceptance criteria, permissions and resource bound. Capture returned identities, rather than guessing. Apply model-routing-and-context.md and prepare worktrees separately under parallel-worktrees.md.

## Intended launch and delivery
For an authorized new worker, the future adapter uses `split-window` against the verified caller window, with explicit target and cwd, captures the returned pane ID, and preserves focus. Start the selected provider through its own verified adapter; verify readiness before submitting a bounded brief. Alternatively reuse an explicitly selected worker only after verifying identity, availability, scope and cwd. Neither path is currently established as operational. Native in-process subagents are separately identified and are not visible pane delegation.

Record pane and agent identity and delivery evidence. Sending text, paste or Enter does not prove delivery, receipt or acceptance. Capture-pane output is observational evidence, potentially incomplete, not lifecycle truth. Distinguish submitted, acknowledged, working, blocked, settled and verified; idle or done is not acceptance. Require acknowledgment of task, revision, scope and reporting route before substantive work. Approval dialogs are Human decisions; never handle them automatically or bypass them with prompts or keystrokes.

## Reconciliation and cleanup
An ambiguous start or prompt timeout is not proof of non-delivery. Inspect identity, state and evidence before any retry; if uncertainty remains, block and request direction, without duplicate launch or prompt. Waits do not imply cancellation. Review the actual candidate and independently verify acceptance. Preserve work and evidence; clean up only task-owned resources when ownership and completion are established and cleanup is authorized. Live launch, delivery and recovery acceptance require separate Human authorization.
