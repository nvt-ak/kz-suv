import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { redactValue } from "../logging/redact.js";

export const AUDIT_SCHEMA = `
CREATE TABLE audit_records (
 id TEXT PRIMARY KEY, case_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('case','timeline','analysis','action','verification')),
 supersedes TEXT UNIQUE REFERENCES audit_records(id), task_id TEXT NOT NULL REFERENCES tasks(id),
 brief_revision TEXT NOT NULL, assignment TEXT, execution TEXT, candidate TEXT,
 source TEXT NOT NULL, evidence TEXT NOT NULL, observed_at TEXT NOT NULL, occurred_at TEXT,
 coverage TEXT NOT NULL CHECK(coverage IN ('observed','partial','unknown')),
 data TEXT NOT NULL CHECK(json_valid(data)), schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX audit_records_case ON audit_records(case_id,kind);
CREATE INDEX audit_records_task ON audit_records(task_id);
`;

type Coverage = "observed" | "partial" | "unknown";
type Base = {
  caseId: string;
  task: string;
  briefRevision: string;
  assignment?: string;
  execution?: string;
  candidate?: string;
  source: string;
  evidence: string;
  observedAt: string;
  occurredAt?: string;
  coverage: Coverage;
  supersedes?: string;
};
type Case = Base & {
  kind: "case";
  trigger:
    | "serious_incident"
    | "repeated_deviation"
    | "repeated_rejection"
    | "human_request";
  policy: string;
  triggerEvidence: string;
  requestedBy: string;
};
type Timeline = Base & {
  kind: "timeline";
  phase:
    | "intent"
    | "brief"
    | "dispatch"
    | "ack"
    | "candidate"
    | "check"
    | "review"
    | "decision"
    | "impact";
  reference: string;
  result?: string;
};
type Analysis = Base & {
  kind: "analysis";
  hypothesis: string;
  causes: Array<
    | "requirement"
    | "context"
    | "capability"
    | "dispatch_recovery"
    | "implementation"
    | "verification"
    | "review"
    | "coordination"
  >;
  unknowns: string[];
};
type Action = Base & {
  kind: "action";
  actionId: string;
  owner: string;
  scope: string;
  successCriterion: string;
  proposal: string;
};
type Verification = Base & {
  kind: "verification";
  actionId: string;
  status: "pending" | "evaluated";
  assessor: string;
  evaluation?: string;
  outcome?:
    | "association"
    | "no_association"
    | "inconclusive"
    | "regression"
    | "success";
  cohort?: {
    denominator: number;
    sample: number;
    complexity: string;
    model: string;
    reviewCoverage: string;
  };
};
export type AuditRecord = Case | Timeline | Analysis | Action | Verification;
type Row = {
  id: string;
  case_id: string;
  kind: AuditRecord["kind"];
  supersedes: string | null;
  task_id: string;
  data: string;
  coverage: Coverage;
};
const need = (value: string | undefined) => {
  if (!value?.trim()) throw new Error("Audit identity/evidence required");
};

/** Evidence-only ledger: recording an action never grants permission to perform it. */
export class AuditLedger {
  constructor(private readonly db: DatabaseSync) {}
  record(record: AuditRecord): string {
    for (const value of [
      record.caseId,
      record.task,
      record.briefRevision,
      record.source,
      record.evidence,
      record.observedAt,
    ])
      need(value);
    if (
      !Number.isFinite(Date.parse(record.observedAt)) ||
      (record.occurredAt && !Number.isFinite(Date.parse(record.occurredAt)))
    )
      throw new Error("Invalid audit timestamp");
    const caseRecord = this.active(record.caseId, "case")[0];
    if (record.kind !== "case" && !caseRecord)
      throw new Error("Audit case required");
    if (
      caseRecord &&
      record.kind !== "case" &&
      caseRecord.task_id !== record.task
    )
      throw new Error("Audit task mismatch");
    if (record.kind === "case") {
      need(record.policy);
      need(record.triggerEvidence);
      need(record.requestedBy);
      if (
        ![
          "serious_incident",
          "repeated_deviation",
          "repeated_rejection",
          "human_request",
        ].includes(record.trigger)
      )
        throw new Error("Unsupported audit trigger");
      if (this.active(record.caseId, "case").length && !record.supersedes)
        throw new Error("Audit case exists");
    }
    if (record.kind === "timeline") {
      need(record.reference);
      if (
        record.phase === "candidate" ||
        record.phase === "check" ||
        record.phase === "review"
      )
        need(record.candidate);
    }
    if (record.kind === "analysis") {
      need(record.hypothesis);
      if (!Array.isArray(record.causes) || !Array.isArray(record.unknowns))
        throw new Error("Invalid analysis");
    }
    if (record.kind === "action") {
      for (const s of [
        record.actionId,
        record.owner,
        record.scope,
        record.successCriterion,
        record.proposal,
      ])
        need(s);
    }
    if (record.kind === "verification") {
      need(record.actionId);
      need(record.assessor);
      const actions = this.active(record.caseId, "action").map(
        (r) => JSON.parse(r.data) as Action,
      );
      if (!actions.some((a) => a.actionId === record.actionId))
        throw new Error("Audit action required");
      if (record.status === "evaluated") {
        need(record.evaluation);
        if (
          ![
            "association",
            "no_association",
            "inconclusive",
            "regression",
          ].includes(record.outcome ?? "")
        )
          throw new Error("Unsupported effectiveness outcome");
        const c = record.cohort;
        if (
          !c ||
          !Number.isSafeInteger(c.denominator) ||
          !Number.isSafeInteger(c.sample) ||
          c.sample < 1 ||
          c.denominator < c.sample
        )
          throw new Error("Evaluation cohort required");
        for (const s of [c.complexity, c.model, c.reviewCoverage]) need(s);
      } else if (record.evaluation || record.outcome || record.cohort)
        throw new Error("Pending evaluation cannot claim outcome");
    }
    const id = randomUUID();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing =
        record.supersedes &&
        (this.db
          .prepare("SELECT * FROM audit_records WHERE id=?")
          .get(record.supersedes) as Row | undefined);
      if (
        record.supersedes &&
        (!existing ||
          existing.kind !== record.kind ||
          existing.case_id !== record.caseId ||
          existing.task_id !== record.task ||
          (record.kind === "action" &&
            (JSON.parse(existing.data) as Action).actionId !==
              record.actionId) ||
          (record.kind === "verification" &&
            (JSON.parse(existing.data) as Verification).actionId !==
              record.actionId) ||
          this.db
            .prepare("SELECT 1 FROM audit_records WHERE supersedes=?")
            .get(record.supersedes))
      )
        throw new Error("Invalid audit correction");
      if (
        record.kind === "action" &&
        this.active(record.caseId, "action").some(
          (r) =>
            (JSON.parse(r.data) as Action).actionId === record.actionId &&
            r.id !== record.supersedes,
        )
      )
        throw new Error("Duplicate audit action");
      if (
        record.kind === "verification" &&
        this.active(record.caseId, "verification").some(
          (r) =>
            (JSON.parse(r.data) as Verification).actionId === record.actionId &&
            r.id !== record.supersedes,
        )
      )
        throw new Error("Correct existing action verification");
      const redacted = redactValue(record) as AuditRecord;
      const data = JSON.stringify(redacted);
      this.db
        .prepare(
          `INSERT INTO audit_records (id,case_id,kind,supersedes,task_id,brief_revision,assignment,execution,candidate,source,evidence,observed_at,occurred_at,coverage,data)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id,
          record.caseId,
          record.kind,
          record.supersedes ?? null,
          record.task,
          record.briefRevision,
          record.assignment ?? null,
          record.execution ?? null,
          record.candidate ?? null,
          redacted.source,
          redacted.evidence,
          record.observedAt,
          record.occurredAt ?? null,
          record.coverage,
          data,
        );
      this.db.exec("COMMIT");
      return id;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private active(caseId: string, kind?: AuditRecord["kind"]): Row[] {
    return this.db
      .prepare(
        `SELECT * FROM audit_records r WHERE case_id=? AND (? IS NULL OR kind=?)
   AND NOT EXISTS (SELECT 1 FROM audit_records next WHERE next.supersedes=r.id) ORDER BY observed_at,id`,
      )
      .all(caseId, kind ?? null, kind ?? null) as unknown as Row[];
  }
  project(caseId: string) {
    const records = this.active(caseId).map((r) => ({
      id: r.id,
      ...(JSON.parse(r.data) as AuditRecord),
    }));
    const actions = records.filter(
      (r): r is Action & { id: string } => r.kind === "action",
    );
    const verifications = records.filter(
      (r): r is Verification & { id: string } => r.kind === "verification",
    );
    return {
      records,
      actions: actions.map((a) => ({
        ...a,
        verification: verifications.find((v) => v.actionId === a.actionId) ?? {
          status: "pending" as const,
        },
      })),
      coverage: !records.length
        ? ("unknown" as Coverage)
        : records.some((r) => r.coverage !== "observed")
          ? ("partial" as Coverage)
          : ("observed" as Coverage),
      causalImprovement: null,
      limits:
        "Evidence supplied by sources only; no provider-wide completeness or causal attribution",
    };
  }
  history(caseId: string) {
    return this.db
      .prepare(
        "SELECT id,kind,supersedes,observed_at,data FROM audit_records WHERE case_id=? ORDER BY observed_at,id",
      )
      .all(caseId)
      .map((r) => ({ ...r, data: JSON.parse(String(r.data)) as AuditRecord }));
  }
}
