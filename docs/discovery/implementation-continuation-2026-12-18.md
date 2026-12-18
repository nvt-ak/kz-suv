# Implementation continuation — 2026-12-18

## Human grant and boundaries

Human requested continuation of tasks/, evaluation of TypeScript versus Rust, clean code/best practices, no hardcoded deployment values, strict TDD. Clarification explicitly grants: “Cho sub-agents implement/integrate và dùng herdr-app mở independent Peer review theo từng task; không recursive delegation”. Main coordinates and accepts technically; Main does not take implementation ownership. No merge/push/publication, global configuration, service installation/loading or crash/power fault injection authorized. No cleanup of existing owned resources implied.

Main session terminal t1t4 resolved through herdr-app to space spbef83ee5a7a509bc6e75f9f6d76cdbd8, tab tbd80d5471cc8bcde5dc6451f245c27619, pane p69de03893ec3bd94b8f852297334fdce. No control over historical workers or unrelated panes.

## Decision

Retain TypeScript / Node 24.15.0 for current implementation. Evidence: runtime/package.json, architecture plan §3 runtime, integration-decisions D-S1. Existing daemon lifecycle and Vitest coverage already use this stack. No measured native-performance requirement has been supplied. Rust migration is not justified solely by daemon lifetime or SQLite durability: transaction boundaries, ownership fencing and fs/storage semantics must be correct in either language. Revisit only for a measured bottleneck or explicit native requirement, preserving process/IPC contracts. No claim of comparative benchmark.

## Assignment revision c1

One implementation owner: new worker, continuation KZ-05 first. Dedicated continuation worktree /private/tmp/kz-suv-kz05-runtime, task/kz-05-runtime, observed clean HEAD 4c89322c4e20d269ceb2edcc4955e3f2445f3148. Original checkout master HEAD 6d4a3922adaa71ca6a06a021f7f3bf3ac03a8dc6; existing user changes tasks/05-m1-runtime-bootstrap.md and tasks/README.md must be preserved. Historical receipt state is not assumed current ownership or acceptance.

Worker must reconcile actual candidate, remaining acceptance and prerequisites before edits. No bypass of blocked authority or prerequisites. New/changed behavior follows executable RED, minimal GREEN, refactor and final scoped checks. Test-only changes may run RED before production edits: this is the Human-required TDD cycle, not an intermediate acceptance claim. Record exact command, expected failure and final result. Never claim retroactive TDD for existing implementation.

Independent reviewer: separate new interactive Peer, read-only source; report output only. Review existing candidate and TypeScript/Rust recommendation independently, then review actual frozen final candidate if changed. No author self-review or Supervisor substitution. Maximum two concurrent workers; no recursive delegation. Single KZ-05 continuation assignment first, bounded to its acceptance without activating supervision; unresolved required service proof stays blocked. Do not begin KZ-06 until prerequisite evidence/decisions are accepted.

Selected routes: author kz/room-lead high (implementation), reviewer kz/room-peer high (independent review). herdr-app only, interactive OMP. Installed omp 19.8.1 help confirms --model, --thinking, --tools and positional startup messages. Selected routing is not independent backend attestation. Workers ACK actual sender Main t1t4, c1 scope, cwd, ownership before substantive work. Reports append below or separate scoped report paths, never overwrite each other's files.

## Execution receipts

Author t1t5 (pane p085272ae77c4caed10674a0e43ce5b43) ACKed c1 and delivered frozen handback in kz05-continuation-author.md: no code changes or tests, source manifest matches historical candidate. Reviewer t1t6 (pane p8c4eee0d1d396a8aaec7a901461a8a61) visibly reviewing source; report pending. Initial JSON-form split was rejected; documented named-command flags succeeded. No duplicate launch occurred.

### Remediation revision c3

Independent Peer report kz05-continuation-peer.md identifies five actionable source-level findings. Assign a replacement implementation worker (c1 author remains frozen) sole ownership of runtime/ in the same dedicated worktree and docs/discovery/kz05-continuation-fix.md. Fix all confirmed findings through actual RED→GREEN→refactor, preserving frozen baseline; reject any false positive with source evidence. Named regression edges: heartbeat internal shutdown completes daemon CLI and exits nonzero without orphan; log snapshot/follow handoff and split UTF-8; fresh-directory creation race while preserving symlink/permission gates; direct-child exit-code contract consistent with ADR without service activation; already-running result withholds foreign state. Mocked deterministic temporary-storage failures for these unit tests are authorized implementation tests, not OS/process crash injection. No service activation, recursive delegation, integration, global changes or KZ-06. Author must run affected tests and caller tests/typecheck after final edit, then freeze exact manifest. Main remains accepting Lead; independent frozen-candidate Peer review required. Active c1 reviewer and c2 diagnostician have now handed back and are idle; c3 is the only active implementation writer.

### Remediation revision c5 — ownership during sink cleanup

Human advisory identifies a concrete untested gap: runDaemonChild injects logger, daemon shutdown releases ownership before CLI finally closes the sink. Main read confirms releaseLock follows logger.close only when ownsLogger is true. c4 reviewer has been steered through targeted herdr-app paste to assess it; its c3 review cannot accept a subsequent candidate. Reassign c3 author t1t9 as sole c5 runtime writer in the same dedicated worktree. Add deterministic gated sink-close regression: trigger heartbeat failure, hold asynchronous logger.close pending, attempt successor and assert ownership refusal until cleanup completes. Existing before-failure/after-exit assertions do not prove this interval. Fix root lifecycle ownership of cleanup without double close, lock leaks, circular waits or false process-exit claims. Run actual RED before production edit and all affected/caller checks after final edit. Record c5 evidence and new frozen manifest in author report. Existing no-service/no-fault-process/no-integration/no-recursion boundaries remain. c4 source review is invalidated by c5 edits and must review exact new frozen candidate before acceptance.

### Human extension c2 — read-only supervision diagnosis

Human selected `diagnose`: delegate read-only diagnosis of retained launchctl bootstrap failure using artifacts/help and launchd information only within current user scope; no service load or fault injection. Keep full KZ-05 acceptance; no scope split and no KZ-06 start. Author c1 is idle/frozen; at most two active workers (Peer review and diagnostic worker). Diagnostic owns only docs/discovery/kz05-supervision-diagnosis.md, no code/integration or global changes. Select kz/room-lead high, interactive herdr-app pane in Main tab. ACK Main t1t4/c2 before substantive work; preserve unknown root cause unless direct evidence establishes it. Never rerun bootstrap, kickstart, bootout, launch/stop daemon, alter permissions or read secrets. Bounded user-domain read-only print/help/man/environment identity checks permitted; no broad logs containing other projects' data.
