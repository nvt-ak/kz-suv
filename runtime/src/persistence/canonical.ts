import { randomUUID } from "node:crypto";
import type { Journal } from "./journal.js";

export type EntityKind =
  | "machine"
  | "core"
  | "workspace"
  | "tab"
  | "pane"
  | "terminal"
  | "process"
  | "provider-session"
  | "execution";
export type Dimension =
  | "lifecycle"
  | "connectivity"
  | "terminal-runtime"
  | "process"
  | "agent"
  | "consistency";
export interface Evidence {
  source: string;
  sourceIdentity: string;
  observedAt: string;
  occurredAt?: string;
  lastVerifiedAt?: string;
  verificationMethod?: string;
  freshness: "fresh" | "stale" | "unknown";
  coverage: "complete" | "partial" | "unknown";
  gap: string | null;
  evidence: string[];
}
export interface Fact extends Evidence {
  value: unknown;
}
export interface Entity {
  id: string;
  kind: EntityKind;
  scope: string | null;
  externalId: string | null;
  identity: "verified" | "unknown";
  identityEvidence: string[];
  provenance: Evidence;
  incarnation: { id: string; evidence: string } | null;
  // Different sources remain separate, even when their values disagree.
  facts: Partial<Record<Dimension, Record<string, Fact>>>;
}
export interface Connection extends Evidence {
  id: string;
  coreId: string;
  lifetime: string | null;
  lifetimeEvidence: string | null;
  disconnectedAt: string | null;
}
/** Interval without a Core connection; a null start means the prior epoch never recorded its end. */
export interface ObservationGap {
  core_id: string;
  started_at: string | null;
  ended_at: string | null;
}
export interface Mapping extends Evidence {
  version: number;
  relation:
    | "pane-terminal"
    | "terminal-process"
    | "process-provider"
    | "provider-execution";
  from: string;
  to: string | null;
}
export interface Reconciliation extends Evidence {
  id: string;
  coreId: string;
  connectionEpoch: string;
  documentVersion: string | null;
  refreshGeneration: string;
  terminalResynced: boolean;
  documentRefetched: boolean;
}
interface State {
  entities: Record<string, Entity>;
  connections: Record<string, Connection>;
  mappings: Mapping[];
  reconciliations: Record<string, Reconciliation>;
}
const aggregate = "canonical-registry:v1";
const sourceKey = (e: Evidence) => JSON.stringify([e.source, e.sourceIdentity]);
function validate(e: Evidence): void {
  if (
    !e.source ||
    !e.sourceIdentity ||
    !Number.isFinite(Date.parse(e.observedAt)) ||
    (e.occurredAt !== undefined &&
      !Number.isFinite(Date.parse(e.occurredAt))) ||
    (e.lastVerifiedAt !== undefined &&
      !Number.isFinite(Date.parse(e.lastVerifiedAt))) ||
    (e.lastVerifiedAt !== undefined && !e.verificationMethod) ||
    (e.freshness === "fresh" &&
      (!e.lastVerifiedAt || !e.verificationMethod || !e.evidence.length))
  ) {
    throw new Error("Invalid fact provenance");
  }
}

/** Durable, source-separated read model. No live discovery or dispatch authority. */
export class CanonicalRegistry {
  constructor(private readonly journal: Journal) {}

  private staged: { version: number; state: State } | null = null;
  /** The registry snapshot is large; only connect/disconnect can change gaps. */
  private gaps: ObservationGap[] | null = null;

  /** Commit a synchronous projection as one durable event and snapshot. */
  batch<T>(e: Evidence, apply: () => T): T {
    if (this.staged) throw new Error("Nested canonical batch");
    validate(e);
    const snapshot = this.load();
    this.staged = snapshot;
    try {
      const result = apply();
      this.journal.ingest(
        {
          id: randomUUID(),
          aggregateId: aggregate,
          aggregateSequence: snapshot.version + 1,
          sourceId: sourceKey(e),
          connectionEpoch: "local-registry",
          lifetime: "unknown",
          observedAt: e.observedAt,
          payloadVersion: 1,
          payload: { operation: "batch", provenance: e },
        },
        { version: snapshot.version + 1, state: snapshot.state },
      );
      return result;
    } finally {
      this.staged = null;
    }
  }

  private load(): { version: number; state: State } {
    if (this.staged) return this.staged;
    const snapshot = this.journal.snapshot(aggregate);
    return snapshot
      ? { version: snapshot.version, state: snapshot.state as State }
      : {
          version: 0,
          state: {
            entities: {},
            connections: {},
            mappings: [],
            reconciliations: {},
          },
        };
  }
  private mutate<T>(
    e: Evidence,
    operation: string,
    apply: (state: State) => T,
  ): T {
    validate(e);
    const { version, state } = this.load();
    const result = apply(state);
    if (this.staged) return result;
    this.journal.ingest(
      {
        id: randomUUID(),
        aggregateId: aggregate,
        aggregateSequence: version + 1,
        sourceId: sourceKey(e),
        connectionEpoch: "local-registry",
        lifetime: "unknown",
        observedAt: e.observedAt,
        occurredAt: e.occurredAt,
        payloadVersion: 1,
        payload: { operation, result, provenance: e },
      },
      { version: version + 1, state },
    );
    return result;
  }
  private require(state: State, id: string, kind?: EntityKind): Entity {
    const entity = state.entities[id];
    if (!entity || (kind && entity.kind !== kind))
      throw new Error("Entity kind/scope mismatch");
    return entity;
  }

  identify(
    input: {
      kind: EntityKind;
      scope: string | null;
      externalId?: string;
      identityEvidence: string[];
      incarnation?: { id: string; evidence: string };
    },
    e: Evidence,
  ): Entity {
    return this.mutate(e, "identify", (state) => {
      const parents: Partial<Record<EntityKind, EntityKind[]>> = {
        core: ["machine"],
        workspace: ["core"],
        tab: ["core"],
        pane: ["core"],
        terminal: ["core"],
        process: ["machine"],
        "provider-session": ["machine"],
        execution: ["provider-session"],
      };
      if (input.kind === "machine") {
        if (input.scope !== null)
          throw new Error("Machine has no parent scope");
      } else {
        const parent = this.require(state, input.scope ?? "");
        if (
          !parents[input.kind]?.includes(parent.kind) ||
          parent.identity !== "verified"
        )
          throw new Error("Unverified identity scope");
      }
      if (
        input.incarnation &&
        (!input.incarnation.id || !input.incarnation.evidence)
      )
        throw new Error("Incarnation requires evidence");
      // A PID alone is never a process identity. Callers supply an evidenced process token.
      const verified =
        !!input.externalId &&
        input.identityEvidence.length > 0 &&
        !(input.kind === "process" && /^\d+$/.test(input.externalId));
      const existing = verified
        ? Object.values(state.entities).find(
            (entity) =>
              entity.identity === "verified" &&
              entity.kind === input.kind &&
              entity.scope === input.scope &&
              entity.externalId === input.externalId,
          )
        : undefined;
      if (existing) {
        if (input.incarnation) existing.incarnation = input.incarnation;
        return existing;
      }
      const entity: Entity = {
        id: randomUUID(),
        kind: input.kind,
        scope: input.scope,
        externalId: verified ? input.externalId! : null,
        identity: verified ? "verified" : "unknown",
        identityEvidence: input.identityEvidence,
        provenance: e,
        incarnation: input.incarnation ?? null,
        facts: {},
      };
      state.entities[entity.id] = entity;
      return entity;
    });
  }

  recordFact(id: string, dimension: Dimension, fact: Fact): void {
    this.mutate(fact, "fact", (state) => {
      const entity = this.require(state, id);
      const facts = (entity.facts[dimension] ??= {});
      const key = sourceKey(fact);
      const previous = facts[key];
      if (
        previous &&
        Date.parse(previous.observedAt) > Date.parse(fact.observedAt)
      )
        throw new Error("Out-of-order source fact");
      facts[key] = fact;
    });
  }

  connect(
    coreId: string,
    lifetime: { id: string; evidence: string } | null,
    e: Evidence,
  ): Connection {
    return this.mutate(e, "connect", (state) => {
      this.require(state, coreId, "core");
      if (lifetime && (!lifetime.id || !lifetime.evidence))
        throw new Error("Lifetime requires evidence");
      const connection: Connection = {
        ...e,
        id: randomUUID(),
        coreId,
        lifetime: lifetime?.id ?? null,
        lifetimeEvidence: lifetime?.evidence ?? null,
        disconnectedAt: null,
      };
      state.connections[connection.id] = connection;
      this.gaps = null;
      return connection;
    });
  }
  disconnect(epoch: string, e: Evidence): void {
    this.mutate(e, "disconnect", (state) => {
      const connection = state.connections[epoch];
      if (!connection) throw new Error("Unknown connection epoch");
      connection.disconnectedAt = e.observedAt;
      this.gaps = null;
    });
  }

  map(
    relation: Mapping["relation"],
    from: string,
    to: string | null,
    e: Evidence,
  ): Mapping {
    return this.mutate(e, "map", (state) => {
      const kinds: Record<Mapping["relation"], [EntityKind, EntityKind]> = {
        "pane-terminal": ["pane", "terminal"],
        "terminal-process": ["terminal", "process"],
        "process-provider": ["process", "provider-session"],
        "provider-execution": ["provider-session", "execution"],
      };
      const [left, right] = kinds[relation];
      const origin = this.require(state, from, left);
      const target = to === null ? null : this.require(state, to, right);
      const machine = (entity: Entity): string =>
        entity.kind === "machine"
          ? entity.id
          : machine(this.require(state, entity.scope ?? ""));
      if (
        origin.identity !== "verified" ||
        (target &&
          (target.identity !== "verified" ||
            machine(origin) !== machine(target)))
      )
        throw new Error("Unverified/cross-machine mapping");
      if (
        target &&
        relation === "pane-terminal" &&
        origin.scope !== target.scope
      )
        throw new Error("Cross-Core mapping");
      const mapping: Mapping = {
        ...e,
        version: state.mappings.length + 1,
        relation,
        from,
        to,
      };
      state.mappings.push(mapping);
      return mapping;
    });
  }

  reconcile(
    input: Omit<Reconciliation, keyof Evidence | "id">,
    e: Evidence,
  ): Reconciliation {
    return this.mutate(e, "reconcile", (state) => {
      const connection = state.connections[input.connectionEpoch];
      if (
        !connection ||
        connection.coreId !== input.coreId ||
        connection.disconnectedAt ||
        !input.refreshGeneration ||
        Date.parse(e.observedAt) < Date.parse(connection.observedAt)
      )
        throw new Error("Invalid reconciliation epoch");
      const previous = Object.values(state.reconciliations)
        .filter((r) => r.connectionEpoch === connection.id)
        .at(-1);
      if (
        previous &&
        Date.parse(previous.observedAt) > Date.parse(e.observedAt)
      )
        throw new Error("Out-of-order reconciliation");
      const run: Reconciliation = { ...input, ...e, id: randomUUID() };
      state.reconciliations[run.id] = run;
      return run;
    });
  }

  /** Missing from inventory never means closed, including a complete snapshot. */
  confirmRemoval(
    id: string,
    authority: { authoritative: boolean; evidence: string },
    e: Evidence,
  ): void {
    if (
      !authority.authoritative ||
      !authority.evidence ||
      e.coverage !== "complete" ||
      e.freshness !== "fresh" ||
      e.gap !== null
    )
      throw new Error("Removal is not authoritative");
    this.recordFact(id, "lifecycle", {
      ...e,
      evidence: [...e.evidence, authority.evidence],
      value: "closed",
    });
  }

  entity(id: string): Entity | undefined {
    return this.load().state.entities[id];
  }
  mappingHistory(): Mapping[] {
    return this.load().state.mappings;
  }
  connections(): Connection[] {
    return Object.values(this.load().state.connections);
  }
  /** Newest first. */
  observationGaps(): readonly ObservationGap[] {
    if (this.gaps) return this.gaps;
    const latest = new Map<string, Connection>();
    const gaps: ObservationGap[] = [];
    for (const connection of this.connections()) {
      const prior = latest.get(connection.coreId);
      if (prior)
        gaps.push({
          core_id: connection.coreId,
          started_at: prior.disconnectedAt,
          ended_at: connection.observedAt,
        });
      latest.set(connection.coreId, connection);
    }
    for (const connection of latest.values())
      if (connection.disconnectedAt)
        gaps.push({
          core_id: connection.coreId,
          started_at: connection.disconnectedAt,
          ended_at: null,
        });
    return (this.gaps = gaps.reverse());
  }
  reconciliationStatus(coreId: string): "unknown" | "pending" | "reconciled" {
    const { state } = this.load();
    const connection = Object.values(state.connections)
      .filter((c) => c.coreId === coreId)
      .at(-1);
    if (!connection) return "unknown";
    if (connection.disconnectedAt) return "pending";
    const run = Object.values(state.reconciliations)
      .filter((r) => r.connectionEpoch === connection.id)
      .at(-1);
    return run &&
      run.terminalResynced &&
      run.documentRefetched &&
      run.documentVersion !== null &&
      run.coverage === "complete" &&
      run.freshness === "fresh" &&
      run.gap === null
      ? "reconciled"
      : "pending";
  }
}
