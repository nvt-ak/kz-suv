# Command ledger — ledger-r1

[KZ-13 policy gateway](policy-gateway.md) adds action authority and an independent stop fence to this ledger. `admitAttempt` commits the marker and returns a one-shot in-process function; both `commitAttempt` and this function enforce policy at the final synchronous write boundary. A controlled final rejection can resolve a marker as known-unsent; recovery cannot infer this from the marker alone.

`Journal.commands` is an internal durable library, not an enabled Core transport. `prepare` records machine/Core/terminal incarnation, provider/run evidence, workflow/task/revision, authorization revision and payload SHA-256. The trusted caller must validate identity and operative authority and hash the exact bytes (`payloadHash`) it intends to send. IPC receipts are local acceptance only and do not dispatch this ledger.

`trigger` atomically creates a command and a semantic task/revision/kind/cause dedup record. Repeated snapshots and reconnects must supply the same semantic cause, not an observation ID or connection epoch. Changed semantics under an existing key fail closed.

`commitAttempt` commits an unresolved marker before initiating a synchronous write callback, with ownership fencing repeated at send. It rejects subsequent attempts for the same command, including after uncertainty or a resolved outcome. It never schedules retries. The callback must initiate the actual write synchronously, with no deferred queue/handoff. A thrown write or lost response leaves the marker unresolved. `submitted` means only callback return, not target receipt or execution.

Daemon startup invokes `recoverAttempts` before opening IPC. Recovery conservatively marks unresolved attempts uncertain, including markers committed before any write. `reconcile` accepts explicit attempt-linked evidence; delivery acknowledgment and execution remain separate, conflicting terminal outcomes fail closed. Acknowledgment does not imply execution. An execution outcome does not manufacture delivery acknowledgment. No target-side dedup capability is enabled or assumed.

Limits: caller-supplied evidence is trusted internal input, not a security boundary or proof of provider identity; no Core route, provider compare-and-send, remote exactly-once, policy authorization/revocation engine (KZ-13), or restore reconciliation (KZ-22) is implemented here. Existing low-level KZ-06 markers remain recoverable. WAL/FULL durability depends on filesystem sync guarantees; isolated SQL failure/reopen checks do not establish OS/power-loss acceptance or live target acceptance.

Invalidate checks/review after ledger/schema/boundary/caller changes. Live enablement additionally requires verified target binding, policy/revocation gateway and route-specific evidence; authority/risk approval cannot manufacture atomic target binding.
