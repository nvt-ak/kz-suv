import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { verifySafeRestart } from './recovery.js';

export interface StartOptions {
  readonly context: Context;
  readonly recoveryFile?: string;
  readonly automaticRestart?: boolean;
  /** Test seam: injected child entrypoint instead of this CLI. */
  readonly entrypoint?: string;
  /** Test seam: process start-time lookup. Defaults to `ps`. */
  readonly lookup?: StartTimeLookupFn;
}

export type StartResult =
  | { readonly kind: 'started'; readonly state: DaemonState | null; readonly pid: number }
  | { readonly kind: 'already_running'; readonly state: DaemonState | null; readonly pid: number }
  /** Proven-dead lock left behind. KZ-05 never unlinks it in-band. */
  | { readonly kind: 'stale_lock'; readonly pid: number; readonly message: string }
  /** Live owner whose identity cannot be read: not reclaimable, not startable. */
  | { readonly kind: 'ownership_unverified'; readonly pid: number; readonly message: string }
  | { readonly kind: 'prior_disposition_required'; readonly message: string }
  | { readonly kind: 'timeout'; readonly pid: number; readonly message: string }
  | { readonly kind: 'child_failed'; readonly code: number | null; readonly message: string };

const READY_POLL_MS = 25;

const MANUAL_STALE_GUIDANCE =
  'no runtime was started; inspect the process, then delete the lock file manually if the owner is confirmed dead';

/**
 * Starts a daemon for this data directory.
 *
 * Reclaim of a stale lock is deliberately absent: a check-then-unlink is a race
 * against a concurrent start that has just acquired the same path, and KZ-05 has
 * no proven serialization primitive spanning cleanup and acquisition. A stale
 * lock is therefore reported for manual intervention, never removed here.
 */
export async function startProcess(options: StartOptions): Promise<StartResult> {
  const { context } = options;
  const { config, paths } = context;
  const lookup = options.lookup ?? psStartTimeLookup;

  const existing = readLock(paths.lock, lookup);
  if (existing.kind === 'held') {
    const state = readState(paths.state);
    return {
      kind: 'already_running',
      state: state.kind === 'valid' && stateMatchesOwner(state.state, existing.record) ? state.state : null,
      pid: existing.record.pid,
    };
  }
  if (existing.kind === 'unverified') {
    return {
      kind: 'ownership_unverified',
      pid: existing.record.pid,
      message:
        `lock owner pid ${existing.record.pid} is alive but unverifiable (${existing.reason}); ` +
        'refusing to start a second runtime',
    };
  }
  if (existing.kind === 'corrupt') {
    return { kind: 'stale_lock', pid: 0, message: `corrupt lock file: ${existing.reason}; ${MANUAL_STALE_GUIDANCE}` };
  }
  if (existing.kind === 'stale') {
    return {
      kind: 'stale_lock',
      pid: existing.record.pid,
      message: `stale lock from pid ${existing.record.pid} (${existing.reason}); ${MANUAL_STALE_GUIDANCE}`,
    };
  }

  if (options.automaticRestart && existsSync(paths.db)) {
    try {
      verifySafeRestart(context, false); // Diagnostic only; child repeats under its exclusive lock.
    } catch (error) {
      return { kind: 'prior_disposition_required', message: (error as Error).message };
    }
  }

  // Diagnostic only: the child still enforces the generation and disposition under its own lock.
  if (!options.recoveryFile && !options.automaticRestart && existsSync(paths.db)) {
    const db = new DatabaseSync(paths.db, { readOnly: true });
    try {
      const owner = db.prepare('SELECT generation FROM daemon_ownership WHERE singleton=1 AND owner_identity<>\'\'')
        .get() as { generation: number } | undefined;
      if (owner) return { kind: 'prior_disposition_required', message:
        `daemon ownership generation ${owner.generation} is retained; ordinary start/restart cannot reclaim it. ` +
        'Reconcile the prior daemon, command, resources and App/Core pane, then use the authorized recover command; do not edit the database or retry dispatch.' };
    } catch (error) {
      if (!(error instanceof Error && /no such table/.test(error.message))) throw error;
    } finally { db.close(); }
  }
  const entry = options.entrypoint ?? fileURLToPath(new URL('../cli.js', import.meta.url));
  const args = [
    entry,
    '__daemon',
    '--data-dir',
    config.dataDir,
    '--config',
    config.configFile,
    '--log-level',
    config.logging.level,
    '--log-file',
    config.logging.file,
    '--heartbeat-ms',
    String(config.lifecycle.heartbeatIntervalMs),
    '--web-port',
    String(config.web.port),
    ...(options.recoveryFile ? ['--recovery-file', options.recoveryFile] : []),
    ...(options.automaticRestart ? ['--automatic-restart'] : []),
  ];

  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: 'ignore',
    cwd: path.dirname(entry),
  });
  child.unref();
  const pid = child.pid;
  if (pid === undefined) return { kind: 'child_failed', code: null, message: 'spawn returned no pid' };

  const exited: { code: number | null } = { code: -1 };
  let hasExited = false;
  child.once('exit', (code) => {
    hasExited = true;
    exited.code = code;
  });

  const deadline = Date.now() + config.lifecycle.startTimeoutMs;
  while (Date.now() < deadline) {
    const state = readState(paths.state);
    if (state.kind === 'valid' && state.state.daemon.phase === 'ready' && state.state.daemon.pid === pid) {
      // A ready state file alone is not proof of ownership. The spawned child
      // must also currently hold the lock, and that lock record must match the
      // state's pid, start time and boot id generation. Same admissibility rule
      // as `status`; without it a live child that lost or never took the lock
      // (or a foreign generation's ready file) would be published as started.
      const lock = readLock(paths.lock, lookup);
      if (lock.kind !== 'held') {
        return {
          kind: 'ownership_unverified',
          pid,
          message:
            `child pid ${pid} reported ready but the current lock is ${lock.kind}; ` +
            'refusing to report the runtime as started',
        };
      }
      if (lock.record.pid !== pid || !stateMatchesOwner(state.state, lock.record)) {
        const mismatches = ownerMismatches(state.state, lock.record);
        if (lock.record.pid !== pid) mismatches.unshift(`lock pid ${lock.record.pid} != child pid ${pid}`);
        return {
          kind: 'ownership_unverified',
          pid,
          message:
            `child pid ${pid} reported ready but the current lock belongs to a different generation ` +
            `(${mismatches.join(', ')}); refusing to report the runtime as started`,
        };
      }
      const identity: ProcessIdentity = { pid: lock.record.pid, startedAt: lock.record.startedAt };
      if (verifyIdentity(identity, lookup) === 'owned') return { kind: 'started', state: state.state, pid };
      return { kind: 'child_failed', code: null, message: 'state file names a process that is not running' };
    }
    if (hasExited) {
      const lock = readLock(paths.lock, lookup);
      if (lock.kind === 'held') {
        const lockState = readState(paths.state);
        return {
          kind: 'already_running',
          state: lockState.kind === 'valid' && stateMatchesOwner(lockState.state, lock.record) ? lockState.state : null,
          pid: lock.record.pid,
        };
      }
      if (lock.kind === 'unverified') {
        return {
          kind: 'ownership_unverified',
          pid: lock.record.pid,
          message: `lock owner pid ${lock.record.pid} is alive but unverifiable; refusing to start`,
        };
      }
      return { kind: 'child_failed', code: exited.code, message: 'daemon exited before reporting ready' };
    }
    await new Promise<void>((resolve) => setTimeout(resolve, READY_POLL_MS));
  }
  return {
    kind: 'timeout',
    pid,
    message: `daemon did not report ready within ${config.lifecycle.startTimeoutMs}ms`,
  };
}

export function exitCodeForStart(result: StartResult): number {
  switch (result.kind) {
    case 'started':
      return EXIT.ok;
    case 'already_running':
      return EXIT.alreadyRunning;
    case 'stale_lock':
      return EXIT.stale;
    case 'ownership_unverified':
    case 'prior_disposition_required':
      return EXIT.refused;
    case 'timeout':
      return EXIT.timeout;
    case 'child_failed':
      return EXIT.error;
  }
}
