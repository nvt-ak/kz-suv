# KZ-05 continuation fixes — c3

## ACK / ownership / baseline

ACK Main `t1t4` / implementation writer `c3`. Accepting Lead: Main `t1t4`; independent frozen-candidate Peer review remains required. Replaces frozen c1 author; all other workers are idle/frozen per assignment. Sole changing scope: `runtime/` in `/private/tmp/kz-suv-kz05-runtime`, plus this report in the original checkout. Assigned baseline: clean HEAD `4c89322`; actual identity/cleanliness verification follows this ACK, before changes.

Read continuation grant and independent `kz05-continuation-peer.md`. Own all five confirmed findings, subject to actual contract inspection. Strict deterministic behavior-test RED → minimal implementation → refactor → final affected/caller tests, typecheck and build. Finding 1 proof must establish daemon CLI completion and nonzero return/exit, not merely shutdown invocation. Temporary-storage mocks authorized; no service controls, crash/fault process experiments, subagents, global config, integration into root, commits/push, or KZ-06.

## Baseline verification and contract inspection

- Verified actual repository `/private/tmp/kz-suv-kz05-runtime`, branch `task/kz-05-runtime`, HEAD `4c89322c4e20d269ceb2edcc4955e3f2445f3148`. Initial `git status --short` produced no entries. Dedicated continuation worktree confirmed alongside the original checkout; no changes made in original-checkout runtime.
- Read `HC_OCHESTRATOR.md`, `hc-ochestrator/verification-and-safety.md`, all five independent findings, runtime source/caller tests, `runtime/package.json`, TypeScript/Vitest configuration, state/lock/identity/config/logger contracts, runtime CLI documentation and ADR-013.
- `lsp --help` then `lsp status`: **No language servers configured for this project**. Used direct source/import/caller search instead; did not change global tooling.
- Node reports `v24.15.0`. `npm --version` failed because `npm` is not on PATH. No install or global changes. Ran the manifest scripts' exact underlying local TypeScript/Vitest entrypoints with Node instead: build = `tsc -p tsconfig.json`, typecheck = `tsc -p tsconfig.json --noEmit`, test = `vitest run` scoped to affected files and callers.

## Findings and implemented behavior

1. **Heartbeat completion / nonzero exit: confirmed defect; orphan claim qualified by execution.** Baseline real direct-daemon child with deterministic temporary-storage preload exited **0**, not 1, after its heartbeat state write failed. This refutes “forever-running orphan” for this execution: an unresolved Promise alone does not keep Node alive once its timer/log resources close. It does confirm the missing CLI completion/nonzero-exit contract. `DaemonHandle.stopped` now settles after every internal/external shutdown path with a named `DaemonStopResult`; the CLI awaits it, returns 1 for internal failure and removes its signal/exception listeners. Internally owned loggers close before the lock is released. Regression awaits actual child exit `{code: 1, signal: null}` without sending a stop signal on GREEN, asserts absent state/lock, and starts a successor only after observing exit. A contender before triggering failure is classified `already_running`. No claim of an OS-atomic process-exit/file-unlink boundary: normal cleanup necessarily precedes process exit.
2. **Log handoff and UTF-8: confirmed.** Initial snapshot carries its own end-byte offset, eliminating the later size resample. Follow shares a `StringDecoder` and unfinished line with that snapshot; incomplete bytes/lines are not emitted prematurely. Truncation resets both decoder and pending text. Follow advances by actual bytes read. Tests append synchronously while the initial snapshot is delivered and split Japanese UTF-8 bytes across the snapshot plus two deterministic polls; output is exact, ordered and unduplicated.
3. **Directory creation race: confirmed.** Only `EEXIST` is tolerated after a missing-component scan, followed by reinspection. Raced symlink/non-directory components are rejected before traversal; the final managed directory still passes the existing uid and permission gates. Tests interleave a competing creator through the filesystem seam: private leaf succeeds, then one daemon owns the lock and the other receives `OwnershipError` / `already_running`; permissive, symlink, file and foreign-uid replacements receive `ConfigError` without chmod or relaxed validation.
4. **Direct `__daemon` ownership codes: confirmed.** CLI now uses the actual `OwnershipError.inspectionKind`: held→3, stale/corrupt→5, unverified→6, disappeared/absent→1. Direct CLI subprocess tests check status/signal and byte-identical surviving lock content for all four meaningful refusal classes. Only unverified lookup is mocked with a test preload scoped to the blocking parent PID, preserving the child's real own-identity lookup. ADR remains Proposed and unchanged; no launchd/service activation or validation is claimed.
5. **Foreign already-running state: confirmed.** Existing verified owner only carries state satisfying `stateMatchesOwner`. Independent tests mismatch pid, start time and boot id; all return `state: null`. A matching generation retains its full state. Current CLI behavior remains PID-only for this result.

## Actual TDD and verification log

All commands below ran from `/private/tmp/kz-suv-kz05-runtime/runtime`. No production implementation changes preceded the RED runs.

1. Added `test/continuation.test.ts`, then ran:
   - `node node_modules/vitest/vitest.mjs run test/continuation.test.ts`
   - Initial RED: **14 failed / 2 passed**, exit 1. Heartbeat executable-module completion remained unset; ownership mappings returned 3 instead of 5/6; handoff dropped a record; UTF-8 corrupted; all five raced-path cases threw raw EEXIST; three foreign-state cases exposed metadata. Held-owner and matching-state controls passed.
2. Strengthened heartbeat proof from in-process CLI-module completion to a real direct-daemon child, corrected safety-gate assertion to use `ConfigError`, then reran the same command before implementation:
   - Definitive RED: **14 failed / 2 passed**, exit 1, 2.23s Vitest duration. Heartbeat child actually exited `{code: 0, signal: null}` instead of `{code: 1, signal: null}`; other expected failures unchanged. Temporary-storage mocks only; no OS/process crash or service experiment. The bounded child-completion deadline is a failure bound, not a success sleep.
3. Applied minimal lifecycle, logs, directory and state fixes; updated user-visible CLI documentation. Ran:
   - `node node_modules/typescript/bin/tsc -p tsconfig.json && node node_modules/vitest/vitest.mjs run test/continuation.test.ts`
   - GREEN: build exit 0; **16 passed**, 936ms Vitest duration.
4. Refactored stopped-result typing into named `DaemonStopResult`; simplified regression harness and moved all direct ownership refusal assertions to actual CLI subprocesses. First affected/caller check:
   - `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit && node node_modules/typescript/bin/tsc -p tsconfig.json && node node_modules/vitest/vitest.mjs run test/continuation.test.ts test/fixr3.test.ts test/lifecycle.test.ts`
   - Typecheck/build passed; **62 passed / 1 failed**. Test preload initially mocked `ps` for both the contender and blocking owner, preventing the child from reading its own identity and returning 1. Corrected only the test mock to target the blocking parent's PID; no production change was needed.
5. **Final verification after the last source/test edit**, same complete command as step 4:
   - Typecheck **PASS**, exit 0.
   - Build **PASS**, exit 0.
   - `test/continuation.test.ts`: **16/16 PASS** (650ms).
   - `test/fixr3.test.ts`: **9/9 PASS** (64ms).
   - `test/lifecycle.test.ts`: **38/38 PASS** (1908ms).
   - Total **63/63 PASS**, 3 files, Vitest 2.21s; complete command including manifest hashing 3.41s, exit 0. These cover the edited units and their existing daemon/CLI/start/status/stop/log callers; no whole-suite claim. Every named regression edge runs in the final continuation test file.

## Frozen manifest

Source/test/docs frozen following final GREEN. No edits pending. Paths below are relative to the dedicated worktree; baseline above is unchanged. `runtime/package.json` is an unchanged manifest fingerprint, not a changed file. No dependency or lockfile changes.

| File | SHA-256 |
| --- | --- |
| `runtime/src/cli.ts` | `7a684eb76b27f7d89a36d1f8fc2d44d03a182bd04ca218d6ba1f415166add053` |
| `runtime/src/daemon.ts` | `d5d9b22f6a89020c22cc1806a9c5a2042085ca3a5c3ce881687e283546dd1e68` |
| `runtime/src/commands/logs.ts` | `8698aa1cbadcdd1a967d3023a9adf74ccea6c748d9be5449e999e1f8f1a9d311` |
| `runtime/src/config/dirs.ts` | `7d53960bf9a60e6766c9b32cf310d38f3fe64e2b4d01b45b7699ebfa0dc3d320` |
| `runtime/src/lifecycle/supervisor.ts` | `0469ca41a5102e05251a38bd4260eb3d8587e949859d26e3d1a44b908e531ca1` |
| `runtime/test/continuation.test.ts` | `02c3356f4ac6cbd613e3693ac720fbd7f20c1f8211d47d8b21b9cc45232722ee` |
| `runtime/docs/runtime-cli.md` | `39672db2461e36f83d92dc1631ab05c96c577d59ca02db239407bac76a926dd5` |
| `runtime/package.json` (unchanged) | `29cc7a868e1c04f43c1da42541838b18a1da030f4f17ebe8bfb8f1d2f3b16bd1` |

Generated ignored `runtime/dist/` was rebuilt from final TypeScript for the real CLI tests; it is not an integration/commit artifact. Persistent test source contains the preload fixtures as temporary-file setup; generated mock files/temp roots are removed by test cleanup.

## Handoff / quiescence

- Completed: all five fixes and deterministic regression coverage, final affected/caller tests, typecheck/build, exact frozen manifest.
- Verified: only the commands/results above; no service acceptance, crash recovery, launchd success or KZ-06 claim.
- Running jobs: **none**. Final `jobs -l` returned no entries; every foreground verification command completed. Real regression child is awaited through exit; its successor is shut down in cleanup. No subagents or services started.
- Implementation/check work remaining for c3: **none**. Source is frozen; c3 is idle pending Main steering. Main `t1t4` assigns separate independent frozen-candidate Peer review and remains accepting Lead. This report is not independent review, technical acceptance or Human acceptance/publication.
- No commits, push, root integration, global config, service controls, recursive delegation or changes outside the authorized runtime scope and this report.
