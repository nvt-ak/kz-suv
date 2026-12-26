import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Journal } from "../src/persistence/journal.js";
import { taskEvidenceDossier } from "../src/persistence/task-evidence.js";
import { taskEvidenceSummary } from "../src/persistence/task-evidence-details.js";

let dir: string;
let journal: Journal;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kz-details-"));
  journal = new Journal({ file: join(dir, "journal.db"), busyTimeoutMs: 100 });
  journal.createDispatchTask("workflow", "task", "room", "r1", "lead", {
    task: "task", workflow: "workflow", room: "room", revision: "r1", author: "lead", source: "Human instruction",
    objective: "PRIVATE objective", scope: "PRIVATE scope", constraints: "PRIVATE", dependencies: [], artifacts: ["/PRIVATE/path"],
    acceptance: "PRIVATE criterion", completion: "PRIVATE completion", capabilities: [], retryLimit: 0,
  });
});
afterEach(() => { journal.close(); rmSync(dir, { recursive: true, force: true }); });

it("counts scoped retry attempts independently of the latest call outcome", () => {
  const call = "PRIVATE retry call";
  journal.executionProvenance.record({ ...base, kind: "call", subject: call, tool: "bash", operation: "PRIVATE", audit: {
    action: "shell", effect: "none", fingerprint: "PRIVATE", checks: ["test"], conclusive: true, exitCode: 0,
  } });
  const first = journal.executionProvenance.record({ ...base, kind: "attempt", subject: "PRIVATE first", call, attempt: 1, outcome: "failure" });
  journal.executionProvenance.record({ ...base, kind: "attempt", subject: "PRIVATE first", call, attempt: 1, outcome: "failure", supersedes: first });
  journal.executionProvenance.record({ ...base, kind: "attempt", subject: "PRIVATE second", call, attempt: 2, retryOf: "PRIVATE first", outcome: "success" });
  journal.executionProvenance.record({ ...base, kind: "call", subject: "PRIVATE no attempt", tool: "bash", operation: "PRIVATE", audit: {
    action: "shell", effect: "none", fingerprint: "PRIVATE", checks: ["test"], conclusive: true, exitCode: 0,
  } });
  const db = new DatabaseSync(join(dir, "journal.db"));
  try {
    db.prepare(`INSERT INTO execution_provenance
      (id,kind,subject,task,brief_revision,assignment,execution,candidate,source,source_identity,evidence,observed_at,occurred_at,coverage,data,schema_version)
      SELECT ?,kind,?,task,brief_revision,assignment,?,candidate,source,NULL,evidence,observed_at,occurred_at,coverage,
        json_set(data,'$.attempt',3,'$.outcome','failure'),schema_version
      FROM execution_provenance WHERE id=?`).run("PRIVATE orphan id", "PRIVATE unrelated", "PRIVATE other execution", first);
    expect(taskEvidenceSummary(db, "task", "r1", true).checks).toMatchObject({ count: 2, outcomes: { pass: 1, fail: 1, unknown: 0 } });
    const page = details({ revision: "r1" });
    const item = page.items.find(item => item.kind === "call" && item.outcome === "success")!;
    expect(item).toMatchObject({ outcome: "success", checkResult: "pass" });
    const attempts = page.items.filter(row => row.kind === "attempt" && row.callRef === item.callRef && row.executionRef === item.executionRef);
    expect(attempts.map(row => row.checkResult).sort()).toEqual(["fail", "pass"]);
    for (const attempt of attempts) expect(attempt).toMatchObject({ tool: "bash", checks: ["test"], candidateRef: item.candidateRef });
    expect(page.items.find(row => row.kind === "attempt" && row.executionRef !== item.executionRef)).toMatchObject({ checkResult: null, tool: null });
    expect(JSON.stringify(page)).not.toContain("PRIVATE");
  } finally { db.close(); }
});

it("resolves recorded and revoked approval references without exposing approval metadata", () => {
  const db = new DatabaseSync(join(dir, "journal.db"));
  try {
    db.prepare(`INSERT INTO approvals(id,task_id,actor_identity,action,scope,revision,granted_at,revoked_at)
      VALUES(?,?,?,?,?,?,?,?)`).run("PRIVATE active", "task", "PRIVATE actor", "PRIVATE action", "PRIVATE scope", "r1", "2026-12-22", null);
    db.prepare(`INSERT INTO approvals(id,task_id,actor_identity,action,scope,revision,granted_at,revoked_at)
      VALUES(?,?,?,?,?,?,?,?)`).run("PRIVATE revoked", "task", "PRIVATE actor", "PRIVATE action", "PRIVATE scope", "r2", "2026-12-22", "2026-12-23");
    const dossier = taskEvidenceDossier(db, "task", "r1");
    const approvals = dossier.sections.decisions!.references.filter(entry => entry.ref.startsWith("approvals:"));
    expect(approvals).toHaveLength(2);
    for (const approval of approvals) {
      const result = details({ reference: approval.ref });
      expect(result.total).toBe(1);
      expect(result.items[0]).toMatchObject({ source: "approvals", kind: approval.kind, ref: approval.ref });
      expect(JSON.stringify(result)).not.toContain("PRIVATE");
    }
    const scoped = taskEvidenceDossier(db, "task", "r1", true).sections.decisions!.references.filter(entry => entry.ref.startsWith("approvals:"));
    expect(scoped).toHaveLength(1);
    expect(details({ revision: "r1", reference: scoped[0]!.ref }).total).toBe(1);
    expect(details({ revision: "r1", reference: approvals.find(entry => entry.kind === "approval_revoked")!.ref }).total).toBe(0);
  } finally { db.close(); }
});

it("requires the author or an active task member for OMP evidence and every drill-down", () => {
  const { taskId } = journal.intakeOmpTask("session", "Audit this task");
  const revision = journal.workflow.current(taskId).revision;
  for (const subject of ["one", "two"]) {
    journal.executionProvenance.record({ ...base, task: taskId, briefRevision: revision, kind: "call", subject, tool: "read", operation: "open" });
  }
  const db = new DatabaseSync(join(dir, "journal.db"));
  try {
    db.prepare("INSERT INTO room_members(id,room_id,actual_identity,role,attached_at) VALUES(?,?,?,'worker','2026-12-26')")
      .run("member", `room:${taskId}`, "member-actor");
    const query = (actor: string, args: Record<string, unknown>) => journal.auditQuery(actor, {
      name: "get_task_evidence_details", arguments: { task_id: taskId, revision, ...args },
    }) as { items: Array<{ ref: string }>; cursor: string | null };
    const page = query("member-actor", { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.cursor).toBeTruthy();
    expect(query("member-actor", { reference: page.items[0]!.ref }).items).toHaveLength(1);
    for (const args of [{}, { reference: page.items[0]!.ref }, { cursor: page.cursor }]) {
      expect(() => query("outsider", args)).toThrow("Task evidence unavailable");
    }
    expect(() => journal.auditQuery("outsider", { name: "get_task_evidence", arguments: { task_id: taskId } })).toThrow("Task evidence unavailable");
    db.prepare("UPDATE room_members SET detached_at='2026-12-26' WHERE id='member'").run();
    expect(() => query("member-actor", { cursor: page.cursor })).toThrow("Task evidence unavailable");
  } finally {
    db.close();
  }
});
const base = { task: "task", briefRevision: "r1", execution: "PRIVATE execution", source: "trace", evidence: "PRIVATE evidence", observedAt: "2026-12-22T00:00:00Z", coverage: "partial" as const };
const details = (args: Record<string, unknown>, actor = "lead") => journal.auditQuery(actor, { name: "get_task_evidence_details", arguments: { task_id: "task", ...args } }) as { total: number; items: Array<Record<string, unknown>>; cursor: string | null; hasMore: boolean };

it("resolves execution references from the summary only within the selected revision and task", () => {
  journal.executionProvenance.record({ ...base, kind: "call", subject: "own call", tool: "read", operation: "PRIVATE" });
  journal.executionProvenance.record({ ...base, execution: "PRIVATE other execution", kind: "call", subject: "other call", tool: "read", operation: "PRIVATE" });
  journal.workflow.revise("task", "r2", {
    task: "task", workflow: "workflow", room: "room", revision: "r2", author: "lead", source: "Human instruction",
    objective: "PRIVATE objective", scope: "PRIVATE scope", constraints: "PRIVATE", dependencies: [], artifacts: ["/PRIVATE/path"],
    acceptance: "PRIVATE criterion", completion: "PRIVATE completion", capabilities: [], retryLimit: 0,
  }, "PRIVATE revision", "lead");
  journal.executionProvenance.record({ ...base, briefRevision: "r2", kind: "call", subject: "later call", tool: "read", operation: "PRIVATE" });
  journal.createDispatchTask("foreign-workflow", "foreign", "room-foreign", "r1", "lead", {
    task: "foreign", workflow: "foreign-workflow", room: "room-foreign", revision: "r1", author: "lead", source: "Human instruction",
    objective: "PRIVATE objective", scope: "PRIVATE scope", constraints: "PRIVATE", dependencies: [], artifacts: [],
    acceptance: "PRIVATE criterion", completion: "PRIVATE completion", capabilities: [], retryLimit: 0,
  });
  journal.executionProvenance.record({ ...base, task: "foreign", execution: "PRIVATE foreign execution", kind: "call", subject: "foreign call", tool: "read", operation: "PRIVATE" });
  const db = new DatabaseSync(join(dir, "journal.db"));
  try {
    const foreign = taskEvidenceSummary(db, "foreign", "r1", true).partitions[0]!.executionRef;
    const evidence = journal.auditQuery("lead", { name: "get_task_evidence", arguments: { task_id: "task", revision: "r1" } }) as {
      summary: { partitions: { executionRef: string; calls: number }[] };
    };
    const partitions = evidence.summary.partitions;
    expect(partitions).toHaveLength(2);
    for (const partition of partitions) {
      const selected = details({ revision: "r1", reference: partition.executionRef });
      expect(selected.total).toBe(partition.calls);
      expect(selected.items.every(item => item.executionRef === partition.executionRef)).toBe(true);
      expect(selected.items.every(item => item.revisionRef !== null)).toBe(true);
    }
    const laterSummary = journal.auditQuery("lead", { name: "get_task_evidence", arguments: { task_id: "task", revision: "r2" } }) as {
      summary: { partitions: { executionRef: string; revisionRef: string; calls: number }[] };
    };
    const later = laterSummary.summary.partitions[0]!;
    const selectedLater = details({ revision: "r2", reference: later.executionRef });
    expect(selectedLater.total).toBe(later.calls);
    expect(selectedLater.items.every(item => item.revisionRef === later.revisionRef)).toBe(true);
    const sharedExecution = details({ revision: "r1", reference: later.executionRef });
    expect(sharedExecution.items.every(item => item.revisionRef !== later.revisionRef)).toBe(true);
    expect(details({ revision: "r1", reference: foreign }).total).toBe(0);
    expect(details({ revision: "r1", reference: `execution:${"0".repeat(64)}` }).total).toBe(0);
    const everything = JSON.stringify(details({ revision: "r1", reference: partitions[0]!.executionRef }));
    expect(everything).not.toContain("PRIVATE");
  } finally { db.close(); }
});

it("binds stable cursor pages to authority and scope across appends and corrections", () => {
  const original = journal.executionProvenance.record({ ...base, kind: "call", subject: "first", tool: "read", operation: "PRIVATE" });
  journal.executionProvenance.record({ ...base, kind: "call", subject: "second", tool: "read", operation: "PRIVATE" });
  const first = details({ revision: "r1", limit: 1 });
  expect(first.hasMore).toBe(true);
  journal.executionProvenance.record({ ...base, kind: "call", subject: "first", tool: "read", operation: "PRIVATE", supersedes: original });
  journal.executionProvenance.record({ ...base, kind: "call", subject: "third", tool: "read", operation: "PRIVATE" });
  const second = details({ revision: "r1", limit: 1, cursor: first.cursor });
  expect(second.total).toBe(first.total);
  expect(second.items[0]?.ref).not.toBe(first.items[0]?.ref);
  expect(() => details({ revision: "r1", limit: 2, cursor: first.cursor })).toThrow();
  expect(() => details({ revision: "r1", limit: 1, cursor: first.cursor }, "other")).toThrow();
  expect(() => details({ revision: "missing" })).toThrow();
  expect(() => details({ cursor: "forged" })).toThrow();
});

it("resolves scoped references and excludes raw metadata while distinguishing check results", () => {
  const outcomes = [
    { audit: { action: "shell" as const, effect: "none" as const, fingerprint: "PRIVATE command", checks: ["test" as const], conclusive: true, exitCode: 0 }, expected: "pass" },
    { audit: { action: "shell" as const, effect: "none" as const, fingerprint: "PRIVATE command", checks: ["test" as const], conclusive: false, exitCode: 2 }, expected: "unknown" },
    { audit: { action: "shell" as const, effect: "none" as const, fingerprint: "PRIVATE command", checks: ["test" as const], conclusive: true, exitCode: 2 }, expected: "fail" },
  ];
  for (const [i, value] of outcomes.entries()) {
    journal.executionProvenance.record({ ...base, kind: "call", subject: `call${i}`, tool: "bash", operation: "PRIVATE", audit: value.audit });
    journal.executionProvenance.record({ ...base, kind: "attempt", subject: `attempt${i}`, call: `call${i}`, attempt: 1, outcome: "success" });
  }
  const page = details({ revision: "r1" });
  const calls = page.items.filter(item => item.kind === "call");
  expect(calls.map(call => call.checkResult).sort()).toEqual(["fail", "pass", "unknown"]);
  const attempt = page.items.find(item => item.kind === "attempt")!;
  expect(calls.some(call => call.callRef === attempt.callRef)).toBe(true);
  const selected = details({ revision: "r1", reference: calls[0]!.ref });
  expect(selected.total).toBe(1);
  expect(selected.items[0]).toEqual(calls[0]);
  expect(JSON.stringify(page)).not.toContain("PRIVATE");
});
