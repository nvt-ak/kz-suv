# herdr-app layout-first agent lifecycle

## Authority and discovery boundaries

The Human selected `herdr-app` as the only orchestration interface and a fixed, visible layout prepared before subagents start. Documentation does not authorize arbitrary tasks or external effects. Identify the authorized assignment, owner, resource bound and writable scope first. No removed integration skill or environment-marker gate is a prerequisite.

### Local discovery: no session access

Read `herdr-app --help` and the built-in `herdr-app commands` catalog to discover installed syntax. Upstream `src/control.rs` handles the catalog locally before connecting to a window socket; `src/SKILL.md` documents that it works without an open window. This does not grant live inspection authority. Use only additional help/schema operations established to be local; a read-only operation may still contact a live session. Never invoke the bare application to discover syntax: it can open or raise a window. Never probe a mutating command with missing arguments.

### Live inspection: intended session and inspection scope required

`herdr-app ls` and `herdr-app status` contact a running window. Before using them, establish the intended machine, application instance/session and authorized read-only inspection scope from actual caller context or explicit Human designation. Do not query whichever window happens to be focused to discover whether it belongs to this task. If the target is ambiguous, continue local discovery but request the missing session designation before live inspection; do not invent a selector or rewrite the environment.

Within that scope, use supported read-only output to match the caller terminal to the correct window, space/tab and pane. An optional `$HC_TERMINAL_ID` is a terminal-address candidate, not a pane ID, permission or proof of machine/session ownership. Match its machine/session and terminal-to-pane mapping against observed evidence; missing, stale or unresolved addresses must not be substituted for pane IDs. The historical unresolved terminal address in runtime-compatibility.md remains unresolved. Absence of a marker does not prove the Human is outside the application.

### Mutation and delivery: verified caller and capability required

Before splitting, launching, sending, focusing or cleanup, record the verified caller mapping, target IDs, ownership, current occupants and allowed action. The installed binary is the syntax authority. Upstream describes `herdr-app` as window control, not a complete agent lifecycle API. Discover each needed operation independently; do not infer launch, messaging, status reporting or template support from a pane command. If an operation is missing or incompatible, block that operation, report the exact limitation and obtain Human direction. Do not switch to another runtime or CLI, or implement the blocked worker's task locally.

## Prepare scopes and record identity

Record task/attempt, brief revision, authority, owner, responsibility, provider/model and supported effort, absolute cwd, repository/base/candidate, worktree, writable scope, acceptance criteria, permissions and resource bound. Apply model-routing-and-context.md.

Identify the calling Main pane and its space/tab using the staged inspection procedure above; never assume pane numbers or whichever pane is focused. Keep terminal addresses and pane IDs in separate fields. Capture returned opaque IDs rather than predicting them. Verify identity and ownership again before subsequent actions.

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

1. Verify the source pane, space/tab, ownership and requested direction.
2. Supply the intended absolute cwd through the supported mechanism. Preserve Main's focus when the installed interface supports it; otherwise disclose the focus effect instead of claiming no focus change.
3. Capture the returned new pane ID and inspect the resulting topology and cwd.
4. Record the role-to-pane mapping. Never infer IDs from visual order or labels such as “Pane 2”.

Do not start any subagent until all planned panes exist and their identities, topology, cwd and availability have been verified. Main stays available for coordination. Reviewer/Tester target panes must be shells at interactive prompts with no foreground editor, command or agent. If reusing a pane, explicitly select and verify its owner, occupant, scope and cwd; do not adopt unrelated work. Existing agents require verified identity and readiness instead of being treated as empty shells.

## Phase 2: start agents in existing panes

Use only an installed `herdr-app` launch operation whose semantics are verified, targeting each recorded pane explicitly. Window-control support does not imply such an operation exists. Launch must not allocate another pane; if the interface cannot start in an existing pane, block that route rather than changing the layout or launching through another interface.

Select each provider, model/profile and supported reasoning effort under model-routing-and-context.md, verifying native options separately. A provider command in a reviewer startup file is not a verified application launch API or routing record.

For each worker:

1. Launch the verified provider in its assigned existing pane at its authorized cwd, with a unique identity.
2. Establish readiness from supported lifecycle evidence and terminal output. A startup approval, timeout or unknown state is not ready.
3. Deliver the bounded brief through the verified interface only after readiness. Include role, task/attempt, brief revision, pane/worktree/candidate, write scope, acceptance criteria, reporting route and stop conditions. If a verified startup API automatically delivers it, inspect that call's readiness and delivery result rather than sending the brief again.
4. In either delivery path, require acknowledgment of identity, scope and brief revision. A successful send, pasted text or Enter is delivery evidence, not acceptance.

For review and testing, pin the candidate first and give both workers its exact identity. Tests use only the authorized checks and environment; neither a Tester nor Reviewer role authorizes edits, installs or external effects by itself. Independent review remains independent; Main does not replace required reviewer acceptance.

## Monitor, reconcile and clean up

Keep output accessible in each pane so the Human can inspect and steer workers. Use verified read/wait operations rather than polling or treating silence as completion. Idle/done badges do not prove acceptance, background-job completion or successful tests. Report source/candidate evidence, actual execution results and unresolved blockers separately.

An ambiguous launch or delivery timeout is not proof of failure. Inspect the same recorded pane, occupant, output and task acknowledgment before retrying. If uncertainty remains, stop and report it; do not duplicate workers, prompts or splits. If a pane moves or identity changes, reconcile the mapping from returned identity evidence before sending more work.

Review the actual candidate and independently verify acceptance. Preserve pane output, worktrees and task evidence. Do not close Main, unrelated panes, the application or task resources without applicable cleanup authority. Completion or idle does not authorize cleanup.
