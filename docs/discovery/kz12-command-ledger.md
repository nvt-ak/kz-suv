# KZ-12 — ledger-r1 evidence

## Candidate and ownership

Base `b3dc6a29f925e97a175ff9b4d2502639e7f71739`, branch `master`, initially clean. Main is sole author and named accepting Lead under the 2026-12-18 current-checkout exception in `hc-ochestrator/verification-and-safety.md`; existing KZ-05 worktree preserved. Human explicitly requests ending related independent reviewer sessions and closing their panes. No live target control, external publication, daemon crash injection or OS/power-loss trial is authorized or performed.

Frozen code/config/doc manifest: `/tmp/kz12-review/ledger-r1.manifest`. Source inputs: plan §6, §7, §9.1 and coverage register G05/G09, T05/T16/T25/T26. New command/trigger/outcome ledgers supplement existing durable attempt markers; ownership dispatch remains the serialized final-write boundary. Local IPC receipt remains distinct from dispatch.

## Checks actually run

`cd runtime && npm run typecheck` — PASS.

`npm test -- test/commands.test.ts test/durable-boundaries.test.ts test/persistence.test.ts test/migration-backup.test.ts test/ownership.test.ts test/ipc.test.ts test/lifecycle.test.ts` — build PASS; 7 files / 74 tests PASS (2026-12-19).

The first run exposed two affected assertions/fixtures: migration downgrade fixture retained the newly introduced tables; old stale-incarnation assertion expected a SQLite FK error instead of the new explicit gate. Updated both, then reran the same command successfully. Existing npm configuration warnings are unrelated.

## Coverage and limits

- Identity: persisted room/machine/Core/terminal incarnation/provider/run/workflow/task/revision/authorization/hash contract; inconsistent local keys fail closed.
- T05/G05: a missing response/write exception leaves unresolved evidence; reopen + recovery sets delivery uncertain without resending. Delivery acknowledgment does not imply execution, execution evidence does not manufacture acknowledgment.
- T16/G09: task/revision/kind/semantic-cause trigger dedup survives reopen and returns the original command; changed semantics conflict. Caller must use stable semantic causes, not connection/snapshot IDs.
- T25: marker visible from a separate reader inside write callback, before return/submitted; reopen resolves unresolved to uncertain, second attempt rejected.
- T26: deferred-FK marker COMMIT failure prevents callback and rolls back markers; exception at callback entry without writing simulates the pre-write unresolved boundary and recovers uncertain. This is deterministic isolated boundary testing, not an actual killed daemon or OS/power-loss trial.
- Reconciliation retains explicit outcome evidence and rejects conflicting terminal execution outcomes; no automatic retry path exists, including after resolution.
- No verified target dedup mechanism is selected. No remote exactly-once, atomic provider run compare-and-send, live Core dispatch or full runtime acceptance is claimed.
- KZ-13 owns operative authority/revocation policy and KZ-22 owns restore reconciliation. Caller-supplied internal authorization/run evidence is not proof by itself; dispatch must remain disabled until these gates and route/identity evidence exist.

## Independent review and Lead acceptance

Peer `t1vh`, model selected `kz/room-peer`, thinking low, read-only tools, launched through verified Main pane in the current tab. Verdict **APPROVED**, `REVIEW_DONE`; screenshots `/tmp/kz12-review/verdict.png` and `/tmp/kz12-review/reviewer-progress.png`. Main verified every frozen-manifest entry unchanged (all OK) and accepts the scoped library candidate. Peer did not execute tests. Lead narrows the review's exact-byte hashing statement: the helper computes SHA-256, but the internal caller is responsible for passing the actual payload; no transport binding is claimed.

After evidence capture, authorized `herdr-app do pane.close --pane pe8796979c058aed6aaf8d08194cf87a1` returned `ok:true`, ending session `t1vh` and closing its pane. Subsequent `herdr-app ls` confirms reviewer absent and Main `t1tb` retained. No other session/pane was closed.

## Invalidation

Changes to ledger/schema/attempt boundary, daemon startup, ownership, callers or relevant build inputs invalidate affected checks/review. Provider/Core route/version/identity or policy changes additionally invalidate any future live acceptance. SQLite FULL/WAL relies on filesystem/storage sync semantics; these checks do not establish power-loss durability.
