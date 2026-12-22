# herdr-app lifecycle and capability reuse

## Boundaries, layout guidance and capability reuse

Use only `herdr-app` for orchestration under the task grant in [delegation.md](delegation.md). Do not apply the separate `herdr` CLI skill's `HERDR_ENV=1` gate to `herdr-app`: they are different interfaces. No removed integration skill or environment marker is required. Missing markers do not prove the Human is outside the application. Establish intended scope before live inspection, then resolve `$HC_TERMINAL_ID` as a terminal-address candidate against `herdr-app ls`; do not treat it as a pane ID or authority. Local discovery is permitted without a worker-launch grant; live inspection and mutation have separate scopes.

Static capability reuse: link recorded successful commands and bounded read-only forms in [runtime-compatibility.md](runtime-compatibility.md) and rerun installed help/discovery only when evidence is missing or invalidated, not on each task or read.

Layout: split a verified pane in the current Main tab; do not create a new tab or space unless the Human changes this direction. Use an explicit target, preserve Main access, and inspect the returned pane/terminal mapping. There is no mandatory full-layout barrier. Gate B permits an existing-pane two-step route or an atomic split+argv route; recorded syntax and cwd-safe argv are in [runtime-compatibility.md](runtime-compatibility.md). `pane.split` has no folder argument, so set the authorized cwd inside argv before launching OMP. A returned pane ID proves neither worker readiness nor task success.

## Live binding

Before `ls`/`status` or other live-window requests, establish the intended machine/session and authorized inspection scope from actual caller context or Human designation. Do not query an arbitrary focused window to discover whether it is yours. If the intended target cannot be established, ask only for that designation while continuing permitted local work.

Within that scope, match the caller to the actual window, space/tab and pane through supported read-only evidence. `$HC_TERMINAL_ID`, if present, is a terminal-address candidate, not a pane ID or authority. Keep addresses and pane IDs distinct. Record returned opaque IDs, ownership, occupants and cwd; never infer targets from visual order or role labels.

Keep a valid session binding across related operations rather than repeating discovery. Before mutation/delivery ensure the recorded target still resolves to the intended owned occupant; refresh changed or uncertain facts. Reconnect, session/window changes, unresolved IDs or contradictory output invalidate the affected binding. Never send to an uncertain target.

## Capability validation and reuse

Window control does not establish agent launch, read, message, wait, reporting or template support. Validate only operations needed for the assignment, including provider/model settings under [model-routing-and-context.md](model-routing-and-context.md).

A controlled bootstrap may establish missing evidence when the Human grant covers the intended live inspection and validation actions, including any worker launch and resource effects. Record target, bounded operation, expected observable result, stop condition and owned resources before the trial. Use installed documented syntax; do not invent flags or simulate an unsupported API. A mutation trial requires verified live binding. The bounded trial establishes execution evidence and does not require prior execution proof of that same operation; it never waives documented syntax, authority, target safety or approval controls. If validation authority is missing, ask for that bounded permission, not broad access. Unsupported syntax or uncertain delivery is not permission to keep experimenting.

| Evidence layer | Reuse | Invalidation / refresh |
| --- | --- | --- |
| Static capability | Installed binary/provider version/config, syntax and observed operation semantics | Relevant version/config changes, contradictory behavior or unsupported operation |
| Session binding | Intended machine/session and observed caller mapping during a continuous session | Reconnect, session/window change, unresolved or conflicting identity evidence |
| Worker binding | Identity, pane, cwd, scope and applied route | Restart, reassignment, occupant/cwd/permission change or unknown state |
| Candidate evidence | Checks/review for the pinned state and obligations | Relevant code, dirty patch, dependency or integration changes; see verification-and-safety.md |

Store observations and evidence pointers, not an unsupported `verified` boolean. Separate syntax/source evidence from observed execution. No arbitrary expiry is required, but reuse requires checking relevant invalidation events. Record gaps in [runtime-compatibility.md](runtime-compatibility.md); historical addresses are not current identity evidence.

A missing optional operation blocks only use of that feature. For example, template loading is unnecessary if a verified brief-delivery route supplies the needed instructions. Do not fall back to another interface. A required operation that remains unavailable blocks that route; Main implementation is possible only under the grant's explicit fallback and safe ownership transfer.

## Per-target preparation and launch — Gate B

There is no full-layout barrier or fixed pane arrangement. Main remains available for Human coordination. Create/reuse only panes needed by authorized assignments. A ready independent worker need not wait for other panes; dependencies between assignments still apply.

For each target:

1. Confirm the assignment/grant, owned scope, valid capability and live binding. Prepare its authorized absolute cwd and, for code changes, dedicated worktree under verification-and-safety.md. Read-only workers can inspect the same pinned candidate without separate writable worktrees.
2. If splitting, verify the explicit source target, supported arguments, intended cwd and focus effects; capture the returned pane ID and inspect the result. If only interactive focus selection is supported, the Human must deliberately select the verified source; do not guess target flags. Disclose focus effects and preserve Main access.
3. Verify target ownership, cwd and availability. For an existing-pane two-step launch, verify the target is an interactive shell without a foreground editor, command or agent. Reuse an existing agent only after verifying its identity, compatible scope and readiness; never adopt unrelated work. (For Human-authorized atomic split+argv launches, no pre-existing idle shell is required; instead verify the source pane, set authorized cwd in argv, record the returned pane/terminal, and inspect the mapping and ACK before accepting, preserving ownership and security.)
4. Launch only through the authorized route: either a two-step launch targeting a verified existing pane, or a Human-authorized atomic split+argv launch (`herdr-app do pane.split --direction right --pane <verified-current-pane-id> --argv <JSON-argv>`). Always run the worker directly in interactive mode with its terminal attached; for OMP use `exec omp` without `-p`/`--print`. Do not substitute a one-shot process, `tee`/redirected-output pipeline, or timeout wrapper that ends the session. A startup brief may be passed as a positional argument through the verified argv form; otherwise deliver once after readiness. Keep the interactive session open after handback for Human steering; a task deadline requires coordination, not automatic termination. Record unique worker identity and applied provider/model/effort reference.
5. Establish readiness from supported lifecycle evidence and terminal output. Startup approval, timeout, a quiet screen or unknown state is not ready. Before manual delivery, verify readiness. If a verified startup API delivers the brief automatically, inspect its readiness/delivery result without resending.
6. Require one acknowledgment of actual sender, task, scope and operative revision before substantive work. Record it in the execution receipt. A successful send/paste/Enter is only delivery evidence, not acknowledgment or acceptance.

For review/testing pin the actual candidate and specify authorized checks/environment. A role does not authorize edits, installs or external effects. If report messaging is unsupported, retain the full report in the worker terminal and mark the parent route undelivered; do not invent a send.

## Monitoring, recovery and cleanup

Keep the worker's live interactive output accessible to the Human, including tool progress, approvals and handback. Inspect the actual terminal surface through supported controls; do not replace it with a log follower or wait for process exit as the completion signal. An interactive worker normally remains running after completing a turn. Use supported read/wait controls rather than polling or interpreting silence/idle as completion; inspect the task acknowledgment and full handback against the assigned acceptance criteria. Report actual results, completeness warnings, disagreements and blockers separately.

Separate pane creation from worker startup and completion when reporting latency. Do not attach an unbounded log follower to the pane-creation call or match a completion marker merely quoted inside a report. Use a supported bounded wait; if none exists, mark that capability missing rather than inventing one. A handback followed by nonzero exit (including 130) requires investigation, not PASS or automatic relaunch. On slow or apparently failed creation, inspect the original target and receipt before any new launch; never multiply panes to conceal uncertainty.

For ambiguous launch/delivery, inspect the same attempt, target, occupant, output and acknowledgment before retrying. A timeout does not prove non-delivery. If uncertainty remains, stop the dependent action and seek direction; do not duplicate agents, splits or briefs. Waits do not cancel jobs or prove success.

After interruption, refresh only potentially invalidated identity, runtime/settings, permissions, cwd, revision, candidate and pending-job facts; preserve dirty work and decisions. A crash does not establish that jobs stopped or work reverted. On scope overlap quiesce writers and reconcile ownership. On Human stop, conflict, unsafe action, invalid foundations or exhausted bounds pause affected work; continue independent authorized work when safe.

Read approval UI and relay its exact question; never impersonate the Human to approve. Do not spoof identity, adopt another owner's pane, restart shared services or kill broadly. Cleanup needs applicable authority and verified ownership; completion/idle grants none. Preserve Main, unrelated resources, pane output, worktrees and evidence unless their cleanup is authorized.
