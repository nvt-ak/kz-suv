import { setTimeout as delay } from 'node:timers/promises';
import type { Context } from '../config/load.js';
import { EXIT } from '../errors.js';
import {
  psStartTimeLookup,
  verifyIdentity,
  type ProcessIdentity,
  type StartTimeLookupFn,
} from './identity.js';
import { readLock } from './lock.js';
import { ownerMismatches, readState, stateMatchesOwner, type DaemonState } from './state.js';

export interface StopOptions {
  readonly context: Context;
  /** Test seam: signal sender. Defaults to `process.kill`. */
  readonly signal?: (pid: number, signal: NodeJS.Signals) => void;
  /** Test seam: process start-time lookup. Defaults to `ps`. */
  readonly lookup?: StartTimeLookupFn;
  readonly pollMs?: number;
}

export type StopResult =
  | { readonly kind: 'stopped'; readonly pid: number }
  | { readonly kind: 'not_running' }
  | { readonly kind: 'refused'; readonly message: string }
  | { readonly kind: 'timeout'; readonly pid: number; readonly message: string };

function defaultSignal(pid: number, signal: NodeJS.Signals): void {
  process.kill(pid, signal);
}

/**
 * Stops only the runtime this data directory owns. Ownership is re-verified
 * against the recorded (pid, start time) pair immediately before signalling, so a
 * recycled pid is never signalled and a foreign process is never touched.
 *
 * An owner whose identity cannot be read is `unverified`, not dead: `stop`
 * refuses instead of signalling or reporting it as gone.
 */
export async function stopProcess(options: StopOptions): Promise<StopResult> {
  const { context } = options;
  const { config, paths } = context;
  const send = options.signal ?? defaultSignal;
  const lookup = options.lookup ?? psStartTimeLookup;
  const pollMs = options.pollMs ?? 25;

  const lock = readLock(paths.lock, lookup);
  if (lock.kind === 'absent') {
    const state = readState(paths.state);
    if (state.kind === 'valid') {
      return {
        kind: 'refused',
        message: `lock is absent but state names pid ${state.state.daemon.pid}; refusing to signal an unowned process`,
      };
    }
    return { kind: 'not_running' };
  }
  if (lock.kind === 'corrupt') {
    return { kind: 'refused', message: `corrupt lock file: ${lock.reason}` };
  }
  if (lock.kind === 'unverified') {
    return {
      kind: 'refused',
      message: `lock owner pid ${lock.record.pid} is alive but unverifiable (${lock.reason}); refusing to signal`,
    };
  }
  if (lock.kind === 'stale') {
    return { kind: 'not_running' };
  }

  const record = lock.record;
  const identity: ProcessIdentity = { pid: record.pid, startedAt: record.startedAt };
  if (record.pid === process.pid) {
    return { kind: 'refused', message: 'refusing to stop the current process' };
  }
  const verdict = verifyIdentity(identity, lookup);
  if (verdict !== 'owned') {
    return {
      kind: 'refused',
      message: `lock owner pid ${record.pid} is ${verdict}; not signalling`,
    };
  }

  try {
    send(record.pid, 'SIGTERM');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return { kind: 'not_running' };
    return { kind: 'refused', message: `cannot signal pid ${record.pid}: ${code ?? String(error)}` };
  }

  const deadline = Date.now() + config.lifecycle.stopTimeoutMs;
  while (Date.now() < deadline) {
    if (verifyIdentity(identity, lookup) === 'gone') return { kind: 'stopped', pid: record.pid };
    await delay(pollMs);
  }
  return {
    kind: 'timeout',
    pid: record.pid,
    message: `pid ${record.pid} did not exit within ${config.lifecycle.stopTimeoutMs}ms; not escalating to SIGKILL`,
  };
}

export function exitCodeForStop(result: StopResult): number {
  switch (result.kind) {
    case 'stopped':
      return EXIT.ok;
    case 'not_running':
      return EXIT.notRunning;
    case 'refused':
      return EXIT.refused;
    case 'timeout':
      return EXIT.timeout;
  }
}

export interface StatusReport {
  readonly dataDir: string;
  /**
   * Process lifecycle only. `ready` never implies dispatch readiness, and is
   * only ever reported when the state file provably belongs to the lock owner.
   */
  readonly process: 'not_started' | 'starting' | 'ready' | 'stopping' | 'unresponsive' | 'unknown';
  readonly pid: number | null;
  readonly ownedByThisDataDir: boolean;
  readonly heartbeatAgeMs: number | null;
  readonly capabilities: DaemonState['capabilities'] | null;
  readonly notes: readonly string[];
  readonly state: DaemonState | null;
}

export function readStatus(context: Context, lookup: StartTimeLookupFn = psStartTimeLookup): StatusReport {
  const { config, paths } = context;
  const notes: string[] = [];
  const lock = readLock(paths.lock, lookup);
  const stateRead = readState(paths.state);
  const state = stateRead.kind === 'valid' ? stateRead.state : null;

  if (stateRead.kind === 'corrupt') notes.push(`state file unreadable: ${stateRead.reason}`);

  if (lock.kind === 'absent') {
    if (state !== null) notes.push('state file present without an ownership lock; treating as not running');
    return {
      dataDir: config.dataDir,
      process: 'not_started',
      pid: null,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }
  if (lock.kind === 'corrupt') {
    notes.push(`lock file corrupt: ${lock.reason}`);
    return {
      dataDir: config.dataDir,
      process: 'unknown',
      pid: null,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }
  if (lock.kind === 'unverified') {
    notes.push(`lock owner pid ${lock.record.pid} is alive but unverifiable: ${lock.reason}`);
    return {
      dataDir: config.dataDir,
      process: 'unknown',
      pid: lock.record.pid,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }
  if (lock.kind === 'stale') {
    notes.push(`stale lock from pid ${lock.record.pid}: ${lock.reason}`);
    notes.push('remove the lock file manually only after confirming no runtime is running');
    return {
      dataDir: config.dataDir,
      process: 'not_started',
      pid: lock.record.pid,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }

  const record = lock.record;
  const identity: ProcessIdentity = { pid: record.pid, startedAt: record.startedAt };
  const verdict = verifyIdentity(identity, lookup);

  if (verdict === 'unknown') {
    notes.push(`lock owner pid ${record.pid} is alive but its identity could not be re-read`);
    return {
      dataDir: config.dataDir,
      process: 'unknown',
      pid: record.pid,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }
  if (verdict === 'pid_reused') {
    notes.push(`lock pid ${record.pid} was reused by a different process; ownership is not verified`);
    return {
      dataDir: config.dataDir,
      process: 'unknown',
      pid: null,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }
  if (verdict === 'gone') {
    notes.push(`lock owner pid ${record.pid} is not running`);
    return {
      dataDir: config.dataDir,
      process: 'unresponsive',
      pid: record.pid,
      ownedByThisDataDir: false,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }

  // Ownership is proven. From here the state file is admissible only if it
  // describes this exact owner generation.
  if (state === null) {
    notes.push('owner process is running but has not published state yet');
    return {
      dataDir: config.dataDir,
      process: 'starting',
      pid: record.pid,
      ownedByThisDataDir: true,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }
  if (!stateMatchesOwner(state, record)) {
    const mismatches = ownerMismatches(state, record);
    notes.push(`state file belongs to a different owner (${mismatches.join(', ')}); ignoring its phase and capabilities`);
    return {
      dataDir: config.dataDir,
      process: 'unknown',
      pid: record.pid,
      ownedByThisDataDir: true,
      heartbeatAgeMs: null,
      capabilities: null,
      notes,
      state: null,
    };
  }

  const heartbeatAt = Date.parse(state.heartbeat.at);
  const heartbeatAgeMs = Number.isNaN(heartbeatAt) ? null : Math.max(0, Date.now() - heartbeatAt);
  const heartbeatFresh =
    heartbeatAgeMs !== null && heartbeatAgeMs <= Math.max(config.lifecycle.heartbeatIntervalMs * 3, 1_000);
  if (!heartbeatFresh) notes.push('heartbeat is stale; process may be wedged');

  return {
    dataDir: config.dataDir,
    process: heartbeatFresh ? state.daemon.phase : 'unresponsive',
    pid: record.pid,
    ownedByThisDataDir: true,
    heartbeatAgeMs,
    capabilities: state.capabilities,
    notes,
    state,
  };
}
