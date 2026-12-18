/** Exit codes are part of the CLI contract; keep stable and documented. */
export const EXIT = {
  ok: 0,
  error: 1,
  config: 2,
  alreadyRunning: 3,
  notRunning: 4,
  stale: 5,
  refused: 6,
  nodeMismatch: 7,
  timeout: 8,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** Invalid configuration or configuration source. Never carries secret values. */
export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/** Another process owns the resource this command must mutate. */
export class OwnershipError extends Error {
  /** How the blocking ownership record was classified. */
  readonly inspectionKind: 'held' | 'unverified' | 'stale' | 'corrupt' | 'absent';

  constructor(message: string, inspectionKind: 'held' | 'unverified' | 'stale' | 'corrupt' | 'absent') {
    super(message);
    this.name = 'OwnershipError';
    this.inspectionKind = inspectionKind;
  }
}
