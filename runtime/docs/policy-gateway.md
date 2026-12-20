# KZ-13 — Action policy and Human stop

A local intent receipt is not a prepared command or authority. The trusted runtime records a revisioned review plan and grant, and separate review and reserved-approval evidence. Grants bind task and brief revision, action and resource, candidate and plan revision, terminal incarnation and run, capability/activation evidence, issuer and expiry. Only the latest revision of a grant ID is usable. A current grant does not bypass reviews or substitute for Human approval for reserved actions (including publish/merge). None of these evidence-issuance APIs is exposed to IPC clients.

## Operator connection

To enable Human stop requests locally, provision `runtime/policy.operator.json` before daemon start as a current-UID regular file (not a symlink), mode `0600`. It contains `{ "principal": "<grant issuer>", "token": "<distinct securely generated 32-byte token encoded as lowercase hex>" }`. No operator identity or credential is generated automatically. Missing file leaves ordinary IPC operational, with no stop permission; malformed, insecure or reused credential fails startup. Rotate by restarting the daemon after changing the credential. Treat the token as a secret. This setup is not a sandbox against code running with the daemon UID or direct write access to the journal.

Use the operator token in the ordinary UDS `hello` envelope, or `LocalClient.open({ operatorToken })`. The server binds the principal from its credential, never `source.clientId` or `source.component`. The operator can send:

| Family | Payload |
| --- | --- |
| `policy.stop` | `{ scope, reason }` |
| `policy.stop.query` | `{ scope }` |

`scope` is `{ id, revision, taskId, resource, action, candidate, planRevision }`. The server checks it against the issuing Human and the current grant for a new stop; an exact retry is idempotent. Responses are correlated `policy.stop.result` messages. They expose durable `stop_requested` and `dispatch_fenced` times, each worker's still-pending or evidence-backed `worker_confirmed_stopped` status, and unresolved attempts. A query for a valid scope with no stop returns null. A refused request does not acknowledge durable success. A stop is local revocation, not a provider interrupt, a kill, or proof the worker stopped.

## Dispatch and recovery

`Journal.admitAttempt` commits the writer-serialized admission and durable marker; its one-shot finalizer rechecks authority, review, ownership and target evidence before the synchronous write callback. `commitAttempt` uses the same path without yielding to a queue. A transport callback must initiate the actual write synchronously and return `undefined`; it must not schedule an unchecked handoff. The ledger does not guarantee remote compare-and-send semantics. There is no raw `Ownership.dispatch` writer.

A stop cancels queued commands and fences prior grants for that task/resource. If a live finalizer sees a revoked grant before write initiation it records known-unsent, rejects contradictory delivery evidence, and cannot be replayed. If write initiation already occurred, preserve submission/outcome evidence; if the marker is abandoned or the write boundary fails ambiguously, recover it as uncertain. Do not resend. A failed stop transaction latches dispatch/reassignment closed in process and attempts to persist a sibling database `.policy-fenced` marker. The daemon must not resume from that journal until authority has been reconciled; there is no automatic latch reset. If storage also cannot persist the latch, only the current-process fence is guaranteed and daemon ownership is deliberately left unreleased. Recovery requires reconciling authority and prior ownership; restart must not be used to retry a failed stop.

Disconnect, reconnect and receipt are not stop evidence. Overlapping writer reassignment is blocked while stop confirmation or writer-attempt reconciliation is pending. Resume after stop requires a new grant, verified worker disposition and resource/ownership reconciliation, acknowledgment, and the current daemon/coordinator generations. No provider route, provider stop observation, merge or publication is enabled or claimed verified here.
