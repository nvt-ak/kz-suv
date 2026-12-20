# Global resources and verified execution workspaces

KZ-14 provides trusted in-process APIs on `Journal.resources`. It does not expose resource control to local IPC clients, launch workers, stop OS processes, change the Human's cwd, or grant cleanup/publication authority. Main owns independent Peer review and integration; these APIs do not claim runtime acceptance of provider control.

## Ownership

`acquire(fence, resource, mode, worker)` serializes global ownership with command writes in SQLite. Worktree/database/cache identities use absolute canonical paths, including existing symlink ancestors. Parent/child paths conflict across path-resource kinds. Service/external scopes use an explicit authority and normalized absolute subtree; callers must use the authoritative identity, not aliases. Ports reserve the machine-wide protocol/port regardless of hostname to avoid loopback/DNS alias collisions. This conservatively prevents using the same port on separate interfaces. Isolated worktrees/resources within one repository are not repository-wide locked.

A worker binding names the accountable writer, canonical terminal incarnation and run evidence, independently of the dispatch coordinator. Conflicting readers/writers and multiple writers are rejected even in one room. Shared reads are permitted. Lease time is informational: disconnect, expiry, unknown and quarantine retain reservations.

`markUnknown` records disconnect/quarantine without releasing ownership. `handover` requires the exact prior generation and worker run, a trusted verified stopped/released disposition, verifier/evidence and the next writer's acknowledgment. It atomically releases the old lease and issues a new generation under the destination coordinator fence. `releaseVerified` releases only the reservation. Neither operation deletes a file, worktree, branch, database, service or external resource. Cleanup still needs a separate action-scoped grant.

Policy stop-worker confirmations and unresolved/uncertain attempts prevent release/handover. A same-user caller submitting evidence is trusted, as in KZ-13: these records do not prove an OS process stopped on their own and are not an OS sandbox. The old `Ownership.reassignResource` cannot reassign registered resources; it remains for legacy untyped ownership records.

## Preparation and continuation

`prepare(fence, request)` registers a task/revision-bound execution workspace. Code/read assignments require a private artifact directory and at least one repository. Documentation/conversation workspaces need no repository or new worktree. Multiple repository entries group several dedicated worktrees under one assignment.

Repository entries specify an existing repository, absolute target cwd, explicit base, optional expected branch and whether to create a new linked worktree. Creation requires a dedicated branch and uses Git worktree allocation, never stash/reset/switch, hooks or network access. All resources are reserved before allocation; failure leaves a blocked record and retained reservations/worktrees for explicit reconciliation. There is no automatic cleanup. Callers provide applicable instruction paths, completed project setup evidence and worker acknowledgment. The API hashes those instruction files; it does not execute arbitrary setup commands or invent project requirements.

Verification inspects canonical repository/common-dir identity, checkout root, linked-worktree status for code writers, Git inventory, branch/base/HEAD, dirty status and the exact tracked/nonignored-untracked contents and index. Dirty continuation inputs are pinned, not overwritten. Submodules need separate repository preparation; unsupported file types fail closed. Read-only candidates may be detached or dirty and are content-pinned; they never allocate a worktree. Ignored dependency caches/build outputs are not part of the Git candidate: callers must reserve shared mutable resources separately and provide setup evidence. Candidate pinning is bounded to 64 MiB per Git output and 10 seconds per Git invocation.

Sequential continuation can release prior receipts with verified disposition and prepare the existing checkout with `create: false`. Atomic handover receipts can instead be passed explicitly in `reuse` to a new preparation, with the new worker binding, same scope and expected candidate/base/branch. A receipt already bound to a preparing/ready workspace is not reusable; handover retires the old workspace. Private artifact directories remain owned until explicitly handed over or released.

## Dispatch gate

Both durable attempt admission and the final synchronous write verify the action on the persisted policy grant. `task.dispatch` requires a verified code workspace and a write lease, including the first dispatch in a room. `task.dispatch.read` requires a prepared read workspace and read lease. `task.dispatch.docs` requires a prepared docs workspace and a write lease on the documentation scope, not a dedicated code worktree. Authority issuers must use read grants only for read-only assignments; a read grant does not sandbox the worker process.

Registered resources require a current worker binding, coordinator generation, ready workspace, task revision, matching policy candidate and unchanged repository/instruction pins. Every resource receipt in the workspace must still be held. Non-workspace KZ-13 policy actions retain their existing admission contract for unregistered resources in rooms that have not entered workspace preparation.

A worker must return a new candidate and obtain refreshed preparation/review/grant before another dispatch after code changes. An admitted attempt rejected at final write is never resent automatically; unresolved marker reconciliation remains the KZ-12/13 contract.

This gate fences kz-suv-mediated operations only. Git inspection and external filesystem changes are not atomic with arbitrary same-user processes; an out-of-gateway writer can invalidate facts after inspection. Ownership, verified cessation and separate resource scopes remain required.

## Evidence

`test/resources.test.ts` names T12 and T19, uses only owned temporary repositories/resources, and covers shared-checkout rejection, aliases/subtrees, isolated worktrees, global ports/database/services/cache/external scopes, expiry/quarantine/reopen, exact handover receipts, dirty continuation, read pins, multi-repository workspaces, failure retention and both dispatch boundaries. No live provider, external service or target action is exercised.
