import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Journal } from "../src/persistence/journal.js";
import { taskEvidenceDossier } from "../src/persistence/task-evidence.js";

let dir: string;
let journal: Journal;
let db: DatabaseSync;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kz-task-evidence-"));
  const file = join(dir, "journal.db");
  journal = new Journal({ file, busyTimeoutMs: 100 });
  journal.createDispatchTask("workflow", "task", "room", "r1", "lead", {
    task: "task", workflow: "workflow", room: "room", revision: "r1", author: "lead",
    source: "Human instruction", objective: "Audit task", scope: "Runtime", constraints: "Read only",
    dependencies: [], artifacts: [], acceptance: "Reviewed", completion: "Accepted", capabilities: [], retryLimit: 0,
  });
  db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys=ON");
});
afterEach(() => { db.close(); journal.close(); rmSync(dir, { recursive: true, force: true }); });
const base = { task: "task", briefRevision: "r1", source: "trace", evidence: "PRIVATE narrative",
  observedAt: "2026-12-22T00:00:00Z", coverage: "partial" as const };

it("adds an authorized bounded dossier without replacing existing evidence fields; empty means unknown", () => {
  const result = journal.ompTaskEvidence("task", "lead");
  expect(result).toMatchObject({ task: "task", revision: "r1", executions: [], acceptance: [],
    dossier: { version: 1, executions: { count: 0 }, sections: { acceptance: { coverage: "unknown", count: 0 },
      qualityRework: { coverage: "unknown", count: 0 } } } });
  expect(result.brief).toBeDefined();
  expect(result.provenance).toBeDefined();
  expect(() => journal.ompTaskEvidence("task", "outsider")).toThrow("authority");
});

it("recovers explicit legacy ingestion executions, not session-only events or task identifiers", () => {
  const { taskId } = journal.intakeOmpTask("PRIVATE session", "PRIVATE human objective");
  journal.observeOmpSession({ kind: "session", sessionId: "PRIVATE session", epoch: "epoch", sequence: 1,
    observedAt: base.observedAt, cwd: "/PRIVATE/operator" });
  journal.observeOmpSession({ kind: "tool", sessionId: "PRIVATE session", epoch: "epoch", sequence: 2,
    observedAt: base.observedAt, toolCallId: "PRIVATE tool", toolName: "bash", outcome: "success", run: 1,
    startedAt: base.observedAt, endedAt: base.observedAt });
  expect(() => journal.ompTaskEvidence(taskId, "reader")).toThrow("authority");
  db.prepare("INSERT INTO room_members(id,room_id,actual_identity,role,attached_at) VALUES(?,?,?,'worker','2026-12-26')")
    .run("member", `room:${taskId}`, "reader");
  const result = journal.ompTaskEvidence(taskId, "reader");
  expect(result.executions).toEqual([]);
  expect(result.dossier.executions).toMatchObject({ count: 1, continuationBound: 0, legacyExplicit: 1 });
  expect(result.dossier.executions.unlinkedEvidence).toBeGreaterThan(0);
  expect(result.dossier.sections.tools).toMatchObject({ count: 2, coverage: "partial" });
  expect(JSON.stringify(result.dossier)).not.toContain("PRIVATE");
  expect(JSON.stringify(result.dossier)).not.toContain(taskId);
});

it("retains revision separation, ignores superseded facts, and never assigns unlinked provenance by time", () => {
  const first = journal.executionProvenance.record({ ...base, kind: "call", subject: "call", tool: "read", operation: "open",
    execution: "PRIVATE execution" });
  journal.executionProvenance.record({ ...base, kind: "call", subject: "call", tool: "read", operation: "open",
    execution: "PRIVATE execution", supersedes: first });
  journal.executionProvenance.record({ ...base, briefRevision: "r2", kind: "call", subject: "next", tool: "read",
    operation: "open", execution: "PRIVATE execution" });
  journal.executionProvenance.record({ ...base, kind: "call", subject: "unlinked", tool: "read", operation: "open" });
  const dossier = journal.ompTaskEvidence("task", "lead").dossier;
  expect(dossier.sections.tools?.count).toBe(3);
  expect(dossier.executions).toMatchObject({ count: 2, legacyExplicit: 2, unlinkedEvidence: 1 });
  expect(journal.auditQuery("lead", { name: "get_task_evidence", arguments: { task_id: "task", revision: "r1" } }))
    .toMatchObject({ scope: "revision", executions: { count: 1, unlinkedEvidence: 1 }, sections: { tools: { count: 2 } } });
  expect(new Set(dossier.executions.references.map(r => r.revisionRef)).size).toBe(2);
  expect(JSON.stringify(dossier)).not.toContain("PRIVATE");
});

it("includes task-scoped legacy tools and usage but not unrelated session evidence or unallocated usage", () => {
  db.exec(`INSERT INTO tool_calls(id,task_id,tool_name,input_reference) VALUES('legacy','task','bash','PRIVATE payload');
    INSERT INTO tool_attempts(id,tool_call_id,attempt_number,state) VALUES('attempt','legacy',1,'success');
    INSERT INTO usage_observations(id,provider,task_id,source_identity,observed_at,semantics)
      VALUES('usage','omp','task','PRIVATE source','2026-12-22','unknown');
    INSERT INTO usage_observations(id,provider,source_identity,observed_at,semantics)
      VALUES('shared','omp','PRIVATE shared','2026-12-22','unknown');`);
  const dossier = taskEvidenceDossier(db, "task", "r1");
  expect(dossier.sections.tools?.count).toBe(2);
  expect(dossier.sections.usage?.count).toBe(1);
  expect(dossier.executions.count).toBe(0);
  expect(JSON.stringify(dossier)).not.toContain("PRIVATE");
});

it("counts only conclusive foreground shell passes with a known repository scope, never candidates alone", () => {
  const { taskId } = journal.intakeOmpTask("check-session", "objective");
  const audit = { action: "shell" as const, effect: "none" as const, fingerprint: "PRIVATE command",
    checks: ["test" as const], conclusive: true, exitCode: 0,
    checkScope: { path: "PRIVATE path", location: "cwd" as const } };
  const variants = [audit, { ...audit, conclusive: false }, { ...audit, background: true },
    { ...audit, exitCode: 1 }, { ...audit, checkScope: undefined },
    { ...audit, checkScope: { path: "PRIVATE path", location: "outside" as const } },
    { ...audit, checks: [] }];
  variants.forEach((a, index) => journal.observeOmpSession({ kind: "tool", sessionId: "check-session", epoch: "epoch",
    sequence: index + 1, observedAt: base.observedAt, toolCallId: `tool-${index}`, toolName: "bash",
    outcome: "success", run: 1, startedAt: base.observedAt, endedAt: base.observedAt, audit: a }));
  db.prepare("INSERT INTO room_members(id,room_id,actual_identity,role,attached_at) VALUES(?,?,?,'worker','2026-12-26')")
    .run("member", `room:${taskId}`, "reader");
  const dossier = journal.ompTaskEvidence(taskId, "reader").dossier;
  expect(dossier.sections.checks?.count).toBe(1);
  expect(dossier.sections.acceptance?.coverage).toBe("unknown");
  expect(JSON.stringify(dossier)).not.toContain("PRIVATE");
});

it("uses current attributed usage corrections without allocating shared samples", () => {
  const sample = { schemaVersion: 1 as const, provider: "omp", nativeSession: "PRIVATE session",
    sourceSample: "sample", epoch: "epoch", sequence: 1, observedAt: base.observedAt,
    semantics: "delta" as const, counters: { input: 1, output: 2, reasoning: null, cacheRead: null, cacheWrite: null },
    attribution: { taskId: "task", assignmentId: "assignment", executionId: "PRIVATE execution",
      briefRevision: "r1", evidence: "PRIVATE attribution" }, evidence: "PRIVATE evidence", coverage: "partial" as const };
  journal.usage.record(sample);
  const id = db.prepare("SELECT id FROM usage_samples WHERE source_sample='sample'").get()!.id as string;
  journal.usage.correct(id, { ...sample, counters: { ...sample.counters, input: 3 } }, "PRIVATE correction");
  const { attribution: _attribution, ...shared } = sample;
  journal.usage.record({ ...shared, sourceSample: "shared", sequence: 2 });
  const dossier = taskEvidenceDossier(db, "task", "r1");
  expect(dossier.sections.usage?.count).toBe(1);
  expect(dossier.executions).toMatchObject({ count: 1, legacyExplicit: 1 });
  expect(JSON.stringify(dossier)).not.toContain("PRIVATE");
});

it("bounds references with exact counts and opaque audit case locators", () => {
  for (let i = 0; i < 130; i++) journal.executionProvenance.record({ ...base, kind: "call", subject: `call-${i}`,
    tool: "read", operation: "open" });
  db.exec(`INSERT INTO audit_cases(id,task_id,cause,status,opened_at)
    VALUES('PRIVATE-case','task','PRIVATE blame','open','2026-12-22');`);
  const dossier = taskEvidenceDossier(db, "task", "r1");
  expect(dossier.sections.tools).toMatchObject({ count: 130, truncated: true });
  expect(dossier.sections.tools?.references).toHaveLength(128);
  expect(dossier.sections.audit?.count).toBe(1);
  expect(JSON.stringify(dossier)).not.toContain("PRIVATE");
});
