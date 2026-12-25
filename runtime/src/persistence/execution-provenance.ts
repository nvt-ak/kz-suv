import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { auditExecution, type ToolAudit } from "./execution-audit.js";

export const EXECUTION_PROVENANCE_SCHEMA = `
CREATE TABLE execution_provenance (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('call','attempt','source','exposure','claim','compliance','effectiveness','interpretation')),
 subject TEXT NOT NULL, supersedes TEXT UNIQUE REFERENCES execution_provenance(id),
 task TEXT REFERENCES tasks(id), brief_revision TEXT, assignment TEXT, execution TEXT, candidate TEXT,
 source TEXT NOT NULL, source_identity TEXT, evidence TEXT NOT NULL, observed_at TEXT NOT NULL,
 occurred_at TEXT, coverage TEXT NOT NULL CHECK(coverage IN ('observed','partial','unknown')),
 data TEXT NOT NULL CHECK(json_valid(data)), schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX execution_provenance_task ON execution_provenance(task,kind);
CREATE UNIQUE INDEX execution_provenance_source ON execution_provenance(kind,source,source_identity)
 WHERE source_identity IS NOT NULL;
CREATE INDEX execution_provenance_attempt ON execution_provenance(subject)
 WHERE kind='attempt';
`;

type Coverage = "observed" | "partial" | "unknown";
type Identity = {
 task?: string; briefRevision?: string; assignment?: string; execution?: string; candidate?: string;
 source: string; sourceIdentity?: string; evidence: string; observedAt: string; occurredAt?: string;
 coverage: Coverage; supersedes?: string;
};
type ToolCall = Identity & { kind: "call"; subject: string; tool: string; version?: string; operation: string; audit?: ToolAudit };
type ToolAttempt = Identity & { kind: "attempt"; subject: string; call: string; attempt: number;
 startedAt?: string; endedAt?: string; outcome: "success" | "failure" | "uncertain";
 error?: "invalid_arguments" | "permission_denied" | "timeout" | "transport" | "execution" | "output_contract";
 attribution?: "agent_misuse" | "tool_defect" | "environment" | "safety_success" | "unknown";
 retryOf?: string; commandAttempt?: string; nativeCorrelation?: string };
type InstructionSource = Identity & { kind: "source"; subject: string; instructionKind: "skill" | "rule";
 reference: string; revision?: string; hash?: string; scope: string; precedence?: string; overrideEvidence?: string };
type Exposure = Identity & { kind: "exposure"; subject: string; instruction: string; level: "available" | "loaded" };
type Claim = Identity & { kind: "claim"; subject: string; instruction: string; action: string };
type Compliance = Identity & { kind: "compliance"; subject: string; instruction: string; obligation: string;
 action: string; assessor: string; rationale: string; decision: "confirmed" | "disputed" | "dismissed";
 verdict: "compliant" | "violation" | "unresolved" | "valid_override"; precedenceEvidence?: string };
type Effectiveness = Identity & { kind: "effectiveness"; subject: string; instruction: string;
 outcome: string; assessor: string; method: string; sampleSize: number; cohort: string;
 verdict: "unknown" | "association" | "verified_prevention" | "verified_detection" | "rework" | "overhead";
 rationale: string; uncertainty: string; outcomeEvidence?: string };
type Interpretation = Identity & { kind: "interpretation"; subject: string; call: string;
 assessor: string; rationale: string; verdict: "correct" | "misinterpreted" | "unresolved" };
export type ProvenanceRecord = ToolCall | ToolAttempt | InstructionSource | Exposure | Claim | Compliance | Effectiveness | Interpretation;
export type ComplianceAssessment = Pick<Compliance, "instruction" | "obligation" | "action" | "assessor" | "rationale" | "decision" | "verdict" | "evidence"> &
 { task: string; precedenceEvidence?: string | undefined; supersedes?: string | undefined };
type Row = { id: string; kind: ProvenanceRecord["kind"]; subject: string; supersedes: string | null;
 task: string | null; brief_revision: string | null; assignment: string | null; execution: string | null;
 candidate: string | null; source: string; source_identity: string | null; evidence: string; observed_at: string;
 occurred_at: string | null; coverage: Coverage; data: string };
const need = (s: string | undefined): void => { if (!s?.trim()) throw new Error("Provenance identity/evidence required"); };

export class ExecutionProvenance {
 constructor(private readonly db: DatabaseSync) {}

 record(v: ProvenanceRecord): string {
  for (const s of [v.subject, v.source, v.evidence, v.observedAt]) need(s);
  if (v.kind === "call") { need(v.tool); need(v.operation); }
  if (v.kind === "source") { need(v.reference); need(v.scope); if (!v.revision && !v.hash) throw new Error("Instruction revision or hash required"); }
  if (v.kind === "exposure" || v.kind === "claim" || v.kind === "compliance" || v.kind === "effectiveness") {
   need(v.instruction);
   if (!this.current("source",v.instruction)) throw new Error("Instruction source not recorded");
  }
  if (v.kind === "attempt") {
   if (!Number.isSafeInteger(v.attempt) || v.attempt < 1 || !this.current("call",v.call)) throw new Error("Tool call/attempt required");
   const previous = this.db.prepare(`SELECT id,subject,data FROM execution_provenance r WHERE kind='attempt' AND NOT EXISTS
    (SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id)`).all() as {id:string;subject:string;data:string}[];
   if (previous.some(r => { const a = JSON.parse(r.data) as ToolAttempt; return a.call === v.call && a.attempt === v.attempt && r.id !== v.supersedes; })) throw new Error("Attempt number already recorded");
   if (previous.some(r => r.subject === v.subject && r.id !== v.supersedes)) throw new Error("Attempt identity already recorded");
   if (v.attempt > 1 && !v.retryOf) throw new Error("Retry requires preceding attempt");
   if (v.retryOf && !previous.some(r => { const a = JSON.parse(r.data) as ToolAttempt; return a.call === v.call && r.subject === v.retryOf && a.attempt === v.attempt - 1; })) throw new Error("Retry chain must follow same call in order");
   if (v.commandAttempt && !this.db.prepare("SELECT 1 FROM command_attempts WHERE id=?").get(v.commandAttempt)) throw new Error("Mediated attempt not recorded");
   if (v.error === "timeout" && !v.commandAttempt && !v.nativeCorrelation) throw new Error("Timeout provenance required");
   if (v.commandAttempt && v.nativeCorrelation) throw new Error("Conflicting timeout provenance");
   if (v.error === "permission_denied" && v.attribution === "agent_misuse" && !v.evidence) throw new Error("Attribution requires evidence");
  }
  if (v.kind === "compliance") {
   for (const s of [v.obligation,v.action,v.assessor,v.rationale]) need(s);
   if (v.verdict === "valid_override" && !v.precedenceEvidence) throw new Error("Override evidence required");
   if (v.verdict === "violation" && !v.precedenceEvidence) throw new Error("Precedence evidence required");
  }
  if (v.kind === "effectiveness") {
   for (const s of [v.outcome,v.assessor,v.method,v.cohort,v.rationale,v.uncertainty]) need(s);
   if (!Number.isSafeInteger(v.sampleSize) || v.sampleSize < 0) throw new Error("Invalid sample size");
   if (v.verdict !== "unknown" && v.verdict !== "association" && !v.outcomeEvidence) throw new Error("Verified outcome evidence required");
  }
  if (v.kind === "interpretation" && !this.current("call",v.call)) throw new Error("Tool call not recorded");
  const old = v.supersedes ? this.db.prepare("SELECT kind,subject FROM execution_provenance WHERE id=?").get(v.supersedes) as {kind:string;subject:string}|undefined : undefined;
  if (v.supersedes && (old?.kind !== v.kind || old.subject !== v.subject)) throw new Error("Invalid correction target");
  const id = randomUUID();
  const {kind,subject,supersedes,task,briefRevision,assignment,execution,candidate,source,sourceIdentity,evidence,observedAt,occurredAt,coverage,...data} = v;
  this.db.prepare(`INSERT INTO execution_provenance(id,kind,subject,supersedes,task,brief_revision,assignment,execution,candidate,source,source_identity,evidence,observed_at,occurred_at,coverage,data)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,kind,subject,supersedes ?? null,task ?? null,briefRevision ?? null,assignment ?? null,execution ?? null,candidate ?? null,source,sourceIdentity ?? null,evidence,observedAt,occurredAt ?? null,coverage,JSON.stringify(data));
  return id;
 }

 /** Records an operator-attested assessment; identity comes from retained exposure, never from the caller. */
 assess({ task, supersedes, precedenceEvidence, ...assessment }: ComplianceAssessment, principal: string): string {
  const exposure = this.db.prepare(`SELECT brief_revision,assignment,execution FROM execution_provenance r
   WHERE kind='exposure' AND task=? AND json_extract(data,'$.instruction')=?
   AND NOT EXISTS(SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id)
   ORDER BY rowid DESC LIMIT 1`).get(task,assessment.instruction) as Pick<Row,"brief_revision"|"assignment"|"execution">|undefined;
  if (!exposure) throw new Error("Instruction exposure not recorded for task");
  // One current assessment per obligation: a changed verdict must supersede it, not sit beside it.
  const subject = `compliance:${createHash("sha256").update(JSON.stringify([task,assessment.instruction,assessment.obligation])).digest("hex")}`;
  if (!supersedes && this.current("compliance",subject)) throw new Error("Obligation already assessed; correction must supersede it");
  return this.record({ ...assessment, kind: "compliance", subject, task,
   ...(exposure.brief_revision ? { briefRevision: exposure.brief_revision } : {}),
   ...(exposure.assignment ? { assignment: exposure.assignment } : {}),
   ...(exposure.execution ? { execution: exposure.execution } : {}),
   ...(precedenceEvidence ? { precedenceEvidence } : {}), ...(supersedes ? { supersedes } : {}),
   source: `operator:${principal}`, observedAt: new Date().toISOString(), coverage: "partial" });
 }

 currentRecord(kind: Row["kind"], subject: string): { id: string; data: Record<string, unknown> } | undefined {
  const row = this.db.prepare(`SELECT id,data FROM execution_provenance r WHERE r.kind=? AND r.subject=?
    AND NOT EXISTS(SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id)`).get(kind,subject) as
    { id: string; data: string } | undefined;
  return row ? { id: row.id, data: JSON.parse(row.data) as Record<string, unknown> } : undefined;
 }

 private current(kind: Row["kind"], subject: string): boolean {
  return !!this.currentRecord(kind, subject);
 }

 project(task: string) {
  const rows = this.db.prepare(`SELECT * FROM execution_provenance r WHERE r.task=? AND NOT EXISTS
   (SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id)`).all(task) as unknown as Row[];
  const byKind = <K extends ProvenanceRecord["kind"]>(kind: K) => rows.filter(r => r.kind === kind).map(r => ({...r,...JSON.parse(r.data) as Extract<ProvenanceRecord,{kind:K}>}));
  const calls = byKind("call"), attempts = byKind("attempt"), sources = byKind("source");
  const exposures = byKind("exposure"), claims = byKind("claim"), compliance = byKind("compliance");
  const effectiveness = byKind("effectiveness"), interpretations = byKind("interpretation");
  const attemptsFor = (call: string) => attempts.filter(a => a.call === call);
  const observed = calls.filter(c => c.coverage === "observed");
  const coverage: Coverage = !rows.length || rows.some(r => r.coverage === "unknown")
   ? "unknown"
   : rows.some(r => r.coverage === "partial") ? "partial" : "observed";
  return { calls, attempts, sources, exposures, claims, compliance, effectiveness, interpretations,
   audit: auditExecution(calls, attempts),
   summary: { observedCalls: observed.length, observedAttempts: attempts.filter(a => a.coverage === "observed").length,
    firstAttemptSuccess: observed.filter(c => attemptsFor(c.subject).some(a => a.attempt === 1 && a.outcome === "success")).length,
    retryRecovery: observed.filter(c => attemptsFor(c.subject).some(a => a.attempt > 1 && a.outcome === "success")).length,
    unresolved: observed.filter(c => !attemptsFor(c.subject).some(a => a.outcome === "success") && attemptsFor(c.subject).some(a => a.outcome === "uncertain")).length,
    denominator: observed.length, coverage,
    blockedMs: attempts.reduce((sum,a) => sum + (a.startedAt && a.endedAt && a.outcome === "failure" ? Math.max(0,Date.parse(a.endedAt)-Date.parse(a.startedAt)) : 0),0) } };
 }
}
