import { closeSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { z } from 'zod';
import {
  psStartTimeLookup,
  verifyIdentity,
  type ProcessIdentity,
  type StartTimeLookupFn,
} from './identity.js';

export const LOCK_SCHEMA_VERSION = 1;

export const lockRecordSchema = z.strictObject({
  schemaVersion: z.literal(LOCK_SCHEMA_VERSION),
  pid: z.number().int().positive(),
  startedAt: z.string().min(1),
  createdAt: z.string().min(1),
  bootId: z.string().min(1),
  version: z.string().min(1),
});

export type LockRecord = z.infer<typeof lockRecordSchema>;

export type LockInspection =
  | { readonly kind: 'absent' }
  | { readonly kind: 'held'; readonly record: LockRecord; readonly verdict: 'owned' }
  /**
   * The recorded pid is alive but its identity cannot be read. Ownership is
   * unproven: never reclaimable, never signalled, never reported as stale.
   */
  | { readonly kind: 'unverified'; readonly record: LockRecord; readonly reason: string }
  /** The recorded owner is proven dead (no such process, or the pid was reused). */
  | { readonly kind: 'stale'; readonly record: LockRecord; readonly reason: string }
  | { readonly kind: 'corrupt'; readonly reason: string };

export type AcquireResult =
  | { readonly ok: true; readonly record: LockRecord }
  | { readonly ok: false; readonly inspection: LockInspection };

export function readLock(file: string, lookup: StartTimeLookupFn = psStartTimeLookup): LockInspection {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'absent' };
    return { kind: 'corrupt', reason: String((error as NodeJS.ErrnoException).code ?? error) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'corrupt', reason: 'lock file is not valid JSON' };
  }
  const result = lockRecordSchema.safeParse(parsed);
  if (!result.success) {
    return {
      kind: 'corrupt',
      reason: result.error.issues.map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`).join('; '),
    };
  }
  const record = result.data;
  const identity: ProcessIdentity = { pid: record.pid, startedAt: record.startedAt };
  const verdict = verifyIdentity(identity, lookup);
  if (verdict === 'owned') return { kind: 'held', record, verdict };
  if (verdict === 'unknown') {
    return {
      kind: 'unverified',
      record,
      reason: `pid ${record.pid} is alive but its start time could not be read`,
    };
  }
  // A recycled pid is a different process: the recorded owner is proven gone.
  // Never surface it as a live owner and never signal the recycled process.
  if (verdict === 'pid_reused') {
    return { kind: 'stale', record, reason: `pid ${record.pid} was reused by an unrelated process` };
  }
  return { kind: 'stale', record, reason: `owner pid ${record.pid} is no longer running` };
}

/**
 * Exclusive create (O_CREAT|O_EXCL). Returns `ok: false` with the blocking
 * inspection instead of throwing, so callers can distinguish live owner,
 * unverifiable owner, stale lock and corruption — each with different authority
 * implications.
 */
export function acquireLock(file: string, record: LockRecord): AcquireResult {
  const validated = lockRecordSchema.parse(record);
  let fd: number;
  try {
    fd = openSync(file, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return { ok: false, inspection: readLock(file) };
    }
    throw error;
  }
  try {
    writeSync(fd, `${JSON.stringify(validated, null, 2)}\n`);
  } finally {
    closeSync(fd);
  }
  return { ok: true, record: validated };
}

/** Generation comparison without a process lookup; never treats unreadable data as owned. */
export function ownsLock(file: string, owner: LockRecord): boolean {
  try {
    const current = lockRecordSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    return current.pid === owner.pid && current.startedAt === owner.startedAt && current.bootId === owner.bootId;
  } catch {
    return false;
  }
}

export function releaseLock(file: string, owner: LockRecord): boolean {
  if (!ownsLock(file, owner)) return false;
  rmSync(file, { force: true });
  return true;
}

