import type { Readable } from "node:stream";
import { z } from "zod";
import { evaluateAuditExperiment } from "../persistence/audit-experiment.js";

const text = z.string().trim().min(1).max(256);
const evidence = z.array(text).max(128);
const coverage = z.enum(["complete", "partial", "unknown"]);
const time = z.number().int().nonnegative();
const measurement = z.strictObject({
  value: z.number().nonnegative(),
  coverage,
  evidence,
});
const unit = z.strictObject({
  id: text,
  arm: z.enum(["candidate", "baseline"]),
  task: text,
  briefId: text,
  briefRevision: text,
  matchKey: text,
  checkpoint: text,
  evidence,
  confounders: evidence,
  firstPass: z
    .strictObject({
      orderingComplete: z.boolean(),
      candidates: z
        .array(
          z.strictObject({
            ordinal: time.positive(),
            decision: z.enum(["accepted", "rejected"]).optional(),
            acceptedAtMs: time.optional(),
            evidence,
          }),
        )
        .max(128),
    })
    .optional(),
  followup: z
    .strictObject({
      coverage,
      fromMs: time,
      throughMs: time,
      evidence,
      defects: z
        .array(z.strictObject({ observedAtMs: time, evidence }))
        .max(128),
    })
    .optional(),
  costUsd: measurement.optional(),
  humanReviewMinutes: measurement.optional(),
});
const input = z.strictObject({
  checkpoint: text,
  followupHorizonMs: time.positive(),
  allowPartialMeasurements: z.boolean().optional(),
  units: z.array(unit).max(256),
});

export async function readAuditExperiment(stream: Readable) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += bytes.length;
    if (size > 1024 * 1024) throw new Error("Audit experiment input too large");
    chunks.push(bytes);
  }
  return evaluateAuditExperiment(
    input.parse(JSON.parse(Buffer.concat(chunks, size).toString("utf8"))),
  );
}
