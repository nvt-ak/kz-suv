# Canonical identity registry — KZ-09

`journal.canonical` exposes the durable canonical read model. It performs no discovery, launch, input, recovery or dispatch. KZ-10 and provider bridges supply verified observations; no installed adapter capability is implied.

## Identity and evidence

- `identify` allocates a local stable UUID, distinct from external IDs. Verified external identities reuse the local ID within kind + canonical parent scope. Machines are root identities; Core instances are machine-scoped; topology and terminals are Core-scoped; process/native sessions are machine-scoped; executions are native-session-scoped.
- Missing external ID or identity evidence produces a distinct unknown record, never an authoritative generation. Numeric PID-only process identities remain unknown. Process identity tokens require process-start/lifetime evidence from the adapter; string shape alone is not evidence.
- Terminal incarnation is optional and explicitly evidenced. Core lifetime belongs to a connection observation, not to the stable Core ID. New connection UUIDs never imply a restart; omitted lifetime remains null.
- Every fact retains adapter/source identity, observation and optional occurrence time, last verification/method, freshness, coverage, gap and evidence pointers. Dimensions are independent. Conflicting sources remain side by side; no cross-source last-write-wins. An older observation from the same source is rejected.

## Reconciliation and mapping

`connect` invalidates the previous reconciliation result by creating a new epoch. `reconcile` records document version, refresh generation, terminal resync, document refetch and evidence. Status remains pending until the latest epoch has both refreshes, a document version, complete fresh coverage and no gap. Disconnect makes it pending. This read-model status is not a control authorization or a substitute for future target/fencing checks.

Missing entities in an inventory do not close entities, even when a caller labels coverage complete. `confirmRemoval` requires explicit authoritative removal evidence, fresh complete coverage and no gap. Pane and terminal are separate entities: mod panes can map to null; orphan terminals require no pane. Mapping records are append-only, versioned evidence; they do not collapse native sessions, process observations or executions. Cross-machine and cross-Core pane/terminal mappings are rejected.

## Persistence and limits

Each accepted mutation commits a registry snapshot and journal event in the existing SQLite ingestion transaction. Reopen preserves IDs, source-separated facts, connection epochs and mapping history. The registry has one aggregate and uses the daemon's existing single synchronous writer; conflicting aggregate sequences fail rather than overwrite. No schema migration or alternate database connection is introduced.

The version-1 read model stores a full registry snapshot per mutation; large-inventory throughput is not established. Freshness is supplied evidence, not an automatic wall-clock TTL. Consumers must re-observe after gaps, reconnects, source/version changes or evidence invalidation. Caller-provided evidence is a trust boundary: this API cannot independently verify upstream claims. Process-crash/power-failure acceptance remains the separate KZ-06 obligation.
