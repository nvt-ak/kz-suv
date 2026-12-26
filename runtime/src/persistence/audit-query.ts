import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { QualityLedger } from "./quality.js";
import { UsageLedger } from "./usage.js";
import {
  taskEvidenceDetails,
  taskEvidenceSummary,
} from "./task-evidence-details.js";

const id = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const cohort = z.strictObject({ task_ids: z.array(id).min(1).max(100) });
const query = z.discriminatedUnion("name", [
  z.strictObject({
    name: z.literal("get_task_evidence"),
    arguments: z.strictObject({ task_id: id, revision: id.optional() }),
  }),
  z.strictObject({
    name: z.literal("get_task_evidence_details"),
    arguments: z.strictObject({
      task_id: id,
      revision: id.optional(),
      limit: z.number().int().min(1).max(128).optional(),
      cursor: z.string().min(1).max(128).optional(),
      reference: z.string().min(1).max(128).optional(),
    }),
  }),
  z.strictObject({
    name: z.literal("trace_incident"),
    arguments: z.strictObject({ incident_id: id }),
  }),
  z.strictObject({
    name: z.literal("compare_cohorts"),
    arguments: z.strictObject({ filters: cohort, baseline: cohort }),
  }),
  z.strictObject({
    name: z.literal("review_instruction_impact"),
    arguments: z.strictObject({ id, version: id, filters: cohort }),
  }),
]);

// Current author or an active member of a room belonging to the task.
export const taskEvidenceAccessSql = `SELECT t.brief_revision AS revision FROM tasks t JOIN task_contracts c
    ON c.task_id=t.id AND c.revision=t.brief_revision WHERE t.id=? AND
    (json_extract(c.contract,'$.author')=? OR EXISTS (
      SELECT 1 FROM rooms r JOIN room_members m ON m.room_id=r.id
      WHERE r.task_id=t.id AND m.actual_identity=? AND m.detached_at IS NULL
    ))`;

export function runAuditQuery(
  db: DatabaseSync,
  actor: string,
  input: unknown,
  dossier: (task: string, revision?: string) => unknown,
): unknown {
  const parsed = query.parse(input);
  const access = db.prepare(taskEvidenceAccessSql);
  const revisionOf = (task: string) =>
    access.get(task, actor, actor)?.revision as string | undefined;
  const requireAccess = (task: string) => {
    const revision = revisionOf(task);
    if (!revision) throw new Error("Task evidence unavailable");
    return revision;
  };
  const tasks = (ids: string[]) =>
    [...new Set(ids)].map((task) => ({ task, revision: requireAccess(task) }));
  const quality = new QualityLedger(db);
  const current = (task: string) => quality.rebuild(task);
  switch (parsed.name) {
    case "get_task_evidence": {
      const args = parsed.arguments;
      const revision = requireAccess(args.task_id);
      const result = dossier(args.task_id, args.revision);
      return {
        ...(result as Record<string, unknown>),
        summary: taskEvidenceSummary(
          db,
          args.task_id,
          args.revision ?? revision,
          args.revision !== undefined,
        ),
      };
    }
    case "get_task_evidence_details": {
      const args = parsed.arguments;
      const revision = args.revision ?? requireAccess(args.task_id);
      requireAccess(args.task_id);
      if (
        !db
          .prepare(
            "SELECT 1 FROM task_contracts WHERE task_id=? AND revision=?",
          )
          .get(args.task_id, revision)
      )
        throw new Error("Task evidence unavailable");
      return taskEvidenceDetails(
        db,
        actor,
        args.task_id,
        revision,
        args.revision !== undefined,
        args.limit ?? 128,
        args.cursor,
        args.reference,
      );
    }
    case "trace_incident": {
      const incident = parsed.arguments.incident_id;
      const taskIds = db
        .prepare(
          `SELECT DISTINCT task_id FROM quality_cases WHERE incident=? ORDER BY task_id`,
        )
        .all(incident);
      const findings = taskIds.flatMap(({ task_id }) => {
        const task = String(task_id);
        if (!revisionOf(task)) return [];
        const { findings, decisions } = current(task);
        return findings
          .filter((f) => f.incident === incident)
          .map((f) => ({
            id: f.id,
            task,
            revision: f.brief_revision,
            candidate: f.candidate,
            execution: f.execution,
            kind: f.kind,
            introduced: f.introduced,
            escaped: f.escaped,
            coverage: f.coverage,
            decision:
              decisions.find((d) => d.kind === "finding" && d.subject === f.id)
                ?.status ?? null,
          }));
      });
      return {
        incident,
        findings,
        verifiedFix: null,
        coverage: findings.length ? "partial" : "unknown",
      };
    }
    case "compare_cohorts": {
      const { filters, baseline } = parsed.arguments;
      const usage = new UsageLedger(db).rebuild().tasks;
      const measure = (ids: string[]) => {
        const stage =
          db.prepare(`SELECT candidate,stage FROM task_acceptance WHERE task_id=? AND revision=?
          AND invalidated=0 ORDER BY sequence`);
        let accepted = 0,
          withReviewEvidence = 0,
          withQualityEvidence = 0,
          withRejectionEvidence = 0;
        let withUsage = 0,
          usageSamples = 0;
        const cost = {
          billed: new Map<string, number>(),
          estimate: new Map<string, number>(),
        };
        const incidents = new Set<string>();
        for (const { task, revision } of tasks(ids)) {
          const rows = stage.all(task, revision);
          const total = usage[task];
          if (total?.samples) {
            withUsage++;
            usageSamples += total.samples;
            for (const kind of ["billed", "estimate"] as const)
              for (const [currency, amount] of Object.entries(total[kind]))
                cost[kind].set(
                  currency,
                  (cost[kind].get(currency) ?? 0) + amount,
                );
          }
          if (rows.some((r) => r.stage === "human_accepted")) accepted++;
          const record = current(task);
          const decisions = record.decisions.filter(
            (d) => d.brief_revision === revision && d.status === "confirmed",
          );
          const rejected = decisions.some((d) => d.kind === "rejection");
          if (rejected) withRejectionEvidence++;
          if (
            rejected ||
            rows.some(
              (r) =>
                r.stage === "technical_accepted" ||
                r.stage === "human_accepted",
            )
          )
            withReviewEvidence++;
          if (
            record.observations.some((r) => r.brief_revision === revision) ||
            decisions.some((d) => d.kind === "finding")
          )
            withQualityEvidence++;
          for (const finding of record.findings) {
            if (
              finding.kind === "defect" &&
              finding.introduced === "regression" &&
              finding.brief_revision === revision &&
              decisions.some(
                (d) => d.kind === "finding" && d.subject === finding.id,
              )
            )
              incidents.add(String(finding.incident));
          }
        }
        return {
          tasks: new Set(ids).size,
          accepted,
          withReviewEvidence,
          withQualityEvidence,
          withRejectionEvidence,
          confirmedRegressions: incidents.size,
          observedTaskUsage: {
            tasks: withUsage,
            samples: usageSamples,
            billedMicros: Object.fromEntries(cost.billed),
            estimatedMicros: Object.fromEntries(cost.estimate),
            scope: "all-attributed-revisions",
            coverage: withUsage ? "partial" : "unknown",
          },
          firstPassAcceptance: null,
          costToAcceptance: null,
          escapedDefectRate: null,
          agentReworkRate: null,
          coverage:
            withReviewEvidence || withQualityEvidence || withUsage
              ? "partial"
              : "unknown",
        };
      };
      if (filters.task_ids.some((task) => baseline.task_ids.includes(task)))
        throw new Error("Audit cohorts must not overlap");
      return {
        current: measure(filters.task_ids),
        baseline: measure(baseline.task_ids),
        causalEffect: null,
      };
    }
    case "review_instruction_impact": {
      const { id: instruction, version, filters } = parsed.arguments;
      const exposures =
        db.prepare(`SELECT e.id,e.coverage,json_extract(e.data,'$.level') AS level FROM execution_provenance e
        JOIN execution_provenance s ON s.id=json_extract(e.data,'$.sourceVersionId') AND s.kind='source'
        WHERE e.task=? AND e.brief_revision=? AND e.kind='exposure' AND s.subject=?
          AND (s.id=? OR json_extract(s.data,'$.revision')=? OR json_extract(s.data,'$.hash')=?)
          AND NOT EXISTS(SELECT 1 FROM execution_provenance n WHERE n.supersedes=e.id)`);
      const assess =
        db.prepare(`SELECT r.kind,json_extract(r.data,'$.verdict') AS verdict,count(*) AS total
        FROM execution_provenance r WHERE r.task=? AND r.brief_revision=? AND r.kind='compliance'
        AND json_extract(r.data,'$.exposureId')=? AND json_extract(r.data,'$.decision')='confirmed'
        AND NOT EXISTS(SELECT 1 FROM execution_provenance n WHERE n.supersedes=r.id)
        GROUP BY r.kind,verdict`);
      const selected = tasks(filters.task_ids);
      const verdicts = new Map<string, number>();
      let exposed = 0,
        loaded = 0;
      const references: { id: unknown; level: unknown; coverage: unknown }[] =
        [];
      for (const { task, revision } of selected)
        for (const row of exposures.all(
          task,
          revision,
          instruction,
          version,
          version,
          version,
        )) {
          exposed++;
          if (row.level === "loaded" || row.level === "context_injected")
            loaded++;
          if (references.length < 128)
            references.push({
              id: row.id,
              level: row.level,
              coverage: row.coverage,
            });
          for (const assessment of assess.all(task, revision, row.id!)) {
            const verdict = String(assessment.verdict);
            verdicts.set(
              verdict,
              (verdicts.get(verdict) ?? 0) + Number(assessment.total),
            );
          }
        }
      return {
        instruction,
        version,
        tasks: selected.length,
        exposed,
        loaded,
        references,
        truncated: exposed > references.length,
        confirmedComplianceVerdicts: Object.fromEntries(verdicts),
        causalEffect: null,
        coverage: exposed ? "partial" : "unknown",
      };
    }
  }
}
