# Local IPC v1 — KZ-08 ipc-r1

Daemon owns one `runtime/daemon.sock`. This is a local API for a future web gateway (ADR-012), not a browser transport or a Core credential proxy. Core dispatch, provider control, and reconciliation execution remain unavailable; process readiness does not imply dispatch readiness.

For the optional, separately authenticated Human stop and stop-status request families, see [KZ-13 policy gateway](policy-gateway.md). Neither family enables dispatch or sends a provider interrupt.

## Trust and permissions

Managed data/runtime directories must be owned by the current UID with no group/other bits. Socket mode is 0600 from bind time. Existing socket paths (including stale sockets, files and symlinks) are refused, never automatically removed. After verifying the previous owner is stopped, the operator may remove a stale path. Token `runtime/ipc.token` is generated exclusively, persisted with mode 0600, validated on startup and read only by same-user consumers. Missing/invalid negotiation or token closes the connection. A negotiated client cannot change its source identity on that connection. Token possession grants journal reads and local intent/reconciliation-request recording, never live control. Token rotation requires stopping daemon and clients before replacing the token.

Same-user UDS and the bearer token are **not a sandbox against malicious same-user processes**. Node's portable UDS API supplies no peer-UID attestation here. Client source IDs are correlation/dedup namespaces, not independently authenticated principals. No Core connection or raw Core credentials are supplied by this API. Journal event/snapshot payloads pass through the existing secret-redaction boundary; producers must never persist raw credentials under arbitrary unclassified fields. Local filesystem access by the same user remains outside this API boundary.

## Framing and envelope

UTF-8 NDJSON, one envelope per newline; frame byte bound includes newline. Fragmentation is supported without decoding partial UTF-8. Every envelope has `protocolVersion: 1`, `messageId`, `source: {clientId, component}`, ISO `timestamp`, nullable `correlationId`, `family`, and `payload`. IDs are 1–128 characters. Server responses correlate to request message IDs; unsolicited events/heartbeats use null. Direction and strict payload schemas are enforced. No compression or binary payloads.

First message: `hello {versions:[1],token}` using v1 envelope. Reply: `hello {version:1,limits,permissions,dispatch:false}`. No requests before successful hello; unsupported versions fail closed. The file token authenticates the local client; validated private socket path authenticates the daemon endpoint within the stated same-user threat model.

| Family | Consumer request / daemon response |
| --- | --- |
| hello | Negotiation above; required once per connection |
| subscribe | Request `{after}` with exclusive global journal sequence; response acknowledges cursor; future cursor rejected |
| snapshot.request / snapshot.response | `{aggregateId}` → `{aggregateId, watermark, snapshot}`; snapshot is null or `{version,state}` |
| event.publish | Daemon only: `{event,cursor}`; increasing durable journal order, not upstream causal order |
| command.submit | `{idempotencyKey,action:"record.intent",intent}`; no other action is granted |
| command.ack | `{receiptId,status:"committed"}` only after SQLite COMMIT |
| command.result | `{receiptId,status:"recorded",dispatched:false,reconciliation:"pending-owner"}`; receipt completion, not execution success |
| reconcile.request | `{idempotencyKey,reason}`; durable request receipt with the same ack/result contract; never auto-dispatch |
| task.intake | Operator only: `{sessionId,prompt,terminalId?}` → `command.result {taskId}`; creates or replays one unverified `intake` task keyed by session hash. No ownership, grant, dispatch or acceptance is created |
| task.observe | Operator only: `{kind:"session",sessionId,epoch,sequence,observedAt,cwd,terminalId?,pid?,instructions?}` or `{kind:"tool",...,toolCallId,toolName,startedAt,endedAt,outcome,run?,instruction?}` or `{kind:"usage",...,sampleId,usageSequence,provider?,model?,timestamp?,responseId?,costTotal?,usage}` or `{kind:"turn_end",...,run}` → `command.result {recorded,taskId,status:"recorded"}`. Requires an existing intake task for the session hash, records partial observed provenance/progress/attributed usage atomically, deduplicates by session/epoch/sequence, and never creates coordinator, ownership, grant or acceptance. Invalid or unattributable observations return `OBSERVATION_REFUSED` without closing the connection; malformed payload does not become a durable event |
| task.assess | Operator only: `{task,instruction,obligation,action,assessor,evidence,rationale,decision,verdict,precedenceEvidence?,supersedes?}` → `command.result {id,status:"recorded"}`. `instruction` is the provenance subject of an instruction delivered to that task. `violation` and `valid_override` require `precedenceEvidence`. Each obligation has one current assessment; change it by sending the same obligation with `supersedes` set to its ID. `assessor` is attested by the operator, not authenticated. Refusals return `ASSESSMENT_REFUSED` without closing the connection |
| heartbeat | Empty object in both directions after negotiation |
| error | `{code}` followed by connection close; callers must not infer uncommitted from missing ACK |

Receipts live in SQLite `ipc_receipts`, keyed by `(client_id,dedup_key)`, with exact canonical request and stable receipt ID. Reconnect/restart retransmission with the same key/content returns the existing receipt; changed content/family is `DEDUP_CONFLICT`. This is local submission dedup, **not target-side exactly-once**. No automatic command retries or Core side effects. KZ-12/13 must add their ledger/policy/fence contracts before advertising any execution action. KZ-15 owns processing durable reconcile requests; pending is explicit, not a fabricated reconciliation result.

## Bounds and liveness

Configure `ipc` in the existing JSON configuration file; schema rejects unknown keys and out-of-range bounds. No new environment/CLI aliases.

| Option | Default | Allowed |
| --- | ---: | --- |
| maxFrameBytes | 65536 | 1024–1048576 |
| maxQueueBytes | 262144 | 1024–4194304 |
| maxClients | 32 | 1–128 |
| pageSize | 64 | 1–256 |
| heartbeatMs | 2000 | 20–60000 |
| timeoutMs | 10000 | 100–600000 |

Input accumulation is bounded before JSON parsing; malformed JSON/UTF-8/envelopes are fatal. Output checks queued bytes before write; exceeding the budget disconnects rather than dropping an event or growing memory. Replay pauses when Node reports backpressure and resumes after drain. At most one page is materialized per pump. Oversized event/snapshot responses fail closed: clients cannot silently advance past an undelivered item. Increase configured frame/queue bounds together if required, within hard limits. Heartbeat/timeout configuration is independent of daemon state-file heartbeat. Silent/unnegotiated clients and blocked writers expire; consumers must answer heartbeats. Connection count is bounded before allocating a parser/timer.

## Snapshot, replay, reconnect

Snapshot state and global watermark are read in a single SQLite read transaction. An aggregate snapshot is **not** a complete global snapshot: its watermark cannot justify skipping events of other aggregates. Consumers rebuilding all state replay from their last globally applied cursor (or zero); aggregate-scoped consumers can use that aggregate snapshot and filter subsequent events after its watermark. Events are append-only; no retention/truncation support is advertised. Cursor means this journal's global committed sequence, not source cursor. Restoring/replacing a journal invalidates saved client cursors even if the numeric sequence exists; backup/restore owners must invalidate clients and perform the recovery barrier.

`LocalClient` validates directory/socket/token, negotiates, bounds writes/reads, emits heartbeats and closes on malformed replies/timeouts. Caller owns reconnect scheduling and observes closure through the optional `disconnected` callback; no implicit command retry. Reopening the same client restores the last subscription's applied cursor. Call `applied(sequence)` only after durable consumer application; an interrupted apply may replay a duplicate, never silently acknowledge it. Persist cursors externally for new client objects/processes. Reconnect never grants dispatch or proves provider/workflow recovery.

## Errors and limits

`AUTH_FAILED`, `NEGOTIATION_FAILED`, `PROTOCOL_ERROR`, `FORBIDDEN_FAMILY`, `CURSOR_INVALID`, `DEDUP_CONFLICT`, `REQUEST_FAILED`, `REPLAY_UNAVAILABLE`; local startup/client errors also include `PERMISSION_DENIED`, `SOCKET_EXISTS`, `FRAME_TOO_LARGE`, `BACKPRESSURE`, `DISCONNECTED`, `TIMEOUT`. Errors intentionally do not include raw request, SQL, credential or filesystem details. Missing ACK is an unknown submission outcome: reconcile by resubmitting the same local dedup key, not by dispatching a duplicate target action.

Acceptance covers real temporary UDS connections and SQLite transactions on the test host. It does not close KZ-05 supervision, process/OS-power crash validation, backup/restore T24 portions owned by KZ-22, HTTP auth owned by KZ-23, or live Core dispatch. Changes to envelope, bounds, SQLite schema, lifecycle, permissions, redaction, or journal replacement invalidate affected tests/review.
