import { z } from 'zod';
import { limitsSchema } from '../ipc/protocol.js';

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Pinned runtime target from plan §2/§14 (.tool-versions: nodejs 24.15.0). */
export const EXPECTED_NODE_VERSION = '24.15.0';

/**
 * Shape accepted from any single layer (file / env / flags). Strict: unknown keys
 * are rejected so a typo cannot silently fall back to a default.
 */
export const inputConfigSchema = z.strictObject({
  dataDir: z.string().min(1).optional(),
  ipc: limitsSchema.partial().optional(),
  web: z.strictObject({ port: z.number().int().min(1).max(65535).optional() }).optional(),
  herdr: z.strictObject({
    endpoint: z.string().min(1),
    machineId: z.string().min(1),
    appSchema: z.string().min(1),
    evidence: z.array(z.string().min(1)).min(1),
  }).optional(),
  logging: z
    .strictObject({
      level: z.enum(LOG_LEVELS).optional(),
      file: z.string().min(1).optional(),
      redactExtraKeys: z.array(z.string().min(1)).optional(),
    })
    .optional(),
  lifecycle: z
    .strictObject({
      heartbeatIntervalMs: z.number().int().min(100).max(60_000).optional(),
      startTimeoutMs: z.number().int().min(100).max(600_000).optional(),
      stopTimeoutMs: z.number().int().min(100).max(600_000).optional(),
    })
    .optional(),
  runtime: z
    .strictObject({
      enforceExactNodeVersion: z.boolean().optional(),
      expectedNodeVersion: z
        .string()
        .regex(/^\d+\.\d+\.\d+$/, 'expectedNodeVersion must be MAJOR.MINOR.PATCH')
        .optional(),
    })
    .optional(),
});

export type InputConfig = z.infer<typeof inputConfigSchema>;

/** Values used when no layer provides them. `logging.file` is derived from paths. */
export const DEFAULT_INPUT: InputConfig = {
  web: { port: 4310 },
  logging: { level: 'info', redactExtraKeys: [] },
  lifecycle: {
    heartbeatIntervalMs: 2_000,
    startTimeoutMs: 10_000,
    stopTimeoutMs: 10_000,
  },
  runtime: {
    enforceExactNodeVersion: true,
    expectedNodeVersion: EXPECTED_NODE_VERSION,
  },
};

export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
    return `${path}: ${issue.message}`;
  });
}

/** Parses a layer and converts a schema failure into `ConfigError`-ready issues. */
export function parseLayer(
  schema: typeof inputConfigSchema,
  value: unknown,
): { ok: true; value: InputConfig } | { ok: false; issues: string[] } {
  const result = schema.safeParse(value);
  if (!result.success) return { ok: false, issues: formatIssues(result.error) };
  return { ok: true, value: result.data };
}
