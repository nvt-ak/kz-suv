import { createHash } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

const LIMIT = 128;
type Fact = {
  id: string;
  kind: string;
  revision: string | null;
  execution: string | null;
};
/** Opaque, source-qualified locators: never copy operator-controlled evidence strings. */
const ref = (source: string, id: string) =>
  `${source}:${createHash("sha256").update(id).digest("hex")}`;

/** Read-only task projection. No session/time joins, authorization, or workflow authority. */
export function taskEvidenceDossier(
  db: DatabaseSync,
  task: string,
  revision: string,
  revisionOnly = false,
) {
  const query = (sql: string, ...args: SQLInputValue[]) =>
    db.prepare(sql).all(...args);
  const current = (table: string) =>
    `NOT EXISTS (SELECT 1 FROM ${table} newer WHERE newer.supersedes=r.id)`;
  const facts: Record<string, { source: string; fact: Fact }[]> = {};
  const collect = (
    section: string,
    source: string,
    sql: string,
    ...args: SQLInputValue[]
  ) => {
    const rows = query(sql, ...args) as Fact[];
    (facts[section] ??= []).push(...rows.map((fact) => ({ source, fact })));
  };
  const provenance = query(
    `SELECT id,kind,brief_revision AS revision,execution FROM execution_provenance r
    WHERE task=? AND ${current("execution_provenance")} ORDER BY id`,
    task,
  ) as Fact[];
  const bindings = query(
    `SELECT b.id,l.revision FROM omp_execution_bindings b JOIN omp_continuations l ON l.id=b.link_id
    WHERE l.task_id=? ORDER BY b.id`,
    task,
  ) as { id: string; revision: string }[];
  const bound = new Set(bindings.map((b) => b.id));
  // Only IDs carried by task-scoped durable facts are attributable. A KZ-OMP task ID,
  // provider session, observed timestamp, or canonical provider-execution edge is not a task/attempt binding.
  const executions = new Map<
    string,
    { revision: string | null; sources: Set<string> }
  >();
  const execution = (id: string | null, rev: string | null, source: string) => {
    if (!id || (revisionOnly && rev !== revision)) return;
    const key = JSON.stringify([id, rev]);
    const value = executions.get(key) ?? {
      revision: rev,
      sources: new Set<string>(),
    };
    value.sources.add(source);
    executions.set(key, value);
  };
  for (const b of bindings) execution(b.id, b.revision, "continuation");
  for (const p of provenance) {
    execution(p.execution, p.revision, "provenance");
    const section =
      p.kind === "call" || p.kind === "attempt" ? "tools" : "rulesSkills";
    (facts[section] ??= []).push({ source: "execution_provenance", fact: p });
  }
  const usage = query(
    `SELECT r.id,json_extract(record,'$.attribution.briefRevision') AS revision,
    json_extract(record,'$.attribution.executionId') AS execution FROM usage_samples r
    WHERE json_extract(record,'$.attribution.taskId')=? AND ${current("usage_samples")} ORDER BY id`,
    task,
  ) as Fact[];
  for (const u of usage) {
    execution(u.execution, u.revision, "usage");
    (facts.usage ??= []).push({
      source: "usage_samples",
      fact: { ...u, kind: "attributed_sample" },
    });
  }
  collect(
    "usage",
    "usage_observations",
    `SELECT id,'legacy_task_sample' AS kind,NULL AS revision,NULL AS execution
    FROM usage_observations WHERE task_id=? ORDER BY id`,
    task,
  );
  const events = query(
    `SELECT event_id AS id,json_extract(payload,'$.kind') AS kind,
    json_extract(payload,'$.revision') AS revision,json_extract(payload,'$.execution') AS execution
    FROM events WHERE source_id='omp-observed-v1' AND json_extract(payload,'$.taskId')=?
    AND json_extract(payload,'$.kind') IN ('observed_session','observed_tool','observed_usage','observed_turn_end')
    ORDER BY journal_sequence`,
    task,
  ) as Fact[];
  for (const e of events) execution(e.execution, e.revision, "observed_event");
  facts.observations = events.map((fact) => ({ source: "events", fact }));
  // A candidate alone is not a check. This is a recorded conclusive shell pass,
  // not proof of current checkout, unchanged artifact, human review, or acceptance.
  collect(
    "checks",
    "events",
    `SELECT event_id AS id,'conclusive_shell_pass' AS kind,
    json_extract(payload,'$.revision') AS revision,json_extract(payload,'$.execution') AS execution
    FROM events WHERE source_id='omp-observed-v1' AND json_extract(payload,'$.taskId')=?
    AND json_extract(payload,'$.kind')='observed_tool' AND json_extract(payload,'$.outcome')='success'
    AND json_extract(payload,'$.audit.action')='shell' AND json_extract(payload,'$.audit.effect')='none'
    AND json_extract(payload,'$.audit.conclusive')=1 AND json_extract(payload,'$.audit.exitCode')=0
    AND coalesce(json_extract(payload,'$.audit.background'),0)=0
    AND json_array_length(payload,'$.audit.checks')>0
    AND json_extract(payload,'$.audit.checkScope.location') IN ('cwd','repo') ORDER BY journal_sequence`,
    task,
  );
  collect(
    "decisions",
    "task_progress",
    `SELECT cast(sequence AS TEXT) AS id,state AS kind,revision,NULL AS execution
    FROM task_progress WHERE task_id=? AND state IN ('brief_confirmed','revised','human_approval_recorded') ORDER BY sequence`,
    task,
  );
  collect(
    "decisions",
    "approvals",
    `SELECT id,CASE WHEN revoked_at IS NULL THEN 'approval_recorded' ELSE 'approval_revoked' END AS kind,
    revision,NULL AS execution FROM approvals WHERE task_id=? ORDER BY id`,
    task,
  );
  collect(
    "acceptance",
    "task_acceptance",
    `SELECT cast(sequence AS TEXT) AS id,
    stage || CASE WHEN invalidated=1 THEN ':invalidated' ELSE ':recorded' END AS kind,revision,NULL AS execution
    FROM task_acceptance WHERE task_id=? ORDER BY sequence`,
    task,
  );
  for (const table of [
    "quality_observations",
    "quality_cases",
    "quality_assessments",
    "audit_records",
  ]) {
    collect(
      table === "audit_records" ? "audit" : "qualityRework",
      table,
      `SELECT id,'record' AS kind,brief_revision AS revision,execution FROM ${table} r
       WHERE task_id=? AND ${current(table)} ORDER BY id`,
      task,
    );
  }
  for (const table of [
    "quality_findings",
    "assessment_decisions",
    "audit_cases",
    "reviews",
    "tool_calls",
    "instruction_application_claims",
  ]) {
    const section =
      table === "audit_cases"
        ? "audit"
        : table === "tool_calls"
          ? "tools"
          : table === "instruction_application_claims"
            ? "rulesSkills"
            : "qualityRework";
    collect(
      section,
      table,
      `SELECT id,'legacy_task_record' AS kind,NULL AS revision,NULL AS execution FROM ${table} WHERE task_id=? ORDER BY id`,
      task,
    );
  }
  collect(
    "tools",
    "tool_attempts",
    `SELECT a.id,'legacy_attempt' AS kind,NULL AS revision,NULL AS execution
    FROM tool_attempts a JOIN tool_calls c ON c.id=a.tool_call_id WHERE c.task_id=? ORDER BY a.id`,
    task,
  );
  collect(
    "rulesSkills",
    "instruction_exposures",
    `SELECT DISTINCT e.id,'legacy_exposure' AS kind,NULL AS revision,NULL AS execution
    FROM instruction_exposures e JOIN instruction_application_claims c ON c.exposure_id=e.id WHERE c.task_id=? ORDER BY e.id`,
    task,
  );
  collect(
    "rulesSkills",
    "instruction_sources",
    `SELECT DISTINCT s.id,'legacy_source' AS kind,NULL AS revision,NULL AS execution
    FROM instruction_sources s JOIN instruction_exposures e ON e.instruction_source_id=s.id
    JOIN instruction_application_claims c ON c.exposure_id=e.id WHERE c.task_id=? ORDER BY s.id`,
    task,
  );
  collect(
    "rulesSkills",
    "compliance_assessments",
    `SELECT a.id,'legacy_assessment' AS kind,NULL AS revision,NULL AS execution
    FROM compliance_assessments a JOIN instruction_application_claims c ON c.id=a.claim_id WHERE c.task_id=? ORDER BY a.id`,
    task,
  );
  // Explicit case ownership is sufficient to include an opaque case locator, never its narrative.
  collect(
    "audit",
    "audit_case",
    `SELECT DISTINCT case_id AS id,'case' AS kind,NULL AS revision,NULL AS execution
    FROM audit_records WHERE task_id=? ORDER BY case_id`,
    task,
  );
  const sections = Object.fromEntries(
    [
      "observations",
      "tools",
      "decisions",
      "checks",
      "acceptance",
      "rulesSkills",
      "usage",
      "qualityRework",
      "audit",
    ].map((name) => {
      const all = facts[name] ?? [];
      const rows = revisionOnly
        ? all.filter(({ fact }) => fact.revision === revision)
        : all;
      const counts: Record<string, number> = {};
      for (const { source, fact } of rows)
        counts[`${source}:${fact.kind}`] =
          (counts[`${source}:${fact.kind}`] ?? 0) + 1;
      return [
        name,
        {
          coverage: rows.length ? "partial" : "unknown",
          count: rows.length,
          counts,
          truncated: rows.length > LIMIT,
          references: rows.slice(0, LIMIT).map(({ source, fact }) => ({
            ref: ref(source, fact.id),
            kind: fact.kind,
            revisionRef: fact.revision ? ref("revision", fact.revision) : null,
            executionRef: fact.execution
              ? ref("execution", fact.execution)
              : null,
          })),
        },
      ];
    }),
  );
  const executionRows = [...executions].map(([key, value]) => {
    const [id] = JSON.parse(key) as [string, string | null];
    return {
      ref: ref("execution", id),
      revisionRef: value.revision ? ref("revision", value.revision) : null,
      attribution: bound.has(id) ? "continuation_bound" : "legacy_explicit",
      sources: [...value.sources].sort(),
    };
  });
  return {
    version: 1 as const,
    revisionRef: ref("revision", revision),
    scope: revisionOnly ? "revision" : "task",
    limitPerSection: LIMIT,
    coverage: "partial" as const,
    semantics: {
      empty: "unknown_not_absent",
      attribution: "explicit_task_scoped_ids_only",
      legacy: "explicit_evidence_not_admitted_attempt",
      checks: "recorded_pass_not_acceptance",
      quality: "recorded_evidence_only_no_blame_or_quality_score",
      references: "opaque_source_qualified_sha256",
    },
    executions: {
      coverage: executionRows.length ? "partial" : "unknown",
      count: executionRows.length,
      continuationBound: executionRows.filter(
        (r) => r.attribution === "continuation_bound",
      ).length,
      legacyExplicit: executionRows.filter(
        (r) => r.attribution === "legacy_explicit",
      ).length,
      unlinkedEvidence: [...provenance, ...events, ...usage].filter(
        (r) => !r.execution && (!revisionOnly || r.revision === revision),
      ).length,
      truncated: executionRows.length > LIMIT,
      references: executionRows.slice(0, LIMIT),
    },
    sections,
  };
}
