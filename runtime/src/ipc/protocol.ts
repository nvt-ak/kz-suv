import { z } from "zod";
import { randomUUID } from "node:crypto";
import { ACTIONS } from "../persistence/policy.js";
import { CHECK_KINDS, TOOL_RISKS } from "../persistence/execution-audit.js";

export const VERSION = 1;
export const limitsSchema = z.strictObject({
  maxFrameBytes: z.number().int().min(1024).max(1048576).default(65536),
  maxQueueBytes: z.number().int().min(1024).max(4194304).default(262144),
  maxClients: z.number().int().min(1).max(128).default(32),
  pageSize: z.number().int().min(1).max(256).default(64),
  heartbeatMs: z.number().int().min(20).max(60000).default(2000),
  timeoutMs: z.number().int().min(100).max(600000).default(10000),
});
export type Limits = z.infer<typeof limitsSchema>;
const id = z.string().min(1).max(128);
export const envelopeSchema = z.strictObject({
  protocolVersion: z.literal(VERSION),
  messageId: id,
  source: z.strictObject({ clientId: id, component: id }),
  timestamp: z.iso.datetime(),
  correlationId: id.nullable(),
  family: z.enum([
    "hello",
    "subscribe",
    "snapshot.request",
    "snapshot.response",
    "event.publish",
    "command.submit",
    "task.provision",
    "task.intake",
    "task.observe",
    "task.continue",
    "task.continue.revoke",
    "task.execution.begin",
    "task.assess",
    "task.rule.override",
    "command.ack",
    "command.result",
    "heartbeat",
    "reconcile.request",
    "policy.stop",
    "policy.stop.query",
    "policy.stop.result",
    "error",
  ]),
  payload: z.unknown(),
});
export type Envelope = z.infer<typeof envelopeSchema>;
export type Source = Envelope["source"];
const statement = z.string().trim().min(1).max(2048);
const observedInstruction = z.strictObject({
  path: statement,
  scope: statement,
  hash: z.string().regex(/^[0-9a-f]{64}$/),
});
/** Labels, bounded paths and keyed hashes only; strict so raw arguments or output cannot ride along. */
export const observedAudit = z.strictObject({
  action: z.enum(["read", "search", "edit", "shell", "other"]),
  effect: z.enum(["none", "write", "unknown"]),
  fingerprint: z.string().regex(/^[0-9a-f]{32}$/),
  targets: z.array(z.strictObject({
    path: z.string().min(1).max(512),
    location: z.enum(["cwd", "repo", "outside"]),
    existed: z.boolean(),
  })).min(1).max(32).optional(),
  targetsTruncated: z.boolean().optional(),
  checks: z.array(z.enum(CHECK_KINDS)).min(1).max(CHECK_KINDS.length).optional(),
  checkScope: z.strictObject({
    path: z.string().min(1).max(512),
    location: z.enum(["cwd", "repo", "outside"]),
  }).optional(),
  conclusive: z.boolean().optional(),
  risks: z.array(z.enum(TOOL_RISKS)).min(1).max(TOOL_RISKS.length).optional(),
  exitCode: z.number().int().min(0).max(255).optional(),
  background: z.boolean().optional(),
});
const observedBase = {
  sessionId: id,
  epoch: id,
  sequence: z.number().int().min(1).safe(),
  observedAt: z.iso.datetime(),
};
const observedUsageFields = z.strictObject({
  input: z.number().int().nonnegative().safe().optional(),
  output: z.number().int().nonnegative().safe().optional(),
  cacheRead: z.number().int().nonnegative().safe().optional(),
  cacheWrite: z.number().int().nonnegative().safe().optional(),
  totalTokens: z.number().int().nonnegative().safe().optional(),
  reasoningTokens: z.number().int().nonnegative().safe().optional(),
  tokensMissing: z.boolean().optional(),
});
const grantScope = z.strictObject({
  id, revision: id, taskId: id, resource: z.string().trim().min(1).max(2048),
  action: z.enum(ACTIONS), candidate: id, planRevision: id,
});
export const payloadSchemas = {
  hello: z.strictObject({
    versions: z.array(z.number().int()).min(1).max(8),
    token: z.string().length(64),
  }),
  subscribe: z.strictObject({ after: z.number().int().nonnegative().safe() }),
  "snapshot.request": z.strictObject({ aggregateId: id }),
  "task.intake": z.strictObject({
    sessionId: id,
    prompt: z.string().trim().min(1).max(32768),
    terminalId: id.optional(),
  }),
  "task.continue": z.strictObject({
    taskId: id, revision: id, sourceSession: id, sourceEpoch: id,
    targetSession: id, targetEpoch: id, evidence: statement,
  }),
  "task.continue.revoke": z.strictObject({ linkId: id }),
  "task.execution.begin": z.strictObject({
    sessionId: id, epoch: id, run: z.number().int().positive().safe(), linkId: id,
  }),
  "task.observe": z.discriminatedUnion("kind", [
    z.strictObject({
      ...observedBase,
      kind: z.literal("session"),
      cwd: statement,
      run: z.number().int().positive().safe().optional(),
      terminalId: id.optional(),
      pid: z.number().int().positive().safe().optional(),
      instructions: z.array(z.strictObject({
        path: statement,
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        scope: statement.optional(),
      })).max(32).optional(),
    }),
    z.strictObject({
      ...observedBase,
      kind: z.literal("tool"),
      toolCallId: id,
      toolName: id,
      startedAt: z.iso.datetime(),
      endedAt: z.iso.datetime(),
      outcome: z.enum(["success", "failure", "uncertain"]),
      run: z.number().int().positive().safe().optional(),
      audit: observedAudit.optional(),
      candidate: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
      instruction: observedInstruction.extend({
        coverage: z.enum(["observed", "partial"]),
      }).optional(),
    }),
    z.strictObject({
      ...observedBase,
      kind: z.literal("usage"),
      sampleId: id,
      usageSequence: z.number().int().nonnegative().safe(),
      run: z.number().int().positive().safe().optional(),
      provider: z.string().trim().min(1).optional(),
      model: z.string().trim().min(1).optional(),
      timestamp: z.number().int().positive().max(8.64e15).optional(),
      responseId: z.string().trim().min(1).optional(),
      costTotal: z.number().positive().max(1e9).optional(),
      usage: observedUsageFields,
    }),
    z.strictObject({
      ...observedBase,
      kind: z.literal("turn_end"),
      run: z.number().int().positive().safe(),
    }),
  ]),
  "task.assess": z.strictObject({
    task: id,
    exposureId: id,
    actionId: id,
    obligation: statement,
    action: statement,
    assessor: z.string().trim().min(1).max(128),
    evidence: statement,
    rationale: statement,
    decision: z.enum(["confirmed", "disputed", "dismissed"]),
    verdict: z.enum(["compliant", "violation", "unresolved", "valid_override"]),
    precedenceExposureId: id.optional(),
    overrideDecisionId: id.optional(),
    supersedes: id.optional(),
  }),
  "task.rule.override": z.strictObject({
    task: id,
    exposureId: id,
    actionId: id,
    obligation: statement,
    rationale: statement,
  }),
  "command.submit": z.strictObject({
    idempotencyKey: id,
    action: z.enum(["record.intent"]),
    intent: z.string().min(1).max(2048),
  }),
  "policy.stop": z.strictObject({ scope: grantScope, reason: z.string().trim().min(1).max(2048) }),
  "policy.stop.query": z.strictObject({ scope: grantScope }),
  heartbeat: z.strictObject({}),
  "reconcile.request": z.strictObject({
    idempotencyKey: id,
    reason: z.string().min(1).max(2048),
  }),
};
export function envelope(
  family: Envelope["family"],
  payload: unknown,
  source: Source,
  correlationId: string | null = null,
): Envelope {
  return {
    protocolVersion: VERSION,
    messageId: randomUUID(),
    source,
    timestamp: new Date().toISOString(),
    correlationId,
    family,
    payload,
  };
}
export function encode(message: Envelope, max: number): Buffer {
  const bytes = Buffer.from(JSON.stringify(message) + "\n");
  if (bytes.length > max) throw new Error("FRAME_TOO_LARGE");
  return bytes;
}
/** NDJSON bytes are bounded before decoding, including a fragmented UTF-8 frame. */
export class Frames {
  private pending = Buffer.alloc(0);
  constructor(private readonly max: number) {}
  push(chunk: Buffer, receive: (value: unknown) => void): void {
    let offset = 0;
    while (offset < chunk.length) {
      const end = chunk.indexOf(10, offset);
      const stop = end < 0 ? chunk.length : end + 1;
      const part = chunk.subarray(offset, stop);
      if (this.pending.length + part.length > this.max)
        throw new Error("FRAME_TOO_LARGE");
      const frame = this.pending.length
        ? Buffer.concat([this.pending, part])
        : part;
      if (end < 0) {
        this.pending = Buffer.from(frame);
        return;
      }
      this.pending = Buffer.alloc(0);
      receive(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(frame)),
      );
      offset = stop;
    }
  }
}
