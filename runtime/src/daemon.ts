import { hostname } from "node:os";
import type { Context } from "./config/load.js";
import { ensureDataLayout } from "./config/dirs.js";
import { OwnershipError } from "./errors.js";
import {
  acquireLock,
  ownsLock,
  releaseLock,
  type LockRecord,
} from "./lifecycle/lock.js";
import { ownIdentity } from "./lifecycle/identity.js";
import { verifyRecovery, verifySafeRestart } from "./lifecycle/recovery.js";
import {
  STATE_SCHEMA_VERSION,
  removeState,
  writeState,
  type DaemonPhase,
  type DaemonState,
} from "./lifecycle/state.js";
import { createLogger, type RuntimeLogger } from "./logging/logger.js";
import { Journal } from "./persistence/journal.js";
import { Gateway } from "./ipc/gateway.js";
import { WebGateway } from "./web/gateway.js";
import { OmpProvisioner } from "./provider/omp-provisioner.js";
import type { DaemonFence } from "./persistence/ownership.js";
import {
  OmpBridge,
  type OmpNativeChannel,
  type OmpTarget,
} from "./provider/omp.js";
import type { Socket } from "node:net";
import {
  launchOwnedOmp,
  UnboundOmpLaunchError,
  type HerdrControl,
  type OwnedOmpLaunch,
} from "./provider/omp-herdr.js";
import type { DispatchInstruction, NativeIdentity } from "./provider/omp-native.js";
import type { CommandContract } from "./persistence/commands.js";
import type {
  DispatchFence,
  PriorDisposition,
} from "./persistence/ownership.js";
import type { Readable, Writable } from "node:stream";
import type { TransportRecovery } from "./observation/recovery.js";

export const RUNTIME_VERSION = "0.1.0";

export interface DaemonStopResult {
  readonly reason: string;
  readonly failed: boolean;
}

export interface DaemonHandle {
  readonly ready: Promise<DaemonState>;
  /** Settles after every shutdown path, including internal persistence failures. */
  readonly stopped: Promise<DaemonStopResult>;
  shutdown(reason: string): Promise<void>;
  /** Internal owned-process boundary, deliberately not exposed on the local IPC gateway. */
  attachOmp(target: OmpTarget, output: Readable, input: Writable): OmpBridge;
  /** Internal only; never opened by daemon startup or the public IPC gateway. */
  attachNativeOmp(
    target: OmpTarget,
    socket: Socket,
    channel: OmpNativeChannel,
  ): OmpBridge;
  /** Internal trusted coordinator route; requires provisioned identity, grant and dispatch fence. */
  launchOmp(options: {
    control: HerdrControl;
    sourceTerminal: string;
    cwd: string;
    ompBinary: string;
    extension: string;
    model: string;
    target(binding: {
      pane: string;
      terminal: string;
      incarnation: string;
      identity: NativeIdentity;
    }): OmpTarget;
  }): Promise<OwnedOmpLaunch>;
  /** Reconciliation must be established by the caller; never inferred from startup. */
  enableOmpDispatch(reconciliation: string): void;
  acquireOmpCoordinator(
    room: string,
    coordinator: string,
    prior?: PriorDisposition,
  ): DispatchFence;
  dispatchOmp(
    binding: OwnedOmpLaunch,
    fence: DispatchFence,
    command: Omit<CommandContract, "payloadHash">,
    text: string,
    instructions?: readonly DispatchInstruction[],
  ): string;
}

export interface DaemonOptions {
  readonly context: Context;
  readonly recoveryFile?: string;
  readonly automaticRestart?: boolean;
  readonly logger?: RuntimeLogger;
  /** Injected loggers remain caller-owned unless transferred after lock acquisition. */
  readonly loggerOwnership?: "caller" | "daemon";
  /** Test seam: called once state is durable and phase is `ready`. */
  readonly onReady?: (state: DaemonState) => void;
}

function bootId(): string {
  return `${hostname()}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Runs the daemon in the current process. Throws `OwnershipError`-style results
 * via the returned promise when another owner holds the lock: the caller decides
 * the exit code, this function never signals the existing owner.
 */
export function startDaemon(options: DaemonOptions): DaemonHandle {
  const { context } = options;
  const { config, paths } = context;
  ensureDataLayout([
    paths.dataDir,
    paths.logsDir,
    paths.artifactsDir,
    paths.snapshotsDir,
    paths.runtimeDir,
  ]);

  const createdLogger = options.logger === undefined;
  const logger =
    options.logger ??
    createLogger({
      level: config.logging.level,
      file: paths.logFile,
      redactExtraKeys: config.logging.redactExtraKeys,
      base: { pid: process.pid },
    });

  const identity = ownIdentity();
  if (identity === null) {
    if (createdLogger) void logger.close().catch(() => {});
    throw new Error("cannot determine own process identity");
  }

  const record: LockRecord = {
    schemaVersion: 1,
    pid: identity.pid,
    startedAt: identity.startedAt,
    createdAt: new Date().toISOString(),
    bootId: bootId(),
    version: RUNTIME_VERSION,
  };

  const acquired = acquireLock(paths.lock, record);
  if (!acquired.ok) {
    const inspection = acquired.inspection;
    const detail =
      inspection.kind === "held"
        ? `held by pid ${inspection.record.pid} (${inspection.verdict})`
        : inspection.kind === "unverified"
          ? `pid ${inspection.record.pid} is alive but unverifiable (${inspection.reason})`
          : inspection.kind === "stale"
            ? `stale lock from pid ${inspection.record.pid}`
            : inspection.kind === "corrupt"
              ? `corrupt lock file: ${inspection.reason}`
              : "lock present";
    if (createdLogger) void logger.close().catch(() => {});
    throw new OwnershipError(
      `another runtime owns ${paths.lock}: ${detail}`,
      inspection.kind,
    );
  }

  let journal: Journal | undefined;
  let gateway: Gateway | undefined;
  let webGateway: WebGateway | undefined;
  let daemonFence: DaemonFence | undefined;
  const ompBridges = new Map<string, OmpBridge>();
  let provisioner: OmpProvisioner | undefined;
  let herdrObservation: TransportRecovery | undefined;
  const ompStreams = new WeakSet<Readable | Writable>();
  let heartbeatSeq = 0;
  let phase: DaemonPhase = "starting";
  let shuttingDown = false;
  const ownedOmp = new Set<OwnedOmpLaunch>();
  let unresolvedOwnedOmp = false;
  const unresolvedBindings = new Set<OwnedOmpLaunch>();
  const pendingOmpLaunches = new Set<Promise<void>>();
  let shutdownPromise: Promise<void> | null = null;
  let heartbeatTimer: NodeJS.Timeout | null = null;
  const stopped = Promise.withResolvers<DaemonStopResult>();

  const persist = (nextPhase: DaemonPhase): DaemonState => {
    if (!ownsLock(paths.lock, record))
      throw new Error("daemon lock ownership lost");
    if (journal && daemonFence) journal.ownership.assertDaemon(daemonFence);
    const state: DaemonState = {
      schemaVersion: STATE_SCHEMA_VERSION,
      daemon: {
        pid: identity.pid,
        startedAt: identity.startedAt,
        bootId: record.bootId,
        version: RUNTIME_VERSION,
        nodeVersion: process.version.replace(/^v/, ""),
        dataDir: config.dataDir,
        phase: nextPhase,
      },
      heartbeat: { at: new Date().toISOString(), seq: heartbeatSeq },
      // Service readiness is not authorization to dispatch to any target.
      capabilities: {
        persistence: nextPhase === "ready" && journal ? "ready" : "blocked",
        singleWriterFencing: nextPhase === "ready" && daemonFence ? "ready" : "blocked",
        localIpc: nextPhase === "ready" && gateway ? "ready" : "blocked",
        webGateway: nextPhase === "ready" && webGateway ? "ready" : "blocked",
        ompProvisioning: nextPhase === "ready" && provisioner ? "ready" : "blocked",
        herdrObservation: nextPhase === "ready" && herdrObservation?.snapshot().state === "healthy" ? "ready" : "blocked",
        commandLedger: nextPhase === "ready" && journal?.commands ? "ready" : "blocked",
      },
      updatedAt: new Date().toISOString(),
    };
    writeState(paths.state, state);
    return state;
  };

  const shutdown = (reason: string): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    phase = "stopping";
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    shutdownPromise = (async () => {
      let failed =
        reason === "heartbeat_failed" ||
        reason === "log_sink_failed" ||
        reason === "startup_failed";
      let unresolvedOmp = false;
      try {
        try {
          logger.info(
            { event: "daemon.stopping", reason, pid: identity.pid },
            "daemon stopping",
          );
        } finally {
          try {
            removeState(paths.state, record);
          } finally {
            try {
              try {
                try {
                  await provisioner?.drain();
                  await Promise.all(pendingOmpLaunches);
                  unresolvedOmp = unresolvedOwnedOmp;
                  await gateway?.close();
                  await webGateway?.close();
                  for (const binding of [...ownedOmp]) {
                    try {
                      binding.close();
                    } catch (err) {
                      // The pane may have moved; close() still revokes the local channel and key.
                      failed = true;
                      unresolvedOmp = true;
                      logger.warn(
                        { event: "omp.close_failed", paneId: binding.paneId, terminalId: binding.terminalId, err },
                        "owned OMP pane not closed; daemon ownership retained",
                      );
                    }
                  }
                  ownedOmp.clear();
                  if (unresolvedBindings.size > 0) unresolvedOmp = true;
                  if (unresolvedOmp) failed = true;
                  for (const bridge of ompBridges.values()) bridge.close();
                } finally {
                  // After pane cleanup, so its failures reach the log.
                  if (createdLogger || options.loggerOwnership === "daemon")
                    await logger.close();
                }
              } finally {
                if (journal && daemonFence && !unresolvedOmp)
                  journal.ownership.releaseDaemon(daemonFence);
              }
            } finally {
              journal?.close();
              journal = undefined;
              releaseLock(paths.lock, record);
            }
          }
        }
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        stopped.resolve({ reason, failed });
      }
    })();
    return shutdownPromise;
  };

  void logger.failure.then(() => shutdown("log_sink_failed")).catch(() => {});

  const ready = (async (): Promise<DaemonState> => {
    try {
      await logger.flush();
      if (shuttingDown) throw new Error("daemon startup cancelled by shutdown");
      journal = new Journal({ file: paths.db, busyTimeoutMs: 1000 });
      daemonFence = journal.ownership.acquireDaemon(record.bootId,
        options.recoveryFile ? verifyRecovery(context, options.recoveryFile) : options.automaticRestart ? verifySafeRestart(context) : undefined,
        identity);
      journal.recoverAttempts();
      if (config.herdr) {
        herdrObservation = journal.transportRecovery(config.herdr.endpoint, {
          machineId: config.herdr.machineId,
          appSchema: config.herdr.appSchema,
          evidence: [...config.herdr.evidence],
        });
        try {
          await herdrObservation.reconcile();
        } catch (err) {
          logger.warn({ event: "herdr.observation_failed", err }, "Herdr read-only observation unavailable");
        }
      }
      provisioner = new OmpProvisioner(journal, () => handle);
      gateway = new Gateway(
        paths.socket,
        journal,
        config.ipc,
        (payload, principal) => provisioner!.provision(payload, principal),
      );
      await gateway.start();
      webGateway = await WebGateway.start(journal, paths.runtimeDir, config.web.port);
      if (shuttingDown) throw new Error("daemon startup cancelled by shutdown");
      phase = "ready";
      const state = persist("ready");
      logger.info(
        { event: "daemon.ready", pid: identity.pid, dataDir: config.dataDir },
        "daemon ready",
      );
      await logger.flush();
      if (shuttingDown) throw new Error("daemon startup cancelled by shutdown");
      heartbeatTimer = setInterval(() => {
        if (shuttingDown) return;
        heartbeatSeq += 1;
        try {
          persist(phase);
        } catch (error) {
          logger.error(
            { event: "daemon.heartbeat_failed", err: error },
            "heartbeat write failed",
          );
          void shutdown("heartbeat_failed").catch(() => {});
        }
      }, config.lifecycle.heartbeatIntervalMs);
      options.onReady?.(state);
      return state;
    } catch (error) {
      logger.error({ event: "daemon.start_failed", err: error }, "daemon failed to start");
      try {
        await shutdown("startup_failed");
      } catch {
        /* retain startup failure */
      }
      throw error;
    }
  })();

  function attachOmp(
    target: OmpTarget,
    output: Readable,
    input: Writable,
    native?: OmpNativeChannel,
  ): OmpBridge {
    if (phase !== "ready" || shuttingDown || !journal || !daemonFence)
      throw new Error("Daemon is not ready for OMP attachment");
    const store = journal,
      fence = daemonFence,
      terminal = target.terminalId;
    if (
      ompBridges.has(terminal) ||
      ompStreams.has(output) ||
      ompStreams.has(input)
    )
      throw new Error("OMP target or stream is already attached");
    const bridge = new OmpBridge(
      store,
      target,
      output,
      input,
      () => {
        if (!ownsLock(paths.lock, record))
          throw new Error("Daemon lock ownership lost");
        store.ownership.assertDaemon(fence);
      },
      (error) => {
        ompBridges.delete(terminal);
        ompStreams.delete(output);
        ompStreams.delete(input);
        if (native) input.destroy();
        if (error)
          logger.error(
            { event: "omp.invalidation_failed", err: error },
            "Unable to record OMP invalidation",
          );
      },
      undefined,
      native,
    );
    ompBridges.set(terminal, bridge);
    ompStreams.add(output);
    ompStreams.add(input);
    return bridge;
  }

  const handle: DaemonHandle = {
    ready,
    stopped: stopped.promise,
    shutdown,
    attachOmp,
    attachNativeOmp(target, socket, channel) {
      if (
        socket.connecting ||
        socket.destroyed ||
        !socket.readable ||
        !socket.writable ||
        socket.remoteFamily !== undefined
      )
        throw new Error("Expected a connected local OMP socket");
      return attachOmp(target, socket, socket, channel);
    },
    async launchOmp(options) {
      if (phase !== "ready" || shuttingDown || !journal || !daemonFence)
        throw new Error("Daemon is not ready for OMP launch");
      const pending = Promise.withResolvers<void>();
      pendingOmpLaunches.add(pending.promise);
      try {
        let binding: OwnedOmpLaunch;
        try {
          binding = await launchOwnedOmp({
            ...options,
            daemon: handle,
            registry: journal.canonical,
          });
        } catch (error) {
          if (error instanceof UnboundOmpLaunchError) {
            unresolvedOwnedOmp = true;
            logger.warn(
              { event: "omp.launch_unbound", paneId: error.paneId, terminalId: error.terminalId, err: error },
              "OMP launch unbound; daemon ownership will be retained",
            );
          }
          throw error;
        }
        if (phase !== "ready" || shuttingDown) {
          try {
            binding.close();
          } catch (err) {
            // The pane's disposition is unknown even though its local channel was revoked.
            unresolvedOwnedOmp = true;
            logger.warn(
              { event: "omp.close_failed", paneId: binding.paneId, terminalId: binding.terminalId, err },
              "owned OMP pane not closed; daemon ownership retained",
            );
          }
          throw new Error("Daemon stopped during OMP launch");
        }
        const close = binding.close.bind(binding);
        const owned: OwnedOmpLaunch = {
          ...binding,
          close() {
            try {
              close();
              ownedOmp.delete(owned);
              unresolvedBindings.delete(owned);
            } catch (error) {
              // Revoking the local channel does not prove that the external pane stopped.
              unresolvedBindings.add(owned);
              throw error;
            }
          },
        };
        ownedOmp.add(owned);
        return owned;
      } finally {
        pendingOmpLaunches.delete(pending.promise);
        pending.resolve();
      }
    },
    enableOmpDispatch(reconciliation) {
      if (phase !== "ready" || shuttingDown || !journal || !daemonFence)
        throw new Error("Daemon is not ready for OMP dispatch");
      journal.ownership.enableDispatch(daemonFence, reconciliation);
    },
    acquireOmpCoordinator(room, coordinator, prior) {
      if (phase !== "ready" || shuttingDown || !journal || !daemonFence)
        throw new Error("Daemon is not ready for OMP coordinator");
      return journal.rooms.handover(daemonFence, room, coordinator, prior);
    },
    dispatchOmp(binding, fence, command, text, instructions) {
      if (
        phase !== "ready" ||
        shuttingDown ||
        !journal ||
        !daemonFence ||
        !ownedOmp.has(binding) ||
        ompBridges.get(command.terminalId) !== binding.bridge
      )
        throw new Error("OMP binding is not owned by this daemon");
      journal.ownership.assertDispatch(fence);
      return binding.bridge.dispatch(fence, command, text, instructions);
    },
  };
  return handle;
}
