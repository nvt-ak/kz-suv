import { homedir } from 'node:os';
import path from 'node:path';

/** Expands a leading `~` only. No other shell expansion is performed. */
export function expandHome(value: string, home: string = homedir()): string {
  if (value === '~') return home;
  if (value.startsWith('~/')) return path.join(home, value.slice(2));
  return value;
}

export interface RuntimePaths {
  readonly dataDir: string;
  readonly db: string;
  readonly logsDir: string;
  readonly logFile: string;
  readonly artifactsDir: string;
  readonly snapshotsDir: string;
  readonly runtimeDir: string;
  readonly socket: string;
  readonly state: string;
  readonly lock: string;
}

/**
 * Layout from plan §7: one data root holding db, logs, artifacts, snapshots and a
 * permission-restricted runtime directory with the control socket.
 */
export function resolvePaths(dataDir: string, logFileOverride?: string): RuntimePaths {
  const root = path.resolve(dataDir);
  const runtimeDir = path.join(root, 'runtime');
  const logsDir = path.join(root, 'logs');
  return {
    dataDir: root,
    db: path.join(root, 'kz-suv.db'),
    logsDir,
    logFile: logFileOverride ? path.resolve(logFileOverride) : path.join(logsDir, 'daemon.log'),
    artifactsDir: path.join(root, 'artifacts'),
    snapshotsDir: path.join(root, 'snapshots'),
    runtimeDir,
    socket: path.join(runtimeDir, 'daemon.sock'),
    state: path.join(runtimeDir, 'daemon.state.json'),
    lock: path.join(runtimeDir, 'daemon.lock'),
  };
}

export function defaultDataDir(home: string = homedir()): string {
  return path.join(home, '.local', 'share', 'kz-suv');
}
