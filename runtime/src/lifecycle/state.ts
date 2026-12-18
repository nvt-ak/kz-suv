import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';

export const STATE_SCHEMA_VERSION = 1;

export const daemonPhaseSchema = z.enum(['starting', 'ready', 'stopping']);
export type DaemonPhase = z.infer<typeof daemonPhaseSchema>;

/**
 * Capability readiness is explicit and defaults to `not_implemented`. KZ-05 owns
 * the process lifecycle only; it must never report a later milestone's
 * dependency as healthy.
 */
export const capabilityStatusSchema = z.enum(['not_implemented', 'blocked', 'ready']);
export type CapabilityStatus = z.infer<typeof capabilityStatusSchema>;

export const capabilityReportSchema = z.record(z.string(), capabilityStatusSchema);
export type CapabilityReport = z.infer<typeof capabilityReportSchema>;

export const daemonStateSchema = z.strictObject({
  schemaVersion: z.literal(STATE_SCHEMA_VERSION),
  daemon: z.strictObject({
    pid: z.number().int().positive(),
    startedAt: z.string().min(1),
    bootId: z.string().min(1),
    version: z.string().min(1),
    nodeVersion: z.string().min(1),
    dataDir: z.string().min(1),
    phase: daemonPhaseSchema,
  }),
  heartbeat: z.strictObject({
    at: z.string().min(1),
    seq: z.number().int().nonnegative(),
  }),
  capabilities: capabilityReportSchema,
  updatedAt: z.string().min(1),
});

export type DaemonState = z.infer<typeof daemonStateSchema>;

/** The lock-owner generation a state file must describe to be admissible. */
export interface OwnerGeneration {
  readonly pid: number;
  readonly startedAt: string;
  readonly bootId: string;
}

/**
 * Shared admissibility rule for state files (used by `status` and by `start`'s
 * ready gate): a state file is only evidence about *this* data directory's
 * daemon when its pid, process start time and boot id all match the current
 * lock owner. Anything else is a foreign or stale generation and must never
 * supply phase or capabilities.
 */
export function stateMatchesOwner(state: DaemonState, owner: OwnerGeneration): boolean {
  return (
    state.daemon.pid === owner.pid &&
    state.daemon.startedAt === owner.startedAt &&
    state.daemon.bootId === owner.bootId
  );
}

/** Names the differing owner fields for notes/messages. */
export function ownerMismatches(state: DaemonState, owner: OwnerGeneration): string[] {
  const mismatches: string[] = [];
  if (state.daemon.pid !== owner.pid) mismatches.push(`pid ${state.daemon.pid} != ${owner.pid}`);
  if (state.daemon.startedAt !== owner.startedAt) mismatches.push('process start time differs');
  if (state.daemon.bootId !== owner.bootId) mismatches.push(`boot id ${state.daemon.bootId} != ${owner.bootId}`);
  return mismatches;
}

export type StateRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'valid'; readonly state: DaemonState }
  | { readonly kind: 'corrupt'; readonly reason: string };

export function readState(file: string): StateRead {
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
    return { kind: 'corrupt', reason: 'state file is not valid JSON' };
  }
  const result = daemonStateSchema.safeParse(parsed);
  if (!result.success) {
    return {
      kind: 'corrupt',
      reason: result.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; '),
    };
  }
  return { kind: 'valid', state: result.data };
}

/** Atomic write: temp file in the same directory, then rename. */
export function writeState(file: string, state: DaemonState): void {
  const validated = daemonStateSchema.parse(state);
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(validated, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, file);
}

export function removeState(file: string, owner: OwnerGeneration): boolean {
  const current = readState(file);
  if (current.kind !== 'valid' || !stateMatchesOwner(current.state, owner)) return false;
  rmSync(file, { force: true });
  return true;
}

