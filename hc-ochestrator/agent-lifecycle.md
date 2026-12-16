# herdr-app lifecycle and capability reuse

## Boundaries and local discovery

Use only `herdr-app` for orchestration under the task grant in [delegation.md](delegation.md). No removed integration skill or environment marker is required. Missing markers do not prove the Human is outside the application. Local discovery is permitted without a worker-launch grant; live inspection and mutation have separate scopes.

Read installed `herdr-app --help` and `herdr-app commands` when capability evidence is absent or invalidated. The upstream catalog is handled locally before socket connection; use only additional discovery operations established to be local. Never invoke the bare application to discover syntax or probe mutations with missing arguments. Installed syntax is authoritative; upstream examples do not prove installed behavior.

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
3. Verify target ownership, cwd and availability. A fresh launch target must be an interactive shell without a foreground editor, command or agent. Reuse an existing agent only after verifying its identity, compatible scope and readiness; never adopt unrelated work.
4. Launch only through a verified operation targeting that assigned existing pane. A launch that necessarily creates another pane does not meet this route; do not silently change semantics. Record unique worker identity and applied provider/model/effort reference.
5. Establish readiness from supported lifecycle evidence and terminal output. Startup approval, timeout, a quiet screen or unknown state is not ready. Before manual delivery, verify readiness. If a verified startup API delivers the brief automatically, inspect its readiness/delivery result without resending.
6. Require one acknowledgment of actual sender, task, scope and operative revision before substantive work. Record it in the execution receipt. A successful send/paste/Enter is only delivery evidence, not acknowledgment or acceptance.

For review/testing pin the actual candidate and specify authorized checks/environment. A role does not authorize edits, installs or external effects. If report messaging is unsupported, retain the full report in the worker terminal and mark the parent route undelivered; do not invent a send.

## Monitoring, recovery and cleanup

Keep worker output accessible to the Human. Use supported read/wait controls rather than polling or interpreting silence/idle as completion. Report actual results, completeness warnings, disagreements and blockers separately.

For ambiguous launch/delivery, inspect the same attempt, target, occupant, output and acknowledgment before retrying. A timeout does not prove non-delivery. If uncertainty remains, stop the dependent action and seek direction; do not duplicate agents, splits or briefs. Waits do not cancel jobs or prove success.

After interruption, refresh only potentially invalidated identity, runtime/settings, permissions, cwd, revision, candidate and pending-job facts; preserve dirty work and decisions. A crash does not establish that jobs stopped or work reverted. On scope overlap quiesce writers and reconcile ownership. On Human stop, conflict, unsafe action, invalid foundations or exhausted bounds pause affected work; continue independent authorized work when safe.

Read approval UI and relay its exact question; never impersonate the Human to approve. Do not spoof identity, adopt another owner's pane, restart shared services or kill broadly. Cleanup needs applicable authority and verified ownership; completion/idle grants none. Preserve Main, unrelated resources, pane output, worktrees and evidence unless their cleanup is authorized.
