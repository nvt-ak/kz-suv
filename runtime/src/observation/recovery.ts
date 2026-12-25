import type { ProcessIdentity } from "../lifecycle/identity.js";
import type { CanonicalRegistry } from "../persistence/canonical.js";
import { CoreReadConnection } from "./core.js";
import {
  HerdrObserver,
  type MachineObservation,
  type MachineTarget,
} from "./herdr.js";
import { verifyLocalProcess } from "./process.js";

export type SessionRecoveryRoute =
  | "keep-new-shell"
  | "planned-core-restart"
  | "osc-7577"
  | "provider-native";

const routeEvidence: Record<SessionRecoveryRoute, string> = {
  "keep-new-shell":
    "A retained terminal record does not identify the current shell or worker",
  "planned-core-restart":
    "A connection epoch does not identify a Core lifetime or its surviving PTYs",
  "osc-7577":
    "No verified conditional restart outcome is available from the read contract",
  "provider-native":
    "No provider-native session, resume capability, or run binding was observed",
};

const reconnectDelays = [50, 150, 500] as const;

export interface TransportRecoverySnapshot {
  state:
    | "disconnected"
    | "reconnecting"
    | "manual_required"
    | "healthy"
    | "reconciling"
    | "degraded";
  confidence: "limited" | "unknown";
  evidence: string[];
  issue: string | null;
  observation: MachineObservation | null;
  previousEpoch: string | null;
}

const OBSERVATION_STALE_MS = 30_000;

/** Reports the least healthy source; one healthy observer never hides another. */
export function observationCoverage(
  sources: readonly Pick<TransportRecoverySnapshot, "observation">[],
  now: number,
) {
  if (!sources.length)
    return { topology: "unavailable", freshness: "unknown" } as const;
  const topology =
    sources
      .map(({ observation }) =>
        !observation
          ? "unavailable"
          : observation.topologyHealth === "healthy" &&
              observation.reconciliation !== "reconciled"
            ? "partial"
            : observation.topologyHealth,
      )
      .find((state) => state !== "healthy") ?? "healthy";
  const times = sources.map(({ observation }) => observation?.lastObservedAt);
  const freshness = times.some((time) => !time)
    ? "unknown"
    : times.some((time) => now - Date.parse(time!) > OBSERVATION_STALE_MS)
      ? "stale"
      : "fresh";
  return { topology, freshness } as const;
}

/** One explicitly bound, read-only observer. Never starts a shell, reattaches output or contacts a provider. */
export class TransportRecovery {
  private observer: HerdrObserver | undefined;
  private inFlight: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private remaining = 0;
  private closed = false;
  private expectedCore: string | undefined;
  private lastIssue: string | null = null;
  private historical: {
    epoch: string;
    coreId: string;
    addresses: Set<string>;
  } | null = null;
  private readonly target: MachineTarget;

  constructor(
    private readonly endpoint: string,
    target: MachineTarget,
    private readonly registry: CanonicalRegistry,
    private readonly onClose: () => void,
  ) {
    if (
      !endpoint.startsWith("/") ||
      !target.machineId.trim() ||
      !target.evidence.some((e) => e.trim())
    )
      throw new Error(
        "Explicit endpoint and machine binding evidence required",
      );
    this.target = { ...target, evidence: [...target.evidence] };
  }

  private scheduleReconnect(): void {
    if (
      this.closed ||
      this.timer ||
      this.inFlight ||
      this.remaining === 0 ||
      !this.expectedCore
    )
      return;
    const delay = reconnectDelays[reconnectDelays.length - this.remaining--]!;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.refresh().catch(() => {});
    }, delay);
    this.timer.unref();
  }

  /** Explicit local refresh also starts a new bounded read-reconnect budget. */
  reconcile(): Promise<void> {
    if (this.closed)
      return Promise.reject(new Error("Recovery observer closed"));
    clearTimeout(this.timer);
    this.timer = undefined;
    this.remaining = reconnectDelays.length;
    return this.refresh();
  }

  private refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    this.lastIssue = null;
    this.inFlight = this.read()
      .catch((error: unknown) => {
        this.lastIssue =
          error instanceof Error ? error.message : "Recovery read failed";
        throw error;
      })
      .finally(() => {
        this.inFlight = undefined;
        if (!this.observer?.status().connected) this.scheduleReconnect();
      });
    return this.inFlight;
  }

  private async read(): Promise<void> {
    if (this.observer?.status().connected) {
      await this.observer.refresh();
      return;
    }
    const previous = this.observer?.terminalInventory();
    if (previous) this.historical = previous;
    this.observer?.close();
    const observer = new HerdrObserver(
      new CoreReadConnection(this.endpoint),
      this.registry,
      this.target,
      undefined,
      () => this.scheduleReconnect(),
      this.expectedCore,
    );
    this.observer = observer;
    await observer.start();
    const status = observer.status();
    // Only renew the automatic reconnect budget after an actual terminal resync.
    if (status.connected && status.coreExternalId) {
      this.expectedCore = status.coreExternalId;
      if (status.terminalHealth === "healthy")
        this.remaining = reconnectDelays.length;
    }
  }

  snapshot(): TransportRecoverySnapshot {
    const status = this.observer?.status();
    const state = this.closed
      ? "disconnected"
      : !status?.connected
        ? this.inFlight || this.timer
          ? "reconnecting"
          : this.lastIssue
            ? "manual_required"
            : "disconnected"
        : status.reconciliation === "reconciled"
          ? "healthy"
          : this.inFlight
            ? "reconciling"
            : "degraded";
    return {
      state,
      confidence: status?.connected ? "limited" : "unknown",
      evidence: [...this.target.evidence],
      issue: this.lastIssue,
      observation: this.observer?.status().epoch
        ? this.observer.snapshot()
        : null,
      previousEpoch: this.historical?.epoch ?? null,
    } as const;
  }

  session(
    address: string,
    route: SessionRecoveryRoute,
    explicitLocalProcess?: ProcessIdentity,
  ) {
    const record = this.observer?.terminalRecord(address) ?? "unknown";
    const recordContinuity =
      record !== "unknown" &&
      this.historical?.coreId === this.observer?.status().coreId &&
      this.historical?.addresses.has(address)
        ? "same-core-address-observed"
        : "unknown";
    return {
      route,
      state: record === "live" ? "session_recovery" : "manual_required",
      routeEvidence: routeEvidence[route],
      terminal: {
        record,
        recordContinuity,
        identity: "unknown",
        confidence: record === "unknown" ? "unknown" : "limited",
        evidence:
          record === "unknown"
            ? []
            : ["Core terminal snapshot record; no verified incarnation"],
      },
      process: explicitLocalProcess
        ? verifyLocalProcess(explicitLocalProcess)
        : null,
      provider: {
        state: "manual_required",
        confidence: "unknown",
        evidence: [routeEvidence["provider-native"]],
      },
      createReplacement: false,
    } as const;
  }

  /** Current local mapping only. A successful mapping is not a recovered incarnation or a provider run. */
  targetDenial(
    machine: string,
    core: string,
    terminal: string,
  ): string | undefined {
    const status = this.observer?.status();
    if (
      this.closed ||
      !status?.connected ||
      this.target.machineId !== machine ||
      status.coreExternalId !== core
    )
      return "Recovery transport is disconnected or target binding changed";
    if (
      status.topologyHealth !== "healthy" ||
      status.reconciliation !== "reconciled"
    )
      return "Recovery topology/document is not reconciled";
    if (
      status.terminalHealth !== "healthy" ||
      !this.observer?.terminalMapped(terminal)
    )
      return "Recovery terminal mapping is not current";
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.observer?.close();
    this.onClose();
  }
}
