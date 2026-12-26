import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ExecutionProvenance } from "./execution-provenance.js";

const ref = (source: string, id: string) =>
  `${source}:${createHash("sha256").update(id).digest("hex")}`;
const known = (value: unknown, options: readonly string[]) =>
  typeof value === "string" && options.includes(value) ? value : null;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const tables = [
  "quality_observations",
  "quality_cases",
  "quality_assessments",
  "audit_records",
] as const;
const legacy = [
  "quality_findings",
  "assessment_decisions",
  "audit_cases",
  "reviews",
  "tool_calls",
  "instruction_application_claims",
] as const;
// Branches are task scoped; all operator-controlled content is discarded at projection.
const parts = [
  `SELECT 'execution_provenance' source,id,kind,brief_revision revision,execution,
   CASE WHEN kind='call' THEN json_set(data,'$.call',subject,'$.candidate',candidate,'$.outcome',(
     SELECT json_extract(a.data,'$.outcome') FROM execution_provenance a
     WHERE a.kind='attempt' AND a.task=r.task AND a.brief_revision IS r.brief_revision
       AND a.execution IS r.execution AND json_extract(a.data,'$.call')=r.subject
       AND NOT EXISTS (SELECT 1 FROM execution_provenance n WHERE n.supersedes=a.id)
     ORDER BY json_extract(a.data,'$.attempt') DESC,a.id DESC LIMIT 1))
   WHEN kind='attempt' THEN json_patch(json_set(data,'$.candidate',candidate),coalesce((
     SELECT json_object('audit',json_extract(c.data,'$.audit'),'tool',json_extract(c.data,'$.tool'),
       'candidate',coalesce(r.candidate,c.candidate))
     FROM execution_provenance c WHERE c.kind='call' AND c.task=r.task
       AND c.brief_revision IS r.brief_revision AND c.execution IS r.execution
       AND c.subject=json_extract(r.data,'$.call')
       AND NOT EXISTS (SELECT 1 FROM execution_provenance n WHERE n.supersedes=c.id)
     ORDER BY c.id LIMIT 1),'{}')) ELSE json_set(data,'$.candidate',candidate) END payload
   FROM execution_provenance r WHERE task=? AND NOT EXISTS (SELECT 1 FROM execution_provenance n WHERE n.supersedes=r.id)`,
  `SELECT 'events' source,event_id id,json_extract(payload,'$.kind') kind,json_extract(payload,'$.revision') revision,json_extract(payload,'$.execution') execution,payload FROM events WHERE source_id='omp-observed-v1' AND json_extract(payload,'$.taskId')=? AND json_extract(payload,'$.kind') IN ('observed_session','observed_tool','observed_usage','observed_turn_end')`,
  `SELECT 'usage_samples' source,id,'attributed_sample' kind,json_extract(record,'$.attribution.briefRevision') revision,json_extract(record,'$.attribution.executionId') execution,NULL payload FROM usage_samples r WHERE json_extract(record,'$.attribution.taskId')=? AND NOT EXISTS (SELECT 1 FROM usage_samples n WHERE n.supersedes=r.id)`,
  `SELECT 'usage_observations' source,id,'legacy_task_sample' kind,NULL revision,NULL execution,NULL payload FROM usage_observations WHERE task_id=?`,
  `SELECT 'task_progress' source,cast(sequence AS TEXT) id,state kind,revision,NULL execution,NULL payload FROM task_progress WHERE task_id=? AND state IN ('brief_confirmed','revised','human_approval_recorded')`,
  `SELECT 'approvals' source,id,CASE WHEN revoked_at IS NULL THEN 'approval_recorded' ELSE 'approval_revoked' END kind,revision,NULL execution,NULL payload FROM approvals WHERE task_id=?`,
  `SELECT 'task_acceptance' source,cast(sequence AS TEXT) id,stage kind,revision,NULL execution,json_object('candidate',candidate,'invalidated',invalidated) payload FROM task_acceptance WHERE task_id=?`,
  ...tables.map(
    (t) =>
      `SELECT '${t}' source,id,'record' kind,brief_revision revision,execution,NULL payload FROM ${t} r WHERE task_id=? AND NOT EXISTS (SELECT 1 FROM ${t} n WHERE n.supersedes=r.id)`,
  ),
  ...legacy.map(
    (t) =>
      `SELECT '${t}' source,id,'legacy_task_record' kind,NULL revision,NULL execution,NULL payload FROM ${t} WHERE task_id=?`,
  ),
  `SELECT 'tool_attempts' source,a.id,'legacy_attempt' kind,NULL revision,NULL execution,NULL payload FROM tool_attempts a JOIN tool_calls c ON c.id=a.tool_call_id WHERE c.task_id=?`,
  `SELECT DISTINCT 'instruction_exposures' source,e.id,'legacy_exposure' kind,NULL revision,NULL execution,NULL payload FROM instruction_exposures e JOIN instruction_application_claims c ON c.exposure_id=e.id WHERE c.task_id=?`,
  `SELECT DISTINCT 'instruction_sources' source,s.id,'legacy_source' kind,NULL revision,NULL execution,NULL payload FROM instruction_sources s JOIN instruction_exposures e ON e.instruction_source_id=s.id JOIN instruction_application_claims c ON c.exposure_id=e.id WHERE c.task_id=?`,
  `SELECT DISTINCT 'compliance_assessments' source,a.id,'legacy_assessment' kind,NULL revision,NULL execution,NULL payload FROM compliance_assessments a JOIN instruction_application_claims c ON c.id=a.claim_id WHERE c.task_id=?`,
  `SELECT DISTINCT 'audit_case' source,case_id id,'case' kind,NULL revision,NULL execution,NULL payload FROM audit_records WHERE task_id=?`,
  `SELECT 'contract_acceptance' source,task_id || ':' || revision id,'acceptance' kind,revision,NULL execution,NULL payload FROM task_contracts WHERE task_id=? AND length(json_extract(contract,'$.acceptance'))>0`,
  `SELECT 'contract_artifact' source,c.task_id || ':' || c.revision || ':' || a.key id,'artifact' kind,c.revision,NULL execution,NULL payload FROM task_contracts c JOIN json_each(c.contract,'$.artifacts') a WHERE c.task_id=?`,
];
type Row = {
  source: string;
  id: string;
  kind: string;
  revision: string | null;
  execution: string | null;
  payload: string | null;
};
interface Item {
  ref: string;
  source: string;
  kind: string;
  revisionRef: string | null;
  executionRef: string | null;
  tool?: string | null;
  action?: string | null;
  effect?: string | null;
  outcome?: string | null;
  checks?: string[];
  checkResult?: "pass" | "fail" | "unknown" | null;
  exitCode?: number | null;
  foreground?: boolean | null;
  conclusive?: boolean | null;
  scope?: string | null;
  instructionKind?: string | null;
  level?: string | null;
  callRef?: string | null;
  candidateRef?: string | null;
  durationMs?: number | null;
  risks?: string[];
  targets?: { ref: string; location: string | null }[];
  invalidated?: boolean;
}
function project(row: Row): Item {
  let payload: Record<string, unknown> = {};
  try {
    payload = object(JSON.parse(String(row.payload)));
  } catch {
    /* No structured payload. */
  }
  const audit = object(payload.audit);
  const outcome = known(payload.outcome, ["success", "failure", "uncertain"]);
  const checks = Array.isArray(audit.checks)
    ? audit.checks
        .filter(
          (x): x is string =>
            typeof x === "string" &&
            ["test", "build", "lint", "typecheck"].includes(x),
        )
        .slice(0, 4)
    : [];
  const exitCode =
    typeof audit.exitCode === "number" && Number.isSafeInteger(audit.exitCode)
      ? audit.exitCode
      : null;
  const result =
    outcome === "failure"
      ? "fail"
      : audit.background === true || outcome !== "success"
        ? "unknown"
        : checks.length
          ? audit.conclusive === true && exitCode !== null
            ? exitCode === 0
              ? "pass"
              : "fail"
            : "unknown"
          : "pass";
  return {
    ref: ref(row.source, row.id),
    source: row.source,
    kind:
      known(row.kind, [
        "call",
        "attempt",
        "source",
        "exposure",
        "claim",
        "compliance",
        "effectiveness",
        "interpretation",
        "observed_session",
        "observed_tool",
        "observed_usage",
        "observed_turn_end",
        "attributed_sample",
        "legacy_task_sample",
        "brief_confirmed",
        "revised",
        "human_approval_recorded",
        "approval_recorded",
        "approval_revoked",
        "turn_ended",
        "result_received",
        "artifact_verified",
        "technical_accepted",
        "human_accepted",
        "record",
        "legacy_task_record",
        "legacy_attempt",
        "legacy_exposure",
        "legacy_source",
        "legacy_assessment",
        "case",
        "acceptance",
        "artifact",
      ]) ?? "unknown",
    revisionRef: row.revision ? ref("revision", row.revision) : null,
    executionRef: row.execution ? ref("execution", row.execution) : null,
    ...((row.source === "events" && row.kind === "observed_tool") ||
    (row.source === "execution_provenance" &&
      ["call", "attempt"].includes(row.kind))
      ? {
          tool: known(payload.toolName ?? payload.tool, [
            "bash",
            "read",
            "edit",
            "write",
            "grep",
            "glob",
            "eval",
            "todo",
            "lsp",
            "ast_edit",
          ]),
          callRef:
            typeof payload.call === "string" ? ref("call", payload.call) : null,
          candidateRef:
            typeof payload.candidate === "string"
              ? ref("candidate", payload.candidate)
              : null,
          durationMs:
            typeof payload.startedAt === "string" &&
            typeof payload.endedAt === "string" &&
            Number.isFinite(Date.parse(payload.startedAt)) &&
            Number.isFinite(Date.parse(payload.endedAt)) &&
            Date.parse(payload.endedAt) >= Date.parse(payload.startedAt)
              ? Date.parse(payload.endedAt) - Date.parse(payload.startedAt)
              : null,
          risks: Array.isArray(audit.risks)
            ? audit.risks
                .filter(
                  (x): x is string =>
                    typeof x === "string" &&
                    ["destructive", "deploy", "git_push"].includes(x),
                )
                .slice(0, 3)
            : [],
          targets: Array.isArray(audit.targets)
            ? audit.targets
                .slice(0, 16)
                .map(object)
                .filter(
                  (t) =>
                    typeof t.path === "string" &&
                    (t.location === "cwd" || t.location === "repo"),
                )
                .map((t) => ({
                  ref: ref("target", String(t.path)),
                  location: known(t.location, ["cwd", "repo"]),
                }))
            : [],
          action: known(audit.action, [
            "read",
            "search",
            "edit",
            "shell",
            "other",
          ]),
          effect: known(audit.effect, ["none", "write", "unknown"]),
          outcome,
          checks,
          checkResult: checks.length ? result : null,
          exitCode,
          foreground:
            audit.background === true
              ? false
              : audit.background === false
                ? true
                : null,
          conclusive:
            typeof audit.conclusive === "boolean" ? audit.conclusive : null,
          scope: known(object(audit.checkScope).location, [
            "cwd",
            "repo",
            "outside",
          ]),
        }
      : {}),
    ...(row.source === "task_acceptance"
      ? {
          candidateRef:
            typeof payload.candidate === "string"
              ? ref("candidate", payload.candidate)
              : null,
          invalidated: payload.invalidated === 1,
        }
      : {}),
    ...(row.source === "execution_provenance" && row.kind === "source"
      ? { instructionKind: known(payload.instructionKind, ["skill", "rule"]) }
      : {}),
    ...(row.source === "execution_provenance" && row.kind === "exposure"
      ? {
          level: known(payload.level, [
            "available",
            "loaded",
            "context_injected",
          ]),
        }
      : {}),
  };
}
function* rows(
  db: DatabaseSync,
  task: string,
  revision: string,
  revisionOnly: boolean,
): Generator<Row> {
  const sql = `SELECT * FROM (${parts.join(" UNION ALL ")}) ${revisionOnly ? "WHERE revision=?" : ""} ORDER BY source,id`;
  const args = parts.map(() => task);
  if (revisionOnly) args.push(revision);
  yield* db.prepare(sql).iterate(...args) as unknown as Iterable<Row>;
}
const MAX_ITEMS = 4096,
  MAX_SNAPSHOTS = 32,
  TTL = 5 * 60_000;
type Snapshot = {
  db: DatabaseSync;
  actor: string;
  task: string;
  revision: string;
  revisionOnly: boolean;
  reference: string | undefined;
  limit: number;
  items: Item[];
  total: number;
  expires: number;
};
const snapshots = new Map<string, Snapshot>();
const cursors = new Map<string, { snapshot: string; offset: number }>();
function prune() {
  const now = Date.now();
  for (const [key, value] of snapshots)
    if (value.expires <= now) snapshots.delete(key);
  for (const [key, value] of cursors)
    if (!snapshots.has(value.snapshot)) cursors.delete(key);
}
export function taskEvidenceDetails(
  db: DatabaseSync,
  actor: string,
  task: string,
  revision: string,
  revisionOnly: boolean,
  limit: number,
  cursor?: string,
  reference?: string,
) {
  prune();
  let snapshot: Snapshot | undefined,
    key: string,
    offset = 0;
  if (cursor) {
    const token = cursors.get(cursor);
    snapshot = token && snapshots.get(token.snapshot);
    if (
      !token ||
      !snapshot ||
      snapshot.db !== db ||
      snapshot.actor !== actor ||
      snapshot.task !== task ||
      snapshot.revision !== revision ||
      snapshot.revisionOnly !== revisionOnly ||
      snapshot.reference !== reference ||
      snapshot.limit !== limit
    )
      throw new Error("Evidence cursor invalid or expired");
    key = token.snapshot;
    offset = token.offset;
  } else {
    const items: Item[] = [];
    let total = 0;
    for (const row of rows(db, task, revision, revisionOnly)) {
      if (
        reference &&
        ref(row.source, row.id) !== reference &&
        (!row.execution || ref("execution", row.execution) !== reference)
      )
        continue;
      total++;
      if (items.length < MAX_ITEMS) items.push(project(row));
    }
    if (snapshots.size >= MAX_SNAPSHOTS)
      snapshots.delete(snapshots.keys().next().value!);
    key = randomBytes(24).toString("base64url");
    snapshot = {
      db,
      actor,
      task,
      revision,
      revisionOnly,
      reference,
      limit,
      items,
      total,
      expires: Date.now() + TTL,
    };
    snapshots.set(key, snapshot);
  }
  const items = snapshot.items.slice(offset, offset + limit);
  const next = offset + items.length;
  let nextCursor: string | null = null;
  if (next < snapshot.items.length) {
    nextCursor = createHash("sha256")
      .update(`${key}:${next}`)
      .digest("base64url");
    cursors.set(nextCursor, { snapshot: key, offset: next });
  }
  return {
    version: 1,
    task,
    revision,
    total: snapshot.total,
    items,
    hasMore: nextCursor !== null,
    cursor: nextCursor,
    truncated: snapshot.total > snapshot.items.length,
    truncationReason:
      snapshot.total > snapshot.items.length ? "snapshot_limit" : null,
  };
}
export function taskEvidenceSummary(
  db: DatabaseSync,
  task: string,
  revision: string,
  revisionOnly: boolean,
) {
  let tools = 0,
    observedTools = 0,
    checks = 0,
    sources = 0,
    unlinked = 0;
  const outcomes = { pass: 0, fail: 0, unknown: 0 };
  const contract = { acceptanceRef: null as string | null, artifactCount: 0 };
  for (const row of rows(db, task, revision, revisionOnly)) {
    if (row.source === "contract_acceptance" && row.revision === revision)
      contract.acceptanceRef = ref(row.source, row.id);
    if (row.source === "contract_artifact" && row.revision === revision)
      contract.artifactCount++;
    if (
      (row.source === "execution_provenance" && row.kind === "source") ||
      row.source === "instruction_sources"
    )
      sources++;
    if (row.source === "execution_provenance" && row.kind === "call") {
      tools++;
      if (!row.execution || !row.revision) unlinked++;
    }
    if (row.source === "events" && row.kind === "observed_tool")
      observedTools++;
  }
  // Count each current attempt independently, scoped to its call.
  const attemptSql = `SELECT c.id,c.brief_revision revision,c.execution,
    json_set(c.data,'$.outcome',json_extract(a.data,'$.outcome')) payload
    FROM execution_provenance c JOIN execution_provenance a ON a.kind='attempt'
      AND a.task=c.task AND a.brief_revision IS c.brief_revision AND a.execution IS c.execution
      AND json_extract(a.data,'$.call')=c.subject
      AND NOT EXISTS (SELECT 1 FROM execution_provenance n WHERE n.supersedes=a.id)
    WHERE c.task=? AND c.kind='call'
      AND NOT EXISTS (SELECT 1 FROM execution_provenance n WHERE n.supersedes=c.id)
      ${revisionOnly ? "AND c.brief_revision=?" : ""}`;
  for (const row of db
    .prepare(attemptSql)
    .iterate(
      ...(revisionOnly ? [task, revision] : [task]),
    ) as unknown as Iterable<Row>) {
    const item = project({
      ...row,
      source: "execution_provenance",
      kind: "call",
    });
    if (item.checkResult) {
      checks++;
      outcomes[item.checkResult]++;
    }
  }
  const provenanceCount = Number(
    db
      .prepare("SELECT count(*) AS n FROM execution_provenance WHERE task=?")
      .get(task)!.n,
  );
  const audit =
    provenanceCount <= MAX_ITEMS
      ? new ExecutionProvenance(db).project(task).audit
      : null;
  const partitions =
    audit?.partitions
      .filter((p) => !revisionOnly || p.briefRevision === revision)
      .map((p) => ({
        revisionRef: ref("revision", p.briefRevision),
        executionRef: ref("execution", p.execution),
        calls: p.total,
        classified: p.classified,
        verification: {
          status: p.verification.status,
          checks: p.verification.checks,
        },
        outcomes: Object.values(p.results).reduce(
          (counts, result) => {
            counts[result]++;
            return counts;
          },
          { pass: 0, fail: 0, unknown: 0 },
        ),
      })) ?? [];
  return {
    coverage: "partial",
    contract,
    tools: {
      count: tools,
      observedEvents: observedTools,
      coverage: tools ? "partial" : "unknown",
    },
    checks: {
      count: checks,
      outcomes,
      coverage: checks ? "partial" : "unknown",
    },
    sources: { count: sources, coverage: sources ? "partial" : "unknown" },
    partitions,
    gaps: [
      "telemetry_completeness_unknown",
      "assessment_not_inferred",
      ...(unlinked ? ["execution_or_revision_attribution_missing"] : []),
      ...(!audit ? ["partition_assessment_limit"] : []),
    ],
  };
}
