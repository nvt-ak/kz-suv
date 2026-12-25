import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const QUALITY_SCHEMA = `
CREATE TABLE IF NOT EXISTS quality_observations (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), brief_revision TEXT NOT NULL,
 assignment TEXT, execution TEXT, candidate TEXT, source TEXT NOT NULL, evidence TEXT NOT NULL,
 observed_at TEXT NOT NULL, occurred_at TEXT, coverage TEXT NOT NULL,
 supersedes TEXT UNIQUE REFERENCES quality_observations(id), schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE IF NOT EXISTS quality_cases (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), brief_revision TEXT NOT NULL,
 assignment TEXT, execution TEXT, candidate TEXT, incident TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('deviation','defect','observation')),
 requirement TEXT, requirement_source TEXT, operative_at TEXT, cause TEXT,
 detection_phase TEXT, observed_impact TEXT, introduced TEXT, escaped INTEGER,
 source TEXT NOT NULL, evidence TEXT NOT NULL, observed_at TEXT NOT NULL, occurred_at TEXT,
 coverage TEXT NOT NULL, supersedes TEXT UNIQUE REFERENCES quality_cases(id),
 schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX IF NOT EXISTS quality_findings_task ON quality_cases(task_id,brief_revision);
CREATE TABLE IF NOT EXISTS quality_assessments (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), brief_revision TEXT NOT NULL,
 assignment TEXT, execution TEXT, candidate TEXT, subject TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('finding','rejection')),
 status TEXT NOT NULL CHECK(status IN ('proposed','confirmed','disputed','dismissed','reopened')),
 actor TEXT NOT NULL, rationale TEXT NOT NULL, dissent TEXT, remediation TEXT,
 severity TEXT CHECK(severity IN ('S0','S1','S2','S3','S4')),
 rubric_version INTEGER NOT NULL DEFAULT 1, impact TEXT, risk TEXT,
 source TEXT NOT NULL, evidence TEXT NOT NULL, observed_at TEXT NOT NULL, occurred_at TEXT,
 coverage TEXT NOT NULL, supersedes TEXT UNIQUE REFERENCES quality_assessments(id),
 schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX IF NOT EXISTS quality_decisions_subject ON quality_assessments(kind,subject);
`;

export type QualityIdentity = {
 task: string; briefRevision: string; assignment?: string; execution?: string;
 candidate?: string; source: string; evidence: string; observedAt: string;
 occurredAt?: string; coverage: "observed" | "partial" | "unknown";
};
export type Finding = QualityIdentity & {
 incident: string; kind: "deviation" | "defect" | "observation";
 requirement?: string; requirementSource?: string; operativeAt?: string;
 cause?: "agent_violation" | "human_change" | "missing_authority" | "ambiguous_brief" | "other";
 detectionPhase?: string; observedImpact?: string;
 introduced?: "pre_existing" | "regression" | "unknown"; escaped?: boolean;
};
export type Decision = QualityIdentity & {
 subject: string; kind: "finding" | "rejection";
 status: "proposed" | "confirmed" | "disputed" | "dismissed" | "reopened";
 actor: string; rationale: string; dissent?: string; remediation?: string;
 severity?: "S0" | "S1" | "S2" | "S3" | "S4";
 impact?: string; risk?: string;
};
const required = (s: string | undefined): string => {
 if (!s?.trim()) throw new Error("Quality evidence/identity required");
 return s;
};
const identity = (v: QualityIdentity) => {
 for (const key of [v.task,v.briefRevision,v.source,v.evidence,v.observedAt,v.coverage]) required(key);
 return [v.task,v.briefRevision,v.assignment ?? null,v.execution ?? null,v.candidate ?? null];
};

export class QualityLedger {
 constructor(private readonly db: DatabaseSync) {}
 private append(table: string, columns: string[], values: (string | number | null)[], supersedes?: string): string {
  const id = randomUUID();
  this.db.exec("BEGIN IMMEDIATE");
  try {
   if (supersedes) {
    const old = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(supersedes);
    if (!old || this.db.prepare(`SELECT 1 FROM ${table} WHERE supersedes=?`).get(supersedes)) throw new Error("Invalid supersession");
    for (const key of ["task_id","brief_revision","kind", "subject", "incident"]) {
     const index = columns.indexOf(key);
     if (index !== -1 && old[key] !== values[index]) throw new Error("Cannot change quality identity");
    }
   }
   this.db.prepare(`INSERT INTO ${table}(id,${columns.join(",")},supersedes) VALUES(?,${columns.map(() => "?").join(",")},?)`).run(id,...values,supersedes ?? null);
   this.db.exec("COMMIT");
   return id;
  } catch (e) { this.db.exec("ROLLBACK"); throw e; }
 }
 observation(v: QualityIdentity, supersedes?: string): string {
  return this.append("quality_observations", ["task_id","brief_revision","assignment","execution","candidate","source","evidence","observed_at","occurred_at","coverage"],
   [...identity(v),v.source,v.evidence,v.observedAt,v.occurredAt ?? null,v.coverage],supersedes);
 }
 finding(v: Finding, supersedes?: string): string {
  required(v.incident);
  if (v.kind === "defect" && !v.requirement) throw new Error("Defect requires verified requirement/invariant reference");
  if (v.kind === "deviation" && (!v.requirement || !v.requirementSource || !v.operativeAt || !v.cause)) throw new Error("Deviation requires operative Human brief evidence");
  return this.append("quality_cases", ["task_id","brief_revision","assignment","execution","candidate","incident","kind","requirement","requirement_source","operative_at","cause","detection_phase","observed_impact","introduced","escaped","source","evidence","observed_at","occurred_at","coverage"],
   [...identity(v),v.incident,v.kind,v.requirement ?? null,v.requirementSource ?? null,v.operativeAt ?? null,v.cause ?? null,v.detectionPhase ?? null,v.observedImpact ?? null,v.introduced ?? null,v.escaped === undefined ? null : Number(v.escaped),v.source,v.evidence,v.observedAt,v.occurredAt ?? null,v.coverage],supersedes);
 }
 decision(v: Decision, supersedes?: string): string {
  required(v.subject); required(v.actor); required(v.rationale);
  if (v.kind === "rejection" && (!v.candidate || !v.remediation || v.status !== "confirmed")) throw new Error("Rejection requires candidate, remediation and confirmed decision");
  if (v.kind === "rejection" && this.db.prepare("SELECT accepting_lead FROM tasks WHERE id=? AND brief_revision=?").get(v.task,v.briefRevision)?.accepting_lead !== v.actor) throw new Error("Named accepting Lead required for rejection");
   if (v.severity && (!v.impact || v.impact === "unknown" || v.coverage !== "observed")) throw new Error("Unknown impact has provisional severity");
   const prior = this.db.prepare("SELECT id FROM quality_assessments WHERE kind=? AND subject=? AND NOT EXISTS (SELECT 1 FROM quality_assessments newer WHERE newer.supersedes=quality_assessments.id)").get(v.kind,v.subject);
   if (prior && prior.id !== supersedes) throw new Error("Decision already recorded; supersede it");
   if (!prior && supersedes) throw new Error("Decision to supersede is not current");
  if (v.kind === "finding") {
   if (v.status === "confirmed") {
    const lead = this.db.prepare("SELECT accepting_lead FROM tasks WHERE id=? AND brief_revision=?").get(v.task,v.briefRevision);
    if (!lead?.accepting_lead || lead.accepting_lead !== v.actor) throw new Error("Named accepting Lead required to confirm finding");
    const contract = this.db.prepare("SELECT contract FROM task_contracts WHERE task_id=? AND revision=?").get(v.task,v.briefRevision);
    if (contract && JSON.parse(String(contract.contract)).author === v.actor) throw new Error("Author cannot independently adjudicate own finding");
   }
   const finding = this.db.prepare("SELECT * FROM quality_cases WHERE id=?").get(v.subject);
   if (!finding || finding.task_id !== v.task || finding.brief_revision !== v.briefRevision || finding.candidate !== (v.candidate ?? null)) throw new Error("Finding identity mismatch");
   if (this.db.prepare("SELECT 1 FROM quality_cases WHERE supersedes=?").get(v.subject)) throw new Error("Superseded finding");
   if (v.status === "confirmed" && finding.kind === "defect" && (!v.impact || !finding.requirement)) throw new Error("Defect confirmation requires evidence of failure and observed impact (including no user impact)");
  }
  return this.append("quality_assessments", ["task_id","brief_revision","assignment","execution","candidate","subject","kind","status","actor","rationale","dissent","remediation","severity","rubric_version","impact","risk","source","evidence","observed_at","occurred_at","coverage"],
   [...identity(v),v.subject,v.kind,v.status,v.actor,v.rationale,v.dissent ?? null,v.remediation ?? null,v.severity ?? null,1,v.impact ?? null,v.risk ?? null,v.source,v.evidence,v.observedAt,v.occurredAt ?? null,v.coverage],supersedes);
 }
 rebuild(task: string) {
  const rows = (table: string) => this.db.prepare(`SELECT a.* FROM ${table} a WHERE a.task_id=? AND NOT EXISTS (SELECT 1 FROM ${table} b WHERE b.supersedes=a.id) ORDER BY a.observed_at,a.id`).all(task);
  const observations = rows("quality_observations");
  const findings = rows("quality_cases");
  const decisions = rows("quality_assessments");
  const findingIds = new Map<string,string>();
  for (const f of findings) {
   let previous = f.id;
   while (previous) {
    findingIds.set(String(previous),String(f.id));
    const row = this.db.prepare("SELECT supersedes FROM quality_cases WHERE id=?").get(previous);
    previous = row?.supersedes ?? null;
   }
  }
  const latest = new Map<string,typeof decisions[number]>();
  for (const d of decisions) latest.set(`${d.kind}:${d.kind === "finding" ? findingIds.get(String(d.subject)) ?? d.subject : d.subject}`,d);
  const confirmed = findings.filter(f => latest.get(`finding:${f.id}`)?.status === "confirmed");
  // A superseded finding retains its incident identity; the current finding alone participates.
  const incidents = new Set(confirmed.map(f => String(f.incident)));
  const defects = confirmed.filter(f => f.kind === "defect");
  const rejections = [...latest.values()].filter(d => d.kind === "rejection" && d.status === "confirmed");
  const severity: Record<string,number> = {};
  for (const incident of incidents) {
   const candidates = confirmed.filter(f => String(f.incident) === incident).map(f => latest.get(`finding:${f.id}`)!.severity).filter(Boolean);
   const level = candidates.length ? candidates.sort().at(-1)! : "unknown";
   const key = String(level);
   severity[key] = (severity[key] ?? 0) + 1;
  }
  return { observations, findings, decisions: [...latest.values()], confirmedDefects: defects.length,
   confirmedIncidents: incidents.size, rejectionDecisions: rejections.length, severity,
   coverage: !observations.length && !findings.length && !decisions.length
     ? "unknown"
     : [...observations, ...findings, ...decisions].some(r => r.coverage !== "observed") ? "partial" : "observed",
   bugFree: null, agentQualityScore: null };
 }
}
