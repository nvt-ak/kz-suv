import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const TIME_HEALTH_SCHEMA = `
CREATE TABLE task_time_facts (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), revision TEXT NOT NULL,
 assignment TEXT, execution TEXT, candidate TEXT, dimension TEXT NOT NULL,
 start_at TEXT NOT NULL, end_at TEXT, source TEXT NOT NULL, evidence TEXT NOT NULL,
 observed_at TEXT NOT NULL, coverage TEXT NOT NULL CHECK(coverage IN ('observed','partial','unknown')),
 supersedes TEXT UNIQUE REFERENCES task_time_facts(id), schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX task_time_facts_task ON task_time_facts(task_id,revision);
CREATE TABLE task_health_facts (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), revision TEXT NOT NULL,
 dimension TEXT NOT NULL, value TEXT NOT NULL CHECK(json_valid(value)),
 source TEXT NOT NULL, evidence TEXT NOT NULL, observed_at TEXT NOT NULL,
 supersedes TEXT UNIQUE REFERENCES task_health_facts(id), schema_version INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX task_health_facts_task ON task_health_facts(task_id,revision);
`;

export type TimeDimension = "elapsed" | "execution" | "review" | "rework" | "blocked" | "approval_wait" | "disconnected" | "effort";
export type TimeFact = {
  task: string; revision: string; assignment?: string; execution?: string; candidate?: string;
  dimension: TimeDimension; startAt: string; endAt?: string; source: string; evidence: string;
  observedAt: string; coverage: "observed" | "partial" | "unknown";
};
export type HealthDimension = "progress" | "blockers" | "deadline" | "ownership" | "uncertain_commands" | "gates";
export type HealthFact = { task: string; revision: string; dimension: HealthDimension;
  value: unknown; source: string; evidence: string; observedAt: string };

const dimensions: readonly TimeDimension[] = ["elapsed", "execution", "review", "rework", "blocked", "approval_wait", "disconnected", "effort"];
const healthDimensions: readonly HealthDimension[] = ["progress", "blockers", "deadline", "ownership", "uncertain_commands", "gates"];
function instant(value: string): number {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) throw new Error("Canonical ISO timestamp required");
  return ms;
}
function nonempty(...values: string[]): void {
  if (values.some((value) => !value?.trim())) throw new Error("Evidence and identity required");
}
function union(intervals: [number, number][]): number {
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0, start = 0, end = 0, first = true;
  for (const [a, b] of intervals) {
    if (first) { start = a; end = b; first = false; }
    else if (a <= end) end = Math.max(end, b);
    else { total += end - start; start = a; end = b; }
  }
  return total + (first ? 0 : end - start);
}

type TimeRow = TimeFact & { id: string; supersedes: string | null };
export class TimeHealthLedger {
  constructor(private readonly db: DatabaseSync) {}

  recordTime(fact: TimeFact, supersedes?: string): string {
    nonempty(fact.task, fact.revision, fact.source, fact.evidence);
    if (!dimensions.includes(fact.dimension) || !["observed", "partial", "unknown"].includes(fact.coverage)) throw new Error("Invalid time dimension or coverage");
    const start = instant(fact.startAt), observed = instant(fact.observedAt);
    if (observed < start || (fact.endAt && (instant(fact.endAt) < start || instant(fact.endAt) > observed))) throw new Error("Invalid interval endpoint");
    if (fact.dimension === "effort" && (!fact.assignment || !fact.execution || !fact.endAt || fact.coverage !== "observed")) throw new Error("Effort requires attributed observed execution");
    if (fact.dimension === "disconnected" && fact.coverage === "observed") throw new Error("Disconnected observation must retain coverage gap");
    if (fact.dimension === "elapsed" && !fact.endAt && fact.coverage === "observed") throw new Error("Open elapsed cannot claim complete coverage");
    const id = randomUUID();
    this.db.exec("SAVEPOINT kz_time_fact");
    try {
      if (supersedes) {
        const old = this.db.prepare("SELECT task_id,revision FROM task_time_facts WHERE id=?").get(supersedes);
        if (!old || old.task_id !== fact.task || old.revision !== fact.revision || this.db.prepare("SELECT 1 FROM task_time_facts WHERE supersedes=?").get(supersedes)) throw new Error("Invalid superseded fact");
      }
      this.db.prepare(`INSERT INTO task_time_facts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, fact.task, fact.revision, fact.assignment ?? null, fact.execution ?? null, fact.candidate ?? null, fact.dimension, fact.startAt, fact.endAt ?? null, fact.source, fact.evidence, fact.observedAt, fact.coverage, supersedes ?? null, 1);
      this.db.exec("RELEASE kz_time_fact");
    } catch (error) { this.db.exec("ROLLBACK TO kz_time_fact"); this.db.exec("RELEASE kz_time_fact"); throw error; }
    return id;
  }

  recordHealth(fact: HealthFact, supersedes?: string): string {
    nonempty(fact.task, fact.revision, fact.source, fact.evidence);
    if (!healthDimensions.includes(fact.dimension)) throw new Error("Invalid health dimension");
    instant(fact.observedAt);
    const value = JSON.stringify(fact.value);
    if (value === undefined) throw new Error("Health value required");
    const id = randomUUID();
    this.db.exec("SAVEPOINT kz_health_fact");
    try {
      if (supersedes) {
        const old = this.db.prepare("SELECT task_id,revision,dimension FROM task_health_facts WHERE id=?").get(supersedes);
        if (!old || old.task_id !== fact.task || old.revision !== fact.revision || old.dimension !== fact.dimension || this.db.prepare("SELECT 1 FROM task_health_facts WHERE supersedes=?").get(supersedes)) throw new Error("Invalid superseded health fact");
      }
      this.db.prepare("INSERT INTO task_health_facts VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, fact.task, fact.revision, fact.dimension, value, fact.source, fact.evidence, fact.observedAt, supersedes ?? null, 1);
      this.db.exec("RELEASE kz_health_fact");
    } catch (error) { this.db.exec("ROLLBACK TO kz_health_fact"); this.db.exec("RELEASE kz_health_fact"); throw error; }
    return id;
  }

  project(task: string, nowAt: string): {
    definitions: string; revision: string | null; asOf: string; coverage: string[]; sourceTimestamps: string[];
    wallElapsedMs: number | null; timeToTechnicalAcceptMs: number | null; timeToHumanAcceptMs: number | null;
    dimensionsMs: Record<TimeDimension, number | null>; agentEffortMs: number | null;
    health: Record<HealthDimension, { value: unknown; source: string; observedAt: string; evidence: string; ageMs: number } | null>;
    history: { time: number; health: number };
  } {
    const now = instant(nowAt);
    const current = this.db.prepare("SELECT brief_revision FROM tasks WHERE id=?").get(task);
    if (!current) throw new Error("Unknown task");
    const revision = current.brief_revision == null ? null : String(current.brief_revision);
    const time = this.db.prepare(`SELECT id,task_id AS task,revision,assignment,execution,candidate,dimension,start_at AS startAt,end_at AS endAt,source,evidence,observed_at AS observedAt,coverage,supersedes FROM task_time_facts WHERE task_id=? ORDER BY observed_at,id`).all(task) as TimeRow[];
    const healthRows = this.db.prepare("SELECT id,revision,dimension,value,source,evidence,observed_at AS observedAt FROM task_health_facts WHERE task_id=? ORDER BY observed_at,id").all(task) as { id: string; revision: string; dimension: HealthDimension; value: string; source: string; evidence: string; observedAt: string }[];
    const replacedTime = new Set(this.db.prepare("SELECT supersedes FROM task_time_facts WHERE task_id=? AND supersedes IS NOT NULL").all(task).map((r) => String(r.supersedes)));
    const replacedHealth = new Set(this.db.prepare("SELECT supersedes FROM task_health_facts WHERE task_id=? AND supersedes IS NOT NULL").all(task).map((r) => String(r.supersedes)));
    const active = time.filter((r) => r.revision === revision && !replacedTime.has(r.id) && instant(r.observedAt) <= now && instant(r.startAt) <= now);
    const coverage: string[] = [];
    const stamps = new Set<string>();
    const dim = Object.fromEntries(dimensions.map((d) => [d, null])) as Record<TimeDimension, number | null>;
    for (const d of dimensions) {
      const rows = active.filter((r) => r.dimension === d);
      if (!rows.length) { coverage.push(`${d}:missing`); continue; }
      for (const r of rows) { stamps.add(r.observedAt); if (r.coverage !== "observed" || !r.endAt) coverage.push(`${d}:${r.coverage}`); }
      const closed = rows.filter((r) => r.coverage === "observed" && r.endAt && instant(r.endAt) <= now);
      if (closed.length) {
        if (d === "effort") {
          const executions = new Map<string, [number, number][]>();
          for (const r of closed) {
            const key = JSON.stringify([r.assignment, r.execution]);
            const intervals = executions.get(key) ?? [];
            intervals.push([instant(r.startAt), instant(r.endAt!)]);
            executions.set(key, intervals);
          }
          dim[d] = [...executions.values()].reduce((total, intervals) => total + union(intervals), 0);
        } else dim[d] = union(closed.map((r) => [instant(r.startAt), instant(r.endAt!)]));
      }
    }
    const elapsed = active.filter((r) => r.dimension === "elapsed" && r.coverage !== "unknown");
    const earliest = elapsed.length ? Math.min(...elapsed.map((r) => instant(r.startAt))) : null;
    if (elapsed.some((r) => !r.endAt)) {
      dim.elapsed = union(elapsed.map((r) => [instant(r.startAt), r.endAt ? Math.min(now, instant(r.endAt)) : now]));
      coverage.push("elapsed:open");
    }
    const accepted = (stage: string): number | null => {
      const row = revision === null ? undefined : this.db.prepare(`SELECT min(a.created_at) AS at FROM task_acceptance a JOIN policy_plans p ON p.sequence=a.plan_sequence WHERE a.task_id=? AND a.revision=? AND a.stage=? AND a.invalidated=0 AND p.sequence=(SELECT max(sequence) FROM policy_plans WHERE task_id=? AND revision=?) AND a.created_at<=?`).get(task, revision, stage, task, revision, nowAt);
      return row?.at == null ? null : instant(String(row.at));
    };
    const endTechnical = accepted("technical_accepted"), endHuman = accepted("human_accepted");
    if (earliest !== null && (endTechnical !== null || endHuman !== null) && elapsed.some((r) => !r.endAt)) {
      // An open clock is not evidence that acceptance closed it.
      coverage.push("elapsed:acceptance-endpoint-unverified");
    }
    const health = Object.fromEntries(healthDimensions.map((d) => [d, null])) as Record<HealthDimension, { value: unknown; source: string; observedAt: string; evidence: string } | null>;
    for (const row of healthRows) if (row.revision === revision && !replacedHealth.has(row.id) && instant(row.observedAt) <= now) {
      stamps.add(row.observedAt);
      if (!health[row.dimension] || instant(health[row.dimension]!.observedAt) <= instant(row.observedAt)) health[row.dimension] = { value: JSON.parse(row.value), source: row.source, observedAt: row.observedAt, evidence: row.evidence };
    }
    const progress = revision === null ? undefined : this.db.prepare("SELECT state,evidence,created_at FROM task_progress WHERE task_id=? AND revision=? AND created_at<=? ORDER BY created_at DESC,sequence DESC LIMIT 1").get(task, revision, nowAt);
    if (progress && (!health.progress || instant(health.progress.observedAt) < instant(String(progress.created_at)))) {
      health.progress = { value: progress.state, source: "task_progress", evidence: String(progress.evidence), observedAt: String(progress.created_at) };
      stamps.add(String(progress.created_at));
    }
    if (revision !== null) {
      const contract = this.db.prepare("SELECT created_at FROM task_contracts WHERE task_id=? AND revision=?").get(task, revision);
      if (contract) {
        const plan = this.db.prepare("SELECT sequence,candidate FROM policy_plans WHERE task_id=? AND revision=? ORDER BY sequence DESC LIMIT 1").get(task, revision);
        const gates: string[] = [];
        if (!plan) gates.push("review plan missing");
        else {
          const accepted = this.db.prepare("SELECT stage FROM task_acceptance WHERE task_id=? AND revision=? AND candidate=? AND plan_sequence=? AND invalidated=0").all(task, revision, plan.candidate!, plan.sequence!);
          const stages = new Set(accepted.map((r) => String(r.stage)));
          if (!stages.has("technical_accepted")) gates.push("technical acceptance pending");
          if (!stages.has("human_accepted")) gates.push("Human acceptance pending");
        }
        const observedAt = String(contract.created_at);
        if (!health.gates || instant(health.gates.observedAt) < instant(observedAt)) health.gates = { value: gates, source: "task_contracts/policy_plans/task_acceptance", evidence: `revision:${revision}`, observedAt };
        stamps.add(observedAt);
      }
    }
    for (const d of healthDimensions) if (!health[d]) coverage.push(`${d}:missing`);
    // A declared deadline is evidence, not a default. An absent deadline never means overdue.
    const deadline = health.deadline;
    if (deadline?.value && typeof deadline.value === "string") health.deadline = { ...deadline, value: { at: deadline.value, overdue: now > instant(deadline.value) && endTechnical === null } };
    const freshHealth = Object.fromEntries(healthDimensions.map((d) => [d, health[d] ? { ...health[d], ageMs: now - instant(health[d]!.observedAt) } : null])) as Record<HealthDimension, { value: unknown; source: string; observedAt: string; evidence: string; ageMs: number } | null>;
    return { definitions: "v1: observed closed intervals union within each dimension; open elapsed to asOf; agent effort additive per attributed execution; elapsed origin to valid acceptance; overlapping dimensions not additive; gaps never zero", revision, asOf: nowAt, coverage, sourceTimestamps: [...stamps].sort(), wallElapsedMs: dim.elapsed, timeToTechnicalAcceptMs: earliest !== null && endTechnical !== null && endTechnical >= earliest ? endTechnical - earliest : null, timeToHumanAcceptMs: earliest !== null && endHuman !== null && endHuman >= earliest ? endHuman - earliest : null, dimensionsMs: dim, agentEffortMs: dim.effort, health: freshHealth, history: { time: time.length, health: healthRows.length } };
  }
}
