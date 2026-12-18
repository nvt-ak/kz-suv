import { lstatSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ConfigError } from '../errors.js';

const GROUP_OTHER_BITS = 0o077;

/**
 * Plan §7 requires checking permissions of an *existing* runtime/data path, not
 * only creating new ones. This validates and refuses; it never chmods, so a
 * permissive path is an operator decision surfaced as an error rather than
 * silently tightened (which could break other tools sharing it).
 *
 * Symlinks are refused for the managed leaf path. Ancestors are not inspected:
 * system paths such as `/tmp` and `/var` are legitimate symlinks on macOS.
 */
export function assertSecureDir(dir: string, options: { allowMissing?: boolean } = {}): void {
  let stats;
  try {
    stats = lstatSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      if (options.allowMissing) return;
      throw new ConfigError(`data path is missing: ${dir}`, ['missing']);
    }
    throw new ConfigError(`cannot inspect ${dir}`, [String((error as NodeJS.ErrnoException).code ?? error)]);
  }
  if (stats.isSymbolicLink()) {
    throw new ConfigError(`refusing symlinked data path: ${dir}`, ['symlink']);
  }
  if (!stats.isDirectory()) {
    throw new ConfigError(`data path is not a directory: ${dir}`, ['not a directory']);
  }
  const uid = process.getuid?.();
  if (uid !== undefined && stats.uid !== uid) {
    throw new ConfigError(`data path is not owned by the current user: ${dir}`, [
      `owner uid ${stats.uid} != ${uid}`,
    ]);
  }
  const perms = stats.mode & 0o777;
  if ((perms & GROUP_OTHER_BITS) !== 0) {
    throw new ConfigError(`data path is accessible to group/other: ${dir}`, [
      `mode ${perms.toString(8)} grants group/other access; expected 700`,
    ]);
  }
}

/**
 * Creates missing components. Intermediate directories get 0755 (they are not
 * private state), the managed directory itself gets 0700.
 */
function createMissingPath(dir: string): void {
  const target = path.resolve(dir);
  const missing: string[] = [];
  let current = target;
  while (true) {
    try {
      lstatSync(current);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      missing.push(current);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  for (const component of missing.reverse()) {
    try {
      mkdirSync(component, { mode: component === target ? 0o700 : 0o755 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      // A contender may have created this component since our missing-path scan.
      // Do not traverse a replacement symlink or accept a non-directory.
      const stats = lstatSync(component);
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new ConfigError(`refusing raced non-directory data path: ${component}`, ['not a directory or symlink']);
      }
    }
  }
}

/** Creates the directory if absent, then validates it. Never relaxes a mode. */
export function ensurePrivateDir(dir: string): void {
  createMissingPath(dir);
  assertSecureDir(dir);
}

export function ensureDataLayout(dirs: readonly string[]): void {
  for (const dir of dirs) ensurePrivateDir(dir);
}

/** Read-only variant: validates existing paths, tolerates absent ones. */
export function inspectDataLayout(dirs: readonly string[]): void {
  for (const dir of dirs) assertSecureDir(dir, { allowMissing: true });
}
