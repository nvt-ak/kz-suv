# Herdr observation — observation-r1

Read-only library entry points: `CoreReadConnection` (explicit absolute Unix socket), `HerdrObserver` (one explicitly bound machine), `observeProcess` (explicit local PID). No implicit socket discovery, `hc` invocation, Core startup, layout writes or control dispatch. The daemon does not auto-enable an endpoint: installed runtime capabilities/authority remain unvalidated. Callers must provide machine binding evidence and selected App schema.

Dashboard topology health reports the least healthy observer, or `unavailable` without one. Freshness is the time since Core last sent a subscription snapshot or notice: `stale` after 30 seconds, `unknown` without a timestamp. It is not proof that the topology is reconciled. Overview flags an `active` task when none of its attached dispatches has a located terminal, and only while the observer of that Core is healthy and reconciled; otherwise the task is listed as not checked. A flag is a prompt to check, not proof that the terminal is offline.

## Protocol and schema

Pinned contracts: Core `0a7e36a674b8c9eca175cfac48331ae3c1078768/schema/README.md` and OpenRPC; App `11ca88ff7f968cf7bb6503b9707893ebb7b53bef/src/{mirror,mirror_sync,layout}.rs`. Core hello generation 1 negotiates identity, version and methods. A separate plain-mode notification connection negotiates the same Core identity before unfiltered events subscription; document RPCs stay on the request connection. Plain subscriptions cannot be reused for RPC. Each resync replaces that subscription before `doc.get herdr-app`.

Terminal and document refresh generations/version are separate, not a cross-source atomic cut. Notifications, heartbeat advancement, `missed` (including remote establishment/reconnect) invalidate mappings and trigger a new terminal snapshot plus document refetch. A contiguous `title` event for a known terminal is display metadata only and does not change the topology/liveness projection; an unknown terminal, sequence gap or any other event still invalidates. Safety-relevant events during a read invalidate that generation. Disconnect preserves historical records, marks facts stale and gates targets. Reconnect uses a new observer/connection and canonical epoch; stable Core ID is not boot evidence.

Only the pinned App schema is decoded. Original document remains opaque; unknown fields are not discarded from it and unknown schema versions cannot enable mappings. Option-dependent nodes and non-empty floating layouts remain unavailable and gated until App projection can be evidenced; the raw base tree is not claimed as the visible layout. Block terminal/mod/tab/context/agent forms and nested row/column/stack are projected separately. Missing terminal facts remain unmapped; terminals not represented by current document are orphan candidates, not confirmed absence/closure. A null document is an empty document, not a terminal shutdown. Global coverage remains partial even when the selected machine refresh succeeds. Canonical global reconciliation remains pending under partial coverage.

## Health and controls

Per-source terminal/topology health and per-method hello evidence are independent. Topology RPC/schema failure never downgrades successful terminal facts. `targetGate` only indicates observation readiness for a mapped terminal; it is not policy authorization, identity lifetime proof or permission to dispatch. All dependent consumers must consult the current gate, not historical mapping rows. `projections().mappingFresh` distinguishes current orphan/non-terminal candidates from stale history.

OS lookup uses locale-pinned, bounded `ps` for a supplied local PID; identity includes start time at second resolution. Lookup failure is unknown, never session termination. No provider/agent status is inferred. A local machine binding must not be passed for a remote process.

## Bounds and limitations

Terminal, topology and freshness updates each commit as one canonical batch, not as a cross-source transaction. During SQLite outage a failed invalidation/disconnect write leaves durable historical rows at their previous freshness; they are not live authority. Controls must use the current observer `targetGate`. A failed terminal persistence batch may retain the independently read inventory in `snapshot().terminals`, with unavailable health and a closed gate; it is not a durable projection.

A failed disconnect commit leaves the durable connection's `disconnectedAt` null; there is no pending-disconnect receipt or automatic persistence retry. Historical registry reads cannot prove current connectivity during or after that outage without new authoritative reconciliation.

Failed refreshes are not automatically retried without a new continuity/event signal. Callers may explicitly call `refresh()`; after disconnect they must create a new observer and call `start()`. Error reads currently collapse protocol error codes into a rejected-read error rather than distinguishing not-found from unknown-machine.

Transport bounds: 4 MiB per line, 8 pending RPCs, 3 second read timeout by default. Topology: maximum 64 levels and 10,000 node IDs. No replay guarantee, all-machine completeness, live socket acceptance, network remote transport, attach/output observer effect, provider identity, authoritative closure or control is claimed. Remote machines require their own explicit connection/binding; no unsupported `events.subscribe on` parameter is sent.

Verification: isolated Unix protocol-contract server (not a substitute for installed runtime acceptance), canonical persistence tests and real local self-PID lookup. Source/schema/version or endpoint/binding changes, reconnect, event gap and changed candidate invalidate dependent evidence. Runtime probes remain subject to KZ-02 authority and capability validation.
