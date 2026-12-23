import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export const USAGE_SCHEMA = `
CREATE TABLE usage_samples (
 id TEXT PRIMARY KEY, provider TEXT NOT NULL, native_session TEXT NOT NULL,
 source_sample TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 supersedes TEXT REFERENCES usage_samples(id), record TEXT NOT NULL CHECK(json_valid(record)),
 recorded_at TEXT NOT NULL, UNIQUE(provider,native_session,source_sample,revision),
 UNIQUE(supersedes)
) STRICT;
CREATE INDEX usage_samples_session ON usage_samples(provider,native_session);
`;

export type Counters = {
  input: number | null; output: number | null; cacheRead: number | null;
  cacheWrite: number | null; reasoning: number | null;
};
export type UsageSample = {
  provider: string; nativeSession: string; sourceSample: string;
  /** Stable across reconnects; reset starts a new source epoch. */
  epoch: string; sequence: number; observedAt: string; occurredAt?: string;
  semantics: "delta" | "cumulative";
  /** Explicit provider contract evidence for independently additive versus overlapping cache/reasoning fields. */
  tokenContract?: { cache: "disjoint" | "included-in-input" | "unknown";
    reasoning: "disjoint" | "included-in-output" | "unknown"; evidence: string };
  /** A parent summary is excluded when child samples in this group exist. */
  aggregation?: { group: string; role: "parent" | "child" };
  counters: Counters;
  /** Required to allocate a multi-task session. Never infer from the current room. */
  attribution?: { taskId: string; assignmentId: string; executionId: string; briefRevision: string; evidence: string };
  /** Incremental amount for a delta sample with known input/output usage. */
  cost?: { kind: "billed" | "estimate"; amountMicros: number; currency: string;
    model: string; priceRevision?: string; effectiveAt?: string; method?: string; evidence: string };
  evidence: string; coverage: "complete" | "partial" | "unknown";
  schemaVersion: 1;
};
export type UsageTotal = { counters: Counters; billed: Record<string, number>;
  estimate: Record<string, number>; samples: number; coverage: "partial" | "unknown";
  gaps: string[] };
export type UsageProjection = { version: 1; generatedAt: string; sourceRecords: number;
  total: UsageTotal; tasks: Record<string, UsageTotal>; shared: UsageTotal };
const fields = ["input", "output", "cacheRead", "cacheWrite", "reasoning"] as const;
const blank = (): UsageTotal => ({ counters: { input: null, output: null, cacheRead: null,
  cacheWrite: null, reasoning: null }, billed: {}, estimate: {}, samples: 0,
  coverage: "unknown", gaps: [] });
function validText(value: unknown): boolean { return typeof value === "string" && value.trim().length > 0; }
function validCounter(value: number | null): boolean {
  return value === null || (Number.isSafeInteger(value) && value >= 0);
}
function assertSample(s: UsageSample): void {
  if (s.schemaVersion !== 1 || ![s.provider,s.nativeSession,s.sourceSample,s.epoch,s.observedAt,s.evidence].every(validText) ||
    !Number.isSafeInteger(s.sequence) || s.sequence < 0 || !["delta","cumulative"].includes(s.semantics) ||
    !["complete","partial","unknown"].includes(s.coverage) ||
    !s.counters || fields.some(f => !validCounter(s.counters[f])) ||
    (s.occurredAt !== undefined && !validText(s.occurredAt))) throw new Error("Invalid usage sample");
  if (s.tokenContract && (!validText(s.tokenContract.evidence) ||
    !["disjoint","included-in-input","unknown"].includes(s.tokenContract.cache) ||
    !["disjoint","included-in-output","unknown"].includes(s.tokenContract.reasoning)))
    throw new Error("Invalid token overlap contract");
  if (s.aggregation && (!validText(s.aggregation.group) || !["parent","child"].includes(s.aggregation.role)))
    throw new Error("Invalid aggregation evidence");
  if (s.attribution && ![s.attribution.taskId,s.attribution.assignmentId,s.attribution.executionId,
    s.attribution.briefRevision,s.attribution.evidence].every(validText)) throw new Error("Incomplete attribution evidence");
  if (s.cost && (s.semantics !== "delta" || s.counters.input === null || s.counters.output === null))
    throw new Error("Cost requires delta usage with known input and output counters");
  if (s.cost && (!Number.isSafeInteger(s.cost.amountMicros) || s.cost.amountMicros < 0 ||
    !["billed","estimate"].includes(s.cost.kind) || ![s.cost.currency,s.cost.model,s.cost.evidence].every(validText) ||
    (s.cost.kind === "estimate" && ![s.cost.priceRevision,s.cost.effectiveAt,s.cost.method].every(validText)) ||
    (s.cost.priceRevision !== undefined && !validText(s.cost.priceRevision)) ||
    (s.cost.effectiveAt !== undefined && !validText(s.cost.effectiveAt)) ||
    (s.cost.method !== undefined && !validText(s.cost.method))))
    throw new Error("Invalid cost provenance");
}
function add(target: UsageTotal, counters: Counters, cost?: UsageSample["cost"]): void {
  target.samples++;
  for (const field of fields) {
    const value = counters[field];
    if (value === null) { target.gaps.push(`missing:${field}`); continue; }
    const sum = (target.counters[field] ?? 0) + value;
    if (!Number.isSafeInteger(sum)) throw new Error("Usage counter overflow");
    target.counters[field] = sum;
  }
  if (cost) {
    const bucket = cost.kind === "billed" ? target.billed : target.estimate;
    const sum = (bucket[cost.currency] ?? 0) + cost.amountMicros;
    if (!Number.isSafeInteger(sum)) throw new Error("Cost overflow");
    bucket[cost.currency] = sum;
  } else target.gaps.push("missing:cost");
}
function finish(target: UsageTotal, gaps: Set<string>): void {
  target.gaps = [...new Set([...target.gaps,...gaps])].sort();
  for (const field of fields) if (target.gaps.includes(`missing:${field}`)) target.counters[field] = null;
  target.coverage = "unknown";
  // Completeness of source coverage cannot be proven from the samples themselves.
}

/** Single-writer projection over immutable samples. No bridge or provider capability is assumed. */
export class UsageLedger {
  constructor(private readonly db: DatabaseSync) {}

  record(sample: UsageSample): boolean {
    assertSample(sample);
    const stored = JSON.stringify(sample);
    const existing = this.db.prepare(`SELECT record FROM usage_samples WHERE provider=? AND native_session=?
      AND source_sample=? AND supersedes IS NULL`).get(sample.provider,sample.nativeSession,sample.sourceSample);
    if (existing) {
      if (existing.record === stored) return false;
      throw new Error("Conflicting source sample; use correction with evidence");
    }
    this.db.prepare(`INSERT INTO usage_samples(id,provider,native_session,source_sample,revision,supersedes,record,recorded_at)
      VALUES(?,?,?,?,1,NULL,?,?)`).run(randomUUID(),sample.provider,sample.nativeSession,sample.sourceSample,
      stored,new Date().toISOString());
    return true;
  }

  correct(priorId: string, replacement: UsageSample, reason: string): string {
    assertSample(replacement);
    if (!validText(reason)) throw new Error("Correction reason required");
    const prior = this.db.prepare(`SELECT * FROM usage_samples WHERE id=?`).get(priorId);
    if (!prior) throw new Error("Unknown usage sample");
    const original = JSON.parse(String(prior.record)) as UsageSample;
    if (this.db.prepare(`SELECT id FROM usage_samples WHERE supersedes=?`).get(priorId))
      throw new Error("Sample already superseded");
    if (original.provider !== replacement.provider || original.nativeSession !== replacement.nativeSession ||
      original.sourceSample !== replacement.sourceSample || original.epoch !== replacement.epoch ||
      original.sequence !== replacement.sequence) throw new Error("Correction cannot change source identity or order");
    const id = randomUUID();
    this.db.prepare(`INSERT INTO usage_samples(id,provider,native_session,source_sample,revision,supersedes,record,recorded_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(id,original.provider,original.nativeSession,original.sourceSample,
      Number(prior.revision)+1,priorId,JSON.stringify({ ...replacement, correctionReason: reason }),new Date().toISOString());
    return id;
  }

  /** Rebuild from retained source facts, not cached totals; excludes superseded history. */
  rebuild(): UsageProjection {
    const rows = this.db.prepare(`SELECT s.id,s.record FROM usage_samples s
      WHERE NOT EXISTS(SELECT 1 FROM usage_samples newer WHERE newer.supersedes=s.id)
      ORDER BY s.provider,s.native_session`).all();
    const legacy = Number(this.db.prepare("SELECT count(*) AS n FROM usage_observations").get()!.n);
    const samples = rows.map(r => JSON.parse(String(r.record)) as UsageSample);
    const total = blank(), shared = blank(), tasks: Record<string,UsageTotal> = Object.create(null);
    const globalGaps = new Set<string>(legacy ? ["legacy:unmigrated"] : []);
    const groups = new Map<string, typeof samples>();
    const sources = new Map<string,UsageSample>();
    for (const item of samples) {
      const sourceKey = `${item.provider}\0${item.nativeSession}\0${item.sourceSample}`;
      const priorSource = sources.get(sourceKey);
      if (priorSource && (priorSource.epoch !== item.epoch || priorSource.sequence !== item.sequence))
        throw new Error("Conflicting usage source identity");
      sources.set(sourceKey,item);
      const key = `${item.provider}\0${item.nativeSession}\0${item.epoch}`;
      const group = groups.get(key) ?? []; group.push(item); groups.set(key,group);
    }
    for (const group of groups.values()) {
      const children = new Set(group.filter(x => x.aggregation?.role === "child").map(x => x.aggregation!.group));
      const ordered = group.filter(x => !(x.aggregation?.role === "parent" && children.has(x.aggregation.group)))
        .sort((a,b) => a.sequence-b.sequence || a.sourceSample.localeCompare(b.sourceSample));
      const prior: Partial<Record<keyof Counters,number>> = {};
      const missingBaseline = new Set<keyof Counters>();
      if (ordered[0]?.sequence !== 0 && ordered[0]?.semantics === "cumulative" &&
        !group.some(parent => parent.aggregation?.role === "parent" &&
          children.has(parent.aggregation.group) && parent.sequence < ordered[0]!.sequence)) {
        for (const field of fields) missingBaseline.add(field);
        globalGaps.add("baseline:unobserved");
      }
      let lastSequence = -1;
      for (const s of ordered) {
        if (s.sequence <= lastSequence) throw new Error("Ambiguous source sequence in usage epoch");
        if (lastSequence >= 0 && s.sequence > lastSequence + 1 &&
          !group.some(parent => parent.aggregation?.role === "parent" &&
            children.has(parent.aggregation.group) && parent.sequence > lastSequence && parent.sequence < s.sequence)) {
          for (const field of fields) { missingBaseline.add(field); delete prior[field]; }
          globalGaps.add("sequence:missing");
        }
        lastSequence = s.sequence;
        const delta = {} as Counters;
        for (const field of fields) {
          const n = s.counters[field];
          if (n === null) {
            delta[field] = null;
            missingBaseline.add(field);
            delete prior[field];
            continue;
          }
          if (s.semantics === "delta") {
            delta[field] = n;
            if (prior[field] !== undefined && !missingBaseline.has(field)) prior[field] += n;
          } else {
            const previous = prior[field];
            if (previous !== undefined && n < previous) throw new Error("Cumulative counter reset requires new epoch");
            delta[field] = missingBaseline.has(field) ? null : previous === undefined ? n : n - previous;
            prior[field] = n;
            missingBaseline.delete(field);
          }
        }
        const bucket = s.attribution ? (tasks[s.attribution.taskId] ??= blank()) : shared;
        add(bucket,delta,s.cost); add(total,delta,s.cost);
        if (s.counters.cacheRead !== null || s.counters.cacheWrite !== null || s.counters.reasoning !== null) {
          if (!s.tokenContract || s.tokenContract.cache === "unknown" || s.tokenContract.reasoning === "unknown") {
            bucket.gaps.push("overlap:unknown"); globalGaps.add("overlap:unknown");
          }
        }
        if (s.coverage !== "complete") { bucket.gaps.push(`source:${s.coverage}`); globalGaps.add(`source:${s.coverage}`); }
        if (!s.attribution) globalGaps.add("unallocated");
      }
    }
    if (samples.some(s => s.provider === "omp")) globalGaps.add("omp:resume-dedup-unverified");
    if (this.db.prepare(`SELECT 1 FROM events WHERE source_id IN ('omp-rpc-v1','omp-native-v1')
      AND json_extract(payload,'$.kind')='message_end'
      AND (json_extract(payload,'$.semantics') IN ('unverified','unverified-missing-message-id')
        OR json_extract(payload,'$.gap') IS NOT NULL) LIMIT 1`).get())
      globalGaps.add("omp:unnormalized-message-usage");
    if (samples.some(s => s.provider === "omp" && s.sourceSample.includes(':native-event:')))
      globalGaps.add("omp:native-message-id-unverified");

    finish(shared,new Set());
    for (const bucket of Object.values(tasks)) finish(bucket,new Set());
    finish(total,new Set([...globalGaps,...shared.gaps,...Object.values(tasks).flatMap(bucket => bucket.gaps)]));
    return { version: 1, generatedAt: new Date().toISOString(), sourceRecords: rows.length + legacy,
      total, tasks, shared };
  }
}
