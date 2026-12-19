# KZ-07 Independent Peer Review Report: Daemon Ownership, Generation, and Fencing

- **Reviewer**: Independent Peer Reviewer (`kz/room-peer`)
- **Target Task**: KZ-07 M1 Daemon Ownership and Fencing (`tasks/07-m1-daemon-ownership.md`)
- **Status**: **APPROVED**

## Reviewed Artifacts

- `runtime/src/persistence/ownership.ts`
- `runtime/src/persistence/migrations.ts`
- `runtime/src/persistence/journal.ts`
- `runtime/src/persistence/daemon.ts`
- `runtime/test/ownership.test.ts`
- `runtime/test/durable-boundaries.test.ts`
- `runtime/test/migration-backup.test.ts`
- Contract References: `docs/plans/brief-orchestration.md` (§5.4, §7, §9), `tasks/COVERAGE.md`

---

## Evaluation Against Acceptance Criteria

1. **Persistent Single Daemon and Per-Room Coordinator Generations**:
   - Implemented via the `daemon_ownership` singleton table and resource ownership tables.
   - `acquireDaemon()` and `acquireCoordinator()` properly validate prior generation and ownership state, increment generations atomically, and assign new unique `fence_token` values.

2. **Fencing Command Gateway and Resource Reassignment**:
   - `assertDaemon()` and `assertDispatch()` rigorously enforce generation and identity matching.
   - `reassignResource()` strictly requires verified prior disposition evidence (`prior.generation` and non-empty `prior.evidence`).

3. **Simultaneous Startups**:
   - `BEGIN IMMEDIATE` transactions combined with CAS-style ownership acquisition ensure that simultaneous startup connections contend safely and exactly one succeeds while others are refused unless proper prior disposition evidence is supplied. Verified by concurrent worker thread tests in `ownership.test.ts`.

4. **Stale Reconnect**:
   - Stale reconnect attempts (e.g. holding an old fence after a new coordinator generation or journal restart) are successfully intercepted and rejected with appropriate error boundaries (`/coordinator/`, `/Stale/`).

5. **Lease Expiry Never Proof of Stopped Workers**:
   - Implemented and explicitly tested: expired lease timestamps (`lease_until`) are never accepted as proof of stopped workers. Reassignment and daemon acquisition require explicit, verified disposition evidence.

6. **Concurrency and TOCTOU**:
   - All critical acquisition and dispatch paths execute within serialized `BEGIN IMMEDIATE` transactions, eliminating time-of-check to time-of-use race conditions.

7. **Integration and Truthful Readiness**:
   - Daemons start with `dispatch_enabled = 0`. Command dispatch is blocked until explicit `enableDispatch()` is called with reconciliation evidence, guaranteeing truthful readiness before accepting traffic.

---

## Conclusion

The implementation satisfies all architectural contracts and security invariants defined in `docs/plans/brief-orchestration.md` and `tasks/07-m1-daemon-ownership.md`. No blocking findings.

**Result**: **APPROVED**.
