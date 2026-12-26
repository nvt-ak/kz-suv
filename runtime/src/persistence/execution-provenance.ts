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
  task?: string;
  briefRevision?: string;
  assignment?: string;
  execution?: string;
  candidate?: string;
  source: string;
  sourceIdentity?: string;
  evidence: string;
  observedAt: string;
  occurredAt?: string;
  coverage: Coverage;
  supersedes?: string;
};
export type ToolCall = Identity & {
  kind: "call";
  subject: string;
  tool: string;
  version?: string;
  operation: string;
  audit?: ToolAudit;
};
type ToolAttempt = Identity & {
  kind: "attempt";
  subject: string;
  call: string;
  attempt: number;
  startedAt?: string;
  endedAt?: string;
  outcome: "success" | "failure" | "uncertain";
  error?:
    | "invalid_arguments"
    | "permission_denied"
    | "timeout"
    | "transport"
    | "execution"
    | "output_contract";
  attribution?:
    | "agent_misuse"
    | "tool_defect"
    | "environment"
    | "safety_success"
    | "unknown";
  retryOf?: string;
  commandAttempt?: string;
  nativeCorrelation?: string;
};
type InstructionSource = Identity & {
  kind: "source";
  subject: string;
  instructionKind: "skill" | "rule";
  reference: string;
  revision?: string;
  hash?: string;
  scope: string;
  precedence?: string;
  overrideEvidence?: string;
};
type Exposure = Identity & {
  kind: "exposure";
  subject: string;
  instruction: string;
  sourceVersionId: string;
  level: "available" | "loaded" | "context_injected";
};
type Claim = Identity & {
  kind: "claim";
  subject: string;
  instruction: string;
  action: string;
};
type Compliance = Identity & {
  kind: "compliance";
  subject: string;
  instruction: string;
  obligation: string;
  action: string;
  assessor: string;
  rationale: string;
  decision: "confirmed" | "disputed" | "dismissed";
  verdict: "compliant" | "violation" | "unresolved" | "valid_override";
  sourceVersionId: string;
  exposureId: string;
  actionId: string;
  submittedBy: string;
  precedenceExposureId?: string;
  overrideDecisionId?: string;
};
type Effectiveness = Identity & {
  kind: "effectiveness";
  subject: string;
  instruction: string;
  outcome: string;
  assessor: string;
  method: string;
  sampleSize: number;
  cohort: string;
  verdict:
    | "unknown"
    | "association"
    | "verified_prevention"
    | "verified_detection"
    | "rework"
    | "overhead";
  rationale: string;
  uncertainty: string;
  outcomeEvidence?: string;
};
type Interpretation = Identity & {
  kind: "interpretation";
  subject: string;
  call: string;
  assessor: string;
  rationale: string;
  verdict: "correct" | "misinterpreted" | "unresolved";
};
export type ProvenanceRecord =
  | ToolCall
  | ToolAttempt
  | InstructionSource
  | Exposure
  | Claim
  | Compliance
  | Effectiveness
  | Interpretation;
type ReviewTarget = {
  task: string;
  exposureId: string;
  actionId: string;
  obligation: string;
};
export type ComplianceAssessment = ReviewTarget &
  Pick<
    Compliance,
    "action" | "assessor" | "rationale" | "decision" | "verdict" | "evidence"
  > & {
    precedenceExposureId?: string | undefined;
    overrideDecisionId?: string | undefined;
    supersedes?: string | undefined;
  };
type Row = {
  id: string;
  kind: ProvenanceRecord["kind"];
  subject: string;
  supersedes: string | null;
  task: string | null;
  brief_revision: string | null;
  assignment: string | null;
  execution: string | null;
  candidate: string | null;
  source: string;
  source_identity: string | null;
  evidence: string;
  observed_at: string;
  occurred_at: string | null;
  coverage: Coverage;
  data: string;
};
const need = (s: string | undefined): void => {
  if (!s?.trim()) throw new Error("Provenance identity/evidence required");
};

export class ExecutionProvenance {
  constructor(private readonly db: DatabaseSync) {}

  record(v: ProvenanceRecord): string {
    for (const s of [v.subject, v.source, v.evidence, v.observedAt]) need(s);
    if (v.kind === "call") {
      need(v.tool);
      need(v.operation);
    }
    if (v.kind === "source") {
      need(v.reference);
      need(v.scope);
      if (!v.revision && !v.hash)
        throw new Error("Instruction revision or hash required");
    }
    if (v.kind === "exposure" || v.kind === "compliance") {
      const version = this.row("source", v.sourceVersionId);
      if (
        !version ||
        version.subject !== v.instruction ||
        version.task !== v.task
      )
        throw new Error("Instruction source version not recorded for task");
    }
    if (v.kind === "claim" || v.kind === "effectiveness") {
      need(v.instruction);
      if (!this.current("source", v.instruction))
        throw new Error("Instruction source not recorded");
    }
    if (v.kind === "attempt") {
      const callRow = this.db
        .prepare(
          "SELECT * FROM execution_provenance WHERE kind='call' AND subject=? AND task=? AND brief_revision IS ? AND execution IS ? AND NOT EXISTS (SELECT 1 FROM execution_provenance next WHERE next.supersedes=execution_provenance.id)",
        )
        .get(
          v.call,
          v.task ?? null,
          v.briefRevision ?? null,
          v.execution ?? null,
        ) as Row | undefined;
      if (!Number.isSafeInteger(v.attempt) || v.attempt < 1 || !callRow)
        throw new Error("Tool call/attempt required");
      const previous = this.db
        .prepare(
          `SELECT id,subject,data FROM execution_provenance r WHERE kind='attempt' AND task IS ? AND brief_revision IS ? AND execution IS ? AND NOT EXISTS
    (SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id)`,
        )
        .all(
          callRow.task ?? null,
          callRow.brief_revision ?? null,
          callRow.execution ?? null,
        ) as { id: string; subject: string; data: string }[];
      if (
        previous.some((r) => {
          const a = JSON.parse(r.data) as ToolAttempt;
          return (
            a.call === v.call &&
            a.attempt === v.attempt &&
            r.id !== v.supersedes
          );
        })
      )
        throw new Error("Attempt number already recorded");
      if (
        previous.some((r) => r.subject === v.subject && r.id !== v.supersedes)
      )
        throw new Error("Attempt identity already recorded");
      if (v.attempt > 1 && !v.retryOf)
        throw new Error("Retry requires preceding attempt");
      if (
        v.retryOf &&
        !previous.some((r) => {
          const a = JSON.parse(r.data) as ToolAttempt;
          return (
            a.call === v.call &&
            r.subject === v.retryOf &&
            a.attempt === v.attempt - 1
          );
        })
      )
        throw new Error("Retry chain must follow same call in order");
      if (
        v.commandAttempt &&
        !this.db
          .prepare("SELECT 1 FROM command_attempts WHERE id=?")
          .get(v.commandAttempt)
      )
        throw new Error("Mediated attempt not recorded");
      if (v.error === "timeout" && !v.commandAttempt && !v.nativeCorrelation)
        throw new Error("Timeout provenance required");
      if (v.commandAttempt && v.nativeCorrelation)
        throw new Error("Conflicting timeout provenance");
      if (
        v.error === "permission_denied" &&
        v.attribution === "agent_misuse" &&
        !v.evidence
      )
        throw new Error("Attribution requires evidence");
    }
    if (v.kind === "compliance") {
      for (const s of [v.obligation, v.action, v.assessor, v.rationale])
        need(s);
      if (v.verdict === "valid_override" && !v.overrideDecisionId)
        throw new Error("Override decision required");
      if (v.verdict === "violation" && !v.precedenceExposureId)
        throw new Error("Precedence exposure required");
    }
    if (v.kind === "effectiveness") {
      for (const s of [
        v.outcome,
        v.assessor,
        v.method,
        v.cohort,
        v.rationale,
        v.uncertainty,
      ])
        need(s);
      if (!Number.isSafeInteger(v.sampleSize) || v.sampleSize < 0)
        throw new Error("Invalid sample size");
      if (
        v.verdict !== "unknown" &&
        v.verdict !== "association" &&
        !v.outcomeEvidence
      )
        throw new Error("Verified outcome evidence required");
    }
    if (v.kind === "interpretation" && !this.current("call", v.call))
      throw new Error("Tool call not recorded");
    const old = v.supersedes
      ? (this.db
          .prepare("SELECT kind,subject FROM execution_provenance WHERE id=?")
          .get(v.supersedes) as { kind: string; subject: string } | undefined)
      : undefined;
    if (v.supersedes && (old?.kind !== v.kind || old.subject !== v.subject))
      throw new Error("Invalid correction target");
    const id = randomUUID();
    const {
      kind,
      subject,
      supersedes,
      task,
      briefRevision,
      assignment,
      execution,
      candidate,
      source,
      sourceIdentity,
      evidence,
      observedAt,
      occurredAt,
      coverage,
      ...data
    } = v;
    this.db
      .prepare(
        `INSERT INTO execution_provenance(id,kind,subject,supersedes,task,brief_revision,assignment,execution,candidate,source,source_identity,evidence,observed_at,occurred_at,coverage,data)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        kind,
        subject,
        supersedes ?? null,
        task ?? null,
        briefRevision ?? null,
        assignment ?? null,
        execution ?? null,
        candidate ?? null,
        source,
        sourceIdentity ?? null,
        evidence,
        observedAt,
        occurredAt ?? null,
        coverage,
        JSON.stringify(data),
      );
    return id;
  }

  private row(kind: Row["kind"], id: string): Row | undefined {
    return this.db
      .prepare("SELECT * FROM execution_provenance WHERE kind=? AND id=?")
      .get(kind, id) as Row | undefined;
  }

  private sameExecution(a: Row, b: Row): boolean {
    return (
      a.task === b.task &&
      a.brief_revision === b.brief_revision &&
      a.assignment === b.assignment &&
      a.execution === b.execution
    );
  }

  private delivered(id: string, task: string) {
    const row = this.row("exposure", id);
    if (
      !row ||
      row.task !== task ||
      !row.brief_revision ||
      !row.execution ||
      row.coverage !== "observed"
    )
      throw new Error("Complete instruction exposure not recorded for task");
    const data = JSON.parse(row.data) as Exposure;
    const version =
      data.sourceVersionId && this.row("source", data.sourceVersionId);
    if (
      !version ||
      version.task !== task ||
      version.subject !== data.instruction ||
      (data.level !== "loaded" && data.level !== "context_injected")
    )
      throw new Error("Version-pinned instruction delivery required");
    return {
      row,
      data,
      revision: row.brief_revision,
      execution: row.execution,
    };
  }

  private review(target: ReviewTarget) {
    const exposure = this.delivered(target.exposureId, target.task);
    const action = this.row("attempt", target.actionId);
    if (
      !action ||
      action.coverage !== "observed" ||
      !this.sameExecution(exposure.row, action)
    )
      throw new Error(
        "Observed action must belong to the same execution and brief revision",
      );
    return exposure;
  }

  private overrideScope(target: ReviewTarget): string {
    return JSON.stringify([
      target.exposureId,
      target.actionId,
      target.obligation,
    ]);
  }

  /** Explicit authority decision, separate from submission of a review. */
  authorizeOverride(
    target: ReviewTarget & { rationale: string },
    principal: string,
  ): string {
    const { revision } = this.review(target);
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO approvals(id,task_id,actor_identity,action,scope,revision,granted_at)
   VALUES (?,?,?,'rule.override',?,?,?)`,
      )
      .run(
        id,
        target.task,
        principal,
        JSON.stringify({
          target: this.overrideScope(target),
          rationale: target.rationale,
        }),
        revision,
        new Date().toISOString(),
      );
    return id;
  }

  /** Records a submitted assessment; a named reviewer is not an authenticated identity. */
  assess(input: ComplianceAssessment, principal: string): string {
    const {
      task,
      supersedes,
      precedenceExposureId,
      overrideDecisionId,
      ...assessment
    } = input;
    const { row, data, revision, execution } = this.review(input);
    if (precedenceExposureId) {
      const precedence = this.delivered(precedenceExposureId, task);
      if (
        !this.sameExecution(row, precedence.row) ||
        precedence.data.instruction === data.instruction
      )
        throw new Error(
          "Precedence evidence must reference a different instruction in the same execution",
        );
    }
    if (
      overrideDecisionId &&
      !this.db
        .prepare(
          `SELECT 1 FROM approvals WHERE id=? AND task_id=?
   AND revision=? AND action='rule.override' AND json_extract(scope,'$.target')=? AND revoked_at IS NULL`,
        )
        .get(overrideDecisionId, task, revision, this.overrideScope(input))
    )
      throw new Error("Scoped override decision required");
    const subject = `compliance:${createHash("sha256")
      .update(
        JSON.stringify([
          task,
          revision,
          row.assignment,
          execution,
          data.sourceVersionId,
          assessment.obligation,
        ]),
      )
      .digest("hex")}`;
    const current = this.currentRecord("compliance", subject);
    if (
      supersedes
        ? current?.id !== supersedes ||
          current.data.exposureId !== assessment.exposureId ||
          current.data.actionId !== assessment.actionId
        : current
    )
      throw new Error(
        "Assessment correction must target the current verdict and its original evidence",
      );
    return this.record({
      ...assessment,
      kind: "compliance",
      subject,
      task,
      briefRevision: revision,
      execution,
      instruction: data.instruction,
      sourceVersionId: data.sourceVersionId,
      submittedBy: principal,
      ...(row.assignment ? { assignment: row.assignment } : {}),
      ...(precedenceExposureId ? { precedenceExposureId } : {}),
      ...(overrideDecisionId ? { overrideDecisionId } : {}),
      ...(supersedes ? { supersedes } : {}),
      source: `operator:${principal}`,
      observedAt: new Date().toISOString(),
      coverage: "partial",
    });
  }

  currentRecord(
    kind: Row["kind"],
    subject: string,
  ): { id: string; data: Record<string, unknown> } | undefined {
    const row = this.db
      .prepare(
        `SELECT id,data FROM execution_provenance r WHERE r.kind=? AND r.subject=?
    AND NOT EXISTS(SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id)`,
      )
      .get(kind, subject) as { id: string; data: string } | undefined;
    return row
      ? { id: row.id, data: JSON.parse(row.data) as Record<string, unknown> }
      : undefined;
  }

  private current(kind: Row["kind"], subject: string): boolean {
    return !!this.currentRecord(kind, subject);
  }

  project(task: string) {
    const rows = this.db
      .prepare(
        `SELECT * FROM execution_provenance r WHERE r.task=? AND (r.kind='source' OR NOT EXISTS
   (SELECT 1 FROM execution_provenance next WHERE next.supersedes=r.id))`,
      )
      .all(task) as unknown as Row[];
    const byKind = <K extends ProvenanceRecord["kind"]>(kind: K) =>
      rows
        .filter((r) => r.kind === kind)
        .map((r) => ({
          ...r,
          ...(JSON.parse(r.data) as Extract<ProvenanceRecord, { kind: K }>),
        }));
    const calls = byKind("call"),
      attempts = byKind("attempt"),
      sources = byKind("source");
    const exposures = byKind("exposure"),
      claims = byKind("claim"),
      compliance = byKind("compliance");
    const effectiveness = byKind("effectiveness"),
      interpretations = byKind("interpretation");
    const sameScope = (
      left: { brief_revision?: string | null; execution?: string | null },
      right: { brief_revision?: string | null; execution?: string | null },
    ) =>
      left.brief_revision === right.brief_revision &&
      left.execution === right.execution;
    const attemptsFor = (call: (typeof calls)[number]) =>
      attempts.filter((a) => a.call === call.subject && sameScope(a, call));
    const observed = calls.filter((c) => c.coverage === "observed");
    const coverage: Coverage =
      !rows.length || rows.some((r) => r.coverage === "unknown")
        ? "unknown"
        : rows.some((r) => r.coverage === "partial")
          ? "partial"
          : "observed";
    return {
      calls,
      attempts,
      sources,
      exposures,
      claims,
      compliance,
      effectiveness,
      interpretations,
      audit: auditExecution(
        calls.map((c) => ({
          id: c.id,
          subject: c.subject,
          tool: c.tool,
          briefRevision: c.brief_revision,
          execution: c.execution,
          audit: c.audit,
        })),
        attempts.map((a) => ({
          call: a.call,
          attempt: a.attempt,
          startedAt: a.startedAt,
          endedAt: a.endedAt,
          outcome: a.outcome,
          briefRevision: a.brief_revision,
          execution: a.execution,
        })),
      ),
      summary: {
        observedCalls: observed.length,
        observedAttempts: attempts.filter((a) => a.coverage === "observed")
          .length,
        firstAttemptSuccess: observed.filter((c) =>
          attemptsFor(c).some(
            (a) => a.attempt === 1 && a.outcome === "success",
          ),
        ).length,
        retryRecovery: observed.filter((c) =>
          attemptsFor(c).some((a) => a.attempt > 1 && a.outcome === "success"),
        ).length,
        unresolved: observed.filter(
          (c) =>
            !attemptsFor(c).some((a) => a.outcome === "success") &&
            attemptsFor(c).some((a) => a.outcome === "uncertain"),
        ).length,
        denominator: observed.length,
        coverage,
        blockedMs: attempts.reduce(
          (sum, a) =>
            sum +
            (a.startedAt && a.endedAt && a.outcome === "failure"
              ? Math.max(0, Date.parse(a.endedAt) - Date.parse(a.startedAt))
              : 0),
          0,
        ),
      },
    };
  }
}
