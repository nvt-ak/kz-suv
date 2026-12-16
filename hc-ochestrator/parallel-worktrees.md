# Parallel worktrees and ownership

## Isolation
Before code edits, inspect repository root, branch, base, HEAD, status, existing worktrees and ownership. Every code-changing task needs its dedicated task worktree; reuse only for the same verified continuation. Documentation-only changes need no worktree.

Do not edit code in the original checkout, stash/reset someone else’s work, switch an occupied branch or use shared dependency caches as an unexamined shortcut.

Create/verify the dedicated worktree with the authorized Git workflow before launch; the terminal mechanism does not establish worktree ownership. Never let cwd defaults establish ownership or justify shared-checkout edits.

Prepare the worktree before launching a Worker or running project commands:
1. Inspect the applicable instructions in the new path.
2. Apply inherited repository-family setup rules first. In particular, a source repository directory matching `jwcsr-*` requires the complete environment-file copy and verification defined in `/Users/nvt/CLAUDE.md`; do not print or commit secret contents.
3. Before the first CodeGraph call, verify that `codegraph` is executable and initialized for the exact worktree path. Run `codegraph init -i <actual-worktree-path>` only when available and initialization is required. Keep `.codegraph` untracked. If CodeGraph is unavailable or initialization fails, record the limitation and use file search and direct source reads; do not reconfigure shared tooling without authorization.
4. Verify actual Git state and the prepared environment without exposing secret values.

When a verified adapter is available, pass the absolute worktree path as the worker cwd and capture its returned pane and agent identities. Until then, block the launch.

## Partition more than files
Assign one writer for each moving scope. Include generated files, lockfiles, migrations, shared schemas, ports, databases, fixtures, build directories and services. Different worktrees isolate files but not machine resources or external state.

Parallelize independent modules with stable contracts. Sequence changes when one slice changes the design or contract another depends on. Cross-cutting changes need one named integration owner and an ordered contract revision.

## Candidate handoff
Worker reports base and candidate SHA plus dirty diff/artifact if uncommitted. Do not require commits without authorization. Capture the exact dirty patch identity when SHA alone is insufficient.

Before integration inspect the complete diff, ownership, dependencies, generated outputs and tests. Use the repository’s authorized integration mechanism. No blind cherry-pick or overwrite of uncommitted changes.

## Reverification
Record the integrated candidate separately from each worker candidate. Rebase, conflict resolution or combining slices can invalidate prior checks and review. Recheck affected behavior on the actual integrated state.

Keep worktrees and artifacts recoverable. Removal is a separate owned cleanup action, never inferred from done/idle.
