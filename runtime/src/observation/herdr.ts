import { z } from "zod";
import { CanonicalRegistry, type Evidence } from "../persistence/canonical.js";
import type { Notice, ReadConnection } from "./core.js";

const helloSchema = z.object({
  generation: z.literal(1),
  version: z.string(),
  core: z.object({ id: z.string().min(1) }),
  methods: z.array(z.string()),
  features: z.array(z.string()),
});
const terminalSchema = z
  .object({ address: z.string().min(1), state: z.enum(["live", "finished"]) })
  .passthrough();
const snapshotSchema = z.object({
  seq: z.number().int().nonnegative(),
  terminals: z.array(terminalSchema),
});
const docSchema = z.object({
  version: z.number().int().nonnegative(),
  value: z.unknown(),
});
const eventSchema = z.object({
  seq: z.number().int().nonnegative(),
  type: z.string(),
  terminal: z.string().optional(),
});
const object = z.record(z.string(), z.unknown());
export const APP_SCHEMA = "herdr-app@11ca88ff7f968cf7bb6503b9707893ebb7b53bef";
export interface MachineTarget {
  machineId: string;
  appSchema: string;
  evidence: string[];
}
export interface PaneObservation {
  id: string;
  workspace: string;
  tab: string;
  terminal: string | null;
  content: "terminal" | "non-terminal";
}
export interface MachineObservation {
  machineId: string;
  coreId: string | null;
  /** Core's own identity; joins dispatch records, which use separate local ids. */
  coreExternalId: string | null;
  epoch: string | null;
  generation: number;
  terminalGeneration: number | null;
  terminalSequence: number | null;
  documentGeneration: number | null;
  documentVersion: number | null;
  /** Last subscription snapshot or notice received from Core. */
  lastObservedAt: string | null;
  document: unknown;
  terminals: z.infer<typeof terminalSchema>[];
  panes: PaneObservation[];
  terminalHealth: "unknown" | "healthy" | "stale" | "unavailable";
  topologyHealth:
    | "unknown"
    | "healthy"
    | "stale"
    | "unsupported"
    | "unavailable";
  coverage: "partial";
  reconciliation: "pending" | "reconciled";
  capabilities: Record<
    string,
    { status: "supported" | "unsupported" | "unknown"; evidence: string[] }
  >;
}

/** Decode only the pinned App schema; keep the opaque source document separately. */
export function decodeTopology(
  value: unknown,
  schema: string,
): PaneObservation[] {
  if (schema !== APP_SCHEMA) throw new Error("Unknown App topology schema");
  const result: PaneObservation[] = [];
  if (value === null) return result;
  const ids = new Set<string>();
  const walk = (
    input: unknown,
    workspace: string,
    tab: string,
    depth: number,
  ): void => {
    if (depth > 64 || ids.size >= 10000)
      throw new Error("Topology bound exceeded");
    const node = object.parse(input);
    if (
      node.floating !== undefined &&
      z.array(z.unknown()).parse(node.floating).length > 0
    )
      throw new Error("Floating topology requires App projection evidence");
    if (node.options !== undefined)
      throw new Error(
        "Option-dependent topology requires App projection evidence",
      );
    const id = z.string().min(1).parse(node.id);
    if (ids.has(id)) throw new Error("Ambiguous pane identity");
    ids.add(id);
    if ("content" in node) {
      z.literal("block").parse(node.type);
      const content = object.parse(node.content);
      const terminal =
        typeof content.terminal === "string" && content.terminal.length > 0
          ? content.terminal
          : null;
      if (
        !terminal &&
        !(
          "mod" in content ||
          "tab" in content ||
          "context" in content ||
          "agent" in content
        )
      )
        throw new Error("Unknown block content");
      result.push({
        id,
        workspace,
        tab,
        terminal,
        content: terminal ? "terminal" : "non-terminal",
      });
    } else {
      z.enum(["row", "column", "stack"]).parse(node.type);
      for (const child of z.array(z.unknown()).parse(node.children))
        walk(child, workspace, tab, depth + 1);
    }
  };
  for (const spaceValue of z
    .array(z.unknown())
    .parse(object.parse(value).spaces)) {
    const space = object.parse(spaceValue);
    const workspace = z.string().min(1).parse(space.id);
    for (const tabValue of z.array(z.unknown()).parse(space.tabs)) {
      const tab = object.parse(tabValue);
      walk(tab.root, workspace, z.string().min(1).parse(tab.id), 0);
    }
  }
  return result;
}

/** One explicitly selected machine per connection; no control/write methods exist here. */
export class HerdrObserver {
  private readonly state: MachineObservation;
  private detach: (() => void) | undefined;
  private revision = 0;
  private seq = 0;
  private connected = false;
  private closed = false;
  // Continuity evidence, independent of the currently usable projection.
  private lastAcceptedDocumentVersion: number | null = null;
  private refreshing: Promise<void> | null = null;
  private subscriptionRetry: NodeJS.Timeout | undefined;
  private subscriptionFailures = 0;
  private terminalIds = new Map<string, string>();
  constructor(
    private readonly connection: ReadConnection,
    private readonly registry: CanonicalRegistry,
    private readonly target: MachineTarget,
    private readonly now = () => new Date().toISOString(),
    private readonly onDisconnect?: () => void,
    private readonly expectedCoreExternalId?: string,
  ) {
    if (!target.machineId || !target.evidence.length)
      throw new Error("Machine binding evidence required");
    this.state = {
      machineId: target.machineId,
      coreId: null,
      coreExternalId: null,
      epoch: null,
      generation: 0,
      terminalGeneration: null,
      terminalSequence: null,
      documentGeneration: null,
      documentVersion: null,
      lastObservedAt: null,
      document: null,
      terminals: [],
      panes: [],
      terminalHealth: "unknown",
      topologyHealth: "unknown",
      coverage: "partial",
      reconciliation: "pending",
      capabilities: {},
    };
  }
  snapshot(): MachineObservation {
    return structuredClone(this.state);
  }
  status() {
    return {
      connected: this.connected,
      coreId: this.state.coreId,
      coreExternalId: this.state.coreExternalId,
      epoch: this.state.epoch,
      terminalHealth: this.state.terminalHealth,
      topologyHealth: this.state.topologyHealth,
      reconciliation: this.state.reconciliation,
    };
  }

  terminalRecord(address: string): "live" | "finished" | "unknown" {
    if (!this.connected || this.state.terminalHealth !== "healthy")
      return "unknown";
    return (
      this.state.terminals.find((t) => t.address === address)?.state ??
      "unknown"
    );
  }

  terminalInventory() {
    const { epoch, coreId, terminalGeneration } = this.state;
    if (!epoch || !coreId || terminalGeneration === null) return null;
    return { epoch, coreId, addresses: new Set(this.terminalIds.keys()) };
  }

  terminalMapped(address: string): boolean {
    return (
      this.terminalRecord(address) === "live" &&
      this.state.panes.some(
        (pane) => pane.terminal === address && this.targetGate(pane.id).allowed,
      )
    );
  }
  private evidence(
    source: string,
    coverage: Evidence["coverage"] = "partial",
  ): Evidence {
    const time = this.now();
    return {
      source,
      sourceIdentity: `${this.target.machineId}:${this.state.coreId ?? "unnegotiated"}`,
      observedAt: time,
      lastVerifiedAt: time,
      verificationMethod: "published-read",
      freshness: "fresh",
      coverage,
      gap: null,
      evidence: this.target.evidence,
    };
  }
  async start(): Promise<void> {
    if (this.detach || this.closed)
      throw new Error("Observer already started or closed");
    this.detach = this.connection.listen((n) => this.notice(n));
    try {
      const hello = helloSchema.parse(
        await this.connection.request("hello", {
          generation: 1,
        }),
      );
      if (this.closed) throw new Error("Observer closed");
      if (
        this.expectedCoreExternalId !== undefined &&
        hello.core.id !== this.expectedCoreExternalId
      )
        throw new Error(
          "Selected Core identity changed; explicit rebind required",
        );
      this.state.coreExternalId = hello.core.id;
      for (const method of ["events.subscribe", "doc.get"]) {
        this.state.capabilities[method] = {
          status: hello.methods.includes(method) ? "supported" : "unsupported",
          evidence: [`hello:${hello.version}:${hello.core.id}`],
        };
      }
      if (!hello.methods.includes("events.subscribe"))
        throw new Error("Events subscription unavailable");
      const e = this.evidence("core");
      const machine = this.registry.identify(
        {
          kind: "machine",
          scope: null,
          externalId: this.target.machineId,
          identityEvidence: this.target.evidence,
        },
        e,
      );
      const core = this.registry.identify(
        {
          kind: "core",
          scope: machine.id,
          externalId: hello.core.id,
          identityEvidence: this.target.evidence,
        },
        e,
      );
      this.state.coreId = core.id;
      this.state.epoch = this.registry.connect(core.id, null, e).id;
      this.lastAcceptedDocumentVersion = null;
      this.connected = true;
      await this.refresh();
    } catch (error) {
      this.disconnect();
      this.detach?.();
      this.detach = undefined;
      this.connection.close();
      throw error;
    }
  }
  private notice(notice: Notice): void {
    if (notice.method === "disconnected") {
      const wasConnected = this.connected;
      this.disconnect();
      if (wasConnected) this.onDisconnect?.();
      return;
    }
    if (!["event", "missed", "heartbeat"].includes(notice.method)) return;
    this.state.lastObservedAt = this.now();
    if (notice.method === "heartbeat") {
      const heartbeat = z
        .object({ seq: z.number().int().nonnegative() })
        .safeParse(notice.params);
      if (
        heartbeat.success &&
        this.onDisconnect &&
        this.state.terminalSequence !== null &&
        heartbeat.data.seq < this.seq
      ) {
        this.close();
        this.onDisconnect();
      } else if (!heartbeat.success || heartbeat.data.seq > this.seq) {
        this.invalidate();
      }
      return;
    }
    if (notice.method === "event") {
      const event = eventSchema.safeParse(notice.params);
      if (event.success && event.data.seq <= this.seq) return;
      if (event.success) {
        const contiguous = event.data.seq === this.seq + 1;
        this.seq = event.data.seq;
        // A known terminal's title is display metadata, not topology or
        // liveness. Do not let frequent cosmetic events starve reconciliation.
        // A sequence gap or unknown terminal still requires full resync.
        if (contiguous && event.data.type === "title" && event.data.terminal && this.terminalIds.has(event.data.terminal)) return;
      }
    }
    // Unknown/new event types also invalidate; resubscribe provides the authoritative snapshot.
    this.invalidate();
  }
  private invalidate(): void {
    this.revision++;
    this.state.reconciliation = "pending";
    this.state.terminalHealth = this.state.terminals.length
      ? "stale"
      : "unknown";
    if (this.state.topologyHealth === "healthy")
      this.state.topologyHealth = "stale";
    if (this.state.coreId && this.connected) {
      try {
        this.registry.batch(this.evidence("observer"), () => {
          for (const id of this.terminalIds.values()) {
            const entity = this.registry.entity(id);
            for (const fact of Object.values(
              entity?.facts["terminal-runtime"] ?? {},
            )) {
              this.registry.recordFact(id, "terminal-runtime", {
                ...fact,
                observedAt: this.now(),
                freshness: "stale",
                gap: "event-or-continuity-change",
              });
            }
          }
          const latestMappings = new Map(
            this.registry
              .mappingHistory()
              .filter(
                (m) => m.sourceIdentity === this.evidence("app").sourceIdentity,
              )
              .map((m) => [m.from, m]),
          );
          for (const mapping of [...latestMappings.values()].filter(
            (m) => m.freshness === "fresh",
          )) {
            this.registry.map(mapping.relation, mapping.from, mapping.to, {
              ...this.evidence("app"),
              freshness: "stale",
              gap: "event-or-continuity-change",
            });
          }
        });
      } catch {
        // A failed durable invalidation cannot authorize in-memory consumers.
        this.state.terminalHealth = "unavailable";
        this.state.topologyHealth = "unavailable";
      }
      if (!this.refreshing)
        queueMicrotask(() => {
          if (this.connected) void this.refresh().catch(() => {});
        });
    }
  }
  private disconnect(): void {
    if (!this.connected) return;
    this.invalidate();
    this.connected = false;
    if (this.state.epoch) {
      try {
        this.registry.disconnect(this.state.epoch, this.evidence("core"));
      } catch {
        // Durable history may lag during storage outage; live controls stay closed.
        this.state.terminalHealth = "unavailable";
        this.state.topologyHealth = "unavailable";
      }
    }
  }
  refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    clearTimeout(this.subscriptionRetry);
    this.subscriptionRetry = undefined;
    const revision = this.revision;
    this.refreshing = this.read().finally(() => {
      this.refreshing = null;
      if (this.connected && revision !== this.revision)
        queueMicrotask(() => {
          if (this.connected) void this.refresh().catch(() => {});
        });
    });
    return this.refreshing;
  }
  private async read(): Promise<void> {
    if (!this.connected || !this.state.coreId || !this.state.epoch)
      throw new Error("Observer not connected");
    const revision = this.revision;
    const generation = ++this.state.generation;
    this.state.reconciliation = "pending";
    this.registry.batch(this.evidence("app"), () => {
      const latestMappings = new Map(
        this.registry
          .mappingHistory()
          .filter(
            (m) => m.sourceIdentity === this.evidence("app").sourceIdentity,
          )
          .map((m) => [m.from, m]),
      );
      for (const mapping of [...latestMappings.values()].filter(
        (m) => m.freshness === "fresh",
      )) {
        this.registry.map(mapping.relation, mapping.from, mapping.to, {
          ...this.evidence("app"),
          freshness: "stale",
          gap: "refresh-pending",
        });
      }
    });
    const params = {};
    let terminalsOk = false;
    let documentOk = false;
    // Unfiltered subscription includes terminal and document events; never narrow to docs alone.
    try {
      const snapshot = snapshotSchema.parse(
        await this.connection.request("events.subscribe", params),
      );
      if (revision !== this.revision || !this.connected) return;
      this.state.lastObservedAt = this.now();
      if (
        new Set(snapshot.terminals.map((t) => t.address)).size !==
        snapshot.terminals.length
      )
        throw new Error("Ambiguous terminal inventory");
      if (
        this.onDisconnect &&
        this.state.terminalSequence !== null &&
        snapshot.seq < this.state.terminalSequence
      ) {
        // A sequence regression invalidates the stream, not necessarily the Core lifetime.
        this.close();
        this.onDisconnect();
        return;
      }
      this.terminalIds.clear();
      this.registry.batch(this.evidence("core"), () => {
        for (const terminal of snapshot.terminals) {
          const e = this.evidence("core");
          const entity = this.registry.identify(
            {
              kind: "terminal",
              scope: this.state.coreId,
              externalId: terminal.address,
              identityEvidence: this.target.evidence,
            },
            e,
          );
          this.registry.recordFact(entity.id, "terminal-runtime", {
            ...e,
            value: terminal,
          });
          this.terminalIds.set(terminal.address, entity.id);
        }
      });
      this.seq = snapshot.seq;
      this.state.terminals = snapshot.terminals;
      this.state.terminalGeneration = generation;
      this.state.terminalSequence = snapshot.seq;
      this.state.terminalHealth = "healthy";
      terminalsOk = true;
      this.subscriptionFailures = 0;
    } catch {
      if (this.connected && !this.closed && this.subscriptionFailures < 3) {
        const delay = [50, 150, 500][this.subscriptionFailures++]!;
        this.subscriptionRetry = setTimeout(() => {
          this.subscriptionRetry = undefined;
          if (this.connected && !this.closed)
            void this.refresh().catch(() => {});
        }, delay);
        this.subscriptionRetry.unref();
      }
      this.terminalIds.clear();
      this.state.terminalHealth = "unavailable";
      this.state.topologyHealth =
        this.state.documentGeneration === null ? "unknown" : "stale";
      return;
    }
    if (this.state.capabilities["doc.get"]?.status !== "supported") {
      this.state.topologyHealth = "unsupported";
    } else {
      let reply: unknown;
      let received = false;
      try {
        reply = await this.connection.request("doc.get", {
          name: "herdr-app",
          ...params,
        });
        received = true;
      } catch {
        if (revision !== this.revision || !this.connected) return;
        this.state.topologyHealth =
          this.state.documentGeneration === null ? "unavailable" : "stale";
      }
      if (revision !== this.revision || !this.connected) return;
      const doc = received ? docSchema.safeParse(reply) : null;
      if (
        doc?.success &&
        this.lastAcceptedDocumentVersion !== null &&
        doc.data.version < this.lastAcceptedDocumentVersion
      ) {
        this.state.topologyHealth = "stale";
      } else if (doc)
        try {
          if (!doc.success) throw doc.error;
          const { version, value } = doc.data;
          // Retain opaque source evidence even when its projection is unavailable.
          this.state.document = value;
          const panes = decodeTopology(value, this.target.appSchema);
          const e = this.evidence("app");
          this.registry.batch(e, () => {
            for (const pane of panes) {
              this.registry.identify(
                {
                  kind: "workspace",
                  scope: this.state.coreId,
                  externalId: pane.workspace,
                  identityEvidence: this.target.evidence,
                },
                e,
              );
              this.registry.identify(
                {
                  kind: "tab",
                  scope: this.state.coreId,
                  externalId: pane.tab,
                  identityEvidence: this.target.evidence,
                },
                e,
              );
            }
            for (const pane of panes) {
              const e = this.evidence("app");
              const entity = this.registry.identify(
                {
                  kind: "pane",
                  scope: this.state.coreId,
                  externalId: pane.id,
                  identityEvidence: this.target.evidence,
                },
                e,
              );
              this.registry.map(
                "pane-terminal",
                entity.id,
                pane.terminal
                  ? (this.terminalIds.get(pane.terminal) ?? null)
                  : null,
                e,
              );
            }
          });
          this.lastAcceptedDocumentVersion = version;
          this.state.documentVersion = version;
          this.state.documentGeneration = generation;
          this.state.panes = panes;
          this.state.topologyHealth = "healthy";
          documentOk = true;
        } catch {
          this.state.panes = [];
          this.state.documentVersion = null;
          this.state.documentGeneration = null;
          this.state.topologyHealth =
            this.target.appSchema === APP_SCHEMA
              ? "unavailable"
              : "unsupported";
        }
    }
    if (revision !== this.revision || !this.connected) return;
    this.registry.reconcile(
      {
        coreId: this.state.coreId,
        connectionEpoch: this.state.epoch,
        refreshGeneration: String(generation),
        terminalResynced: terminalsOk,
        documentRefetched: documentOk,
        documentVersion: documentOk ? String(this.state.documentVersion) : null,
      },
      this.evidence("observer"),
    );
    // Independently refreshed sources, never a cross-source atomic claim. Global inventory remains partial.
    this.state.reconciliation =
      terminalsOk && documentOk ? "reconciled" : "pending";
  }
  targetGate(paneId: string): { allowed: boolean; reason: string } {
    const pane = this.state.panes.find((p) => p.id === paneId);
    const allowed =
      this.connected &&
      this.state.reconciliation === "reconciled" &&
      this.state.terminalHealth === "healthy" &&
      this.state.topologyHealth === "healthy" &&
      !!pane?.terminal &&
      this.terminalIds.has(pane.terminal) &&
      this.state.terminals.some(
        (t) => t.address === pane.terminal && t.state === "live",
      );
    return {
      allowed,
      reason: allowed
        ? "observation-ready; separate policy/authority required"
        : "target mapping unresolved or stale",
    };
  }
  projections(): {
    orphans: string[];
    nonTerminal: string[];
    unmapped: string[];
    mappingFresh: boolean;
  } {
    const mapped = new Set(
      this.state.panes.flatMap((p) => (p.terminal ? [p.terminal] : [])),
    );
    return {
      orphans: this.state.terminals
        .filter((t) => !mapped.has(t.address))
        .map((t) => t.address),
      nonTerminal: this.state.panes
        .filter((p) => p.content === "non-terminal")
        .map((p) => p.id),
      unmapped: this.state.panes
        .filter((p) => p.terminal && !this.terminalIds.has(p.terminal))
        .map((p) => p.id),
      mappingFresh: this.state.reconciliation === "reconciled",
    };
  }
  close(): void {
    this.closed = true;
    clearTimeout(this.subscriptionRetry);
    this.subscriptionRetry = undefined;
    this.disconnect();
    this.detach?.();
    this.detach = undefined;
    this.connection.close();
  }
}
