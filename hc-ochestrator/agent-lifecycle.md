# Herdr layout-first agent lifecycle

## Authority and environment

The Human selected `herdr-app` and a fixed, visible layout prepared before subagents start. Documentation does not authorize arbitrary tasks or external effects. Identify the authorized assignment, owner, resource bound and writable scope first. Read the Herdr skill before control.

Before any Herdr discovery or control command, run:

```bash
test "${HERDR_ENV:-}" = 1
```

If it fails, stop live operations. Do not inspect or control a focused Herdr session from outside Herdr, set the variable to bypass the gate, or substitute background jobs, tmux or another runtime. The documentation authoring session failed this gate; the instructions below are not a live-validation record.

Inside a managed pane, start discovery with `herdr-app --help`. Use only read-only help/schema operations documented there to discover pane inspection, explicit split targeting, cwd/focus options, agent launch, readiness, delivery, output and cleanup. The installed binary is the syntax authority. The Herdr skill describes a different `herdr` CLI; do not translate its flags into `herdr-app` by assumption or silently switch binaries. If the requested interface is missing or incompatible, report the exact limitation before proceeding. Never probe a mutating command with missing arguments.

## Prepare scopes and record identity

Record task/attempt, brief revision, authority, owner, responsibility, provider/model and supported effort, absolute cwd, repository/base/candidate, worktree, writable scope, acceptance criteria, permissions and resource bound. Apply model-routing-and-context.md.

Identify the calling Main pane and its workspace/tab from actual caller context and read-only inspection; never assume pane numbers or whichever pane is focused. Capture returned opaque IDs rather than predicting them. Verify identity and ownership again before subsequent actions.

Prepare dedicated task worktrees for code-changing assignments under parallel-worktrees.md before launch. Pane creation does not create or authorize a worktree. Reviewer/Tester may inspect the same pinned candidate read-only; any code-changing role needs its own verified task worktree. Point each pane to its authorized absolute cwd rather than silently sharing a writable checkout.

## Phase 1: create the entire layout

The requested layout is Main on the left, Reviewer upper-right, Tester lower-right. Reviewer and Tester are role examples, not a mandatory team for every task. Create only panes needed by the authorized work.

The Human supplied these layout examples:

```bash
# Pane 1: Main, in the current workspace

# Pane 2: Reviewer; split Main to the right
herdr-app do pane.split --direction right

# Pane 3: Tester; split Reviewer downward
herdr-app do pane.split --direction down
```

These exact commands have not been checked against installed help. They express layout intent, not a verified unattended script. In particular, the second split must target Reviewer, not implicitly Main or whichever pane happens to be focused. First discover the supported explicit-target mechanism; capture Reviewer's returned pane ID and use it for the downward split. If only an interactive focused-pane operation is available, the Human must deliberately select the verified Reviewer pane before splitting downward. Do not guess a target flag or JSON response path.

For each split:

1. Verify the source pane, workspace/tab, ownership and requested direction.
2. Supply the intended absolute cwd through the supported mechanism. Preserve Main's focus when the installed interface supports it; otherwise disclose the focus effect instead of claiming no focus change.
3. Capture the returned new pane ID and inspect the resulting topology and cwd.
4. Record the role-to-pane mapping. Never infer IDs from visual order or labels such as “Pane 2”.

Do not start any subagent until all planned panes exist and their identities, topology, cwd and availability have been verified. Main stays available for coordination. Reviewer/Tester target panes must be shells at interactive prompts with no foreground editor, command or agent. If reusing a pane, explicitly select and verify its owner, occupant, scope and cwd; do not adopt unrelated work. Existing agents require verified identity and readiness instead of being treated as empty shells.

## Phase 2: start agents in existing panes

Use only the installed `herdr-app` launch operation confirmed by help, targeting each recorded pane explicitly. Do not invent `herdr-app` agent commands from examples for `herdr`. Launch must not allocate another pane; if the interface cannot start in an existing pane, block rather than changing the layout or launching in the background.

Select each provider, model/profile and supported reasoning effort under model-routing-and-context.md, verifying native options separately. Do not assume `hc run` or `terminal.keep` performs this sequence. That dynamic-agent route is outside this fixed-layout procedure and requires a separate Human decision.

For each worker:

1. Launch the verified provider in its assigned existing pane at its authorized cwd, with a unique identity.
2. Establish readiness from supported lifecycle evidence and terminal output. A startup approval, timeout or unknown state is not ready.
3. Deliver the bounded brief through the verified interface. Include role, task/attempt, brief revision, pane/worktree/candidate, write scope, acceptance criteria, reporting route and stop conditions.
4. Require acknowledgment of identity, scope and brief revision. A successful send, pasted text or Enter is delivery evidence, not acceptance.

For review and testing, pin the candidate first and give both workers its exact identity. Tests use only the authorized checks and environment; neither a Tester nor Reviewer role authorizes edits, installs or external effects by itself. Independent review remains independent; Main does not replace required reviewer acceptance.

## Monitor, reconcile and clean up

Keep output accessible in each pane so the Human can inspect and steer workers. Use verified read/wait operations rather than polling or treating silence as completion. Idle/done badges do not prove acceptance, background-job completion or successful tests. Report source/candidate evidence, actual execution results and unresolved blockers separately.

An ambiguous launch or delivery timeout is not proof of failure. Inspect the same recorded pane, occupant, output and task acknowledgment before retrying. If uncertainty remains, stop and report it; do not duplicate workers, prompts or splits. If a pane moves or identity changes, reconcile the mapping from returned identity evidence before sending more work.

Review the actual candidate and independently verify acceptance. Preserve pane output, worktrees and task evidence. Do not close Main, unrelated panes, the Herdr application/server or task resources without applicable cleanup authority. Completion or idle does not authorize cleanup.
