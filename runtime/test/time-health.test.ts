import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../src/persistence/journal.js";
import type { TimeDimension } from "../src/persistence/time-health.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
function journal() {
  const dir = mkdtempSync(join(tmpdir(), "kz-time-health-"));
  dirs.push(dir);
  const j = new Journal({ file: join(dir, "journal.sqlite"), busyTimeoutMs: 1000 });
  j.createDispatchTask("workflow", "task", "room", "rev", "lead");
  return j;
}

it("unions parallel execution, separates attributable effort, overlaps waiting and retains disconnect gaps", () => {
  const j = journal();
  const add = (dimension: TimeDimension, start: number, end: number, extra: Record<string, string> = {}) => j.timeHealth.recordTime({ task: "task", revision: "rev", dimension, startAt: at(start), endAt: at(end), observedAt: at(50), source: "test", evidence: "verified event", coverage: dimension === "disconnected" ? "unknown" : "observed", ...extra });
  add("elapsed", 0, 40);
  add("execution", 0, 20); add("execution", 10, 30);
  add("effort", 0, 20, { assignment: "agent1", execution: "run1" });
  add("effort", 10, 30, { assignment: "agent2", execution: "run2" });
  add("effort", 10, 20, { assignment: "agent1", execution: "run1" });
  add("review", 20, 30); add("blocked", 25, 35); add("approval_wait", 30, 40);
  add("disconnected", 32, 38);
  const p = j.timeHealth.project("task", at(50));
  expect(p.wallElapsedMs).toBe(40000);
  expect(p.dimensionsMs.execution).toBe(30000);
  expect(p.agentEffortMs).toBe(40000);
  expect(p.dimensionsMs.review).toBe(10000);
  expect(p.dimensionsMs.blocked).toBe(10000);
  expect(p.dimensionsMs.approval_wait).toBe(10000);
  expect(p.dimensionsMs.disconnected).toBeNull();
  expect(p.coverage).toContain("disconnected:unknown");
  expect(p.timeToHumanAcceptMs).toBeNull();
  expect(p.health.deadline).toBeNull();
  expect(p.health.uncertain_commands).toBeNull();
  expect(p.coverage).toContain("uncertain_commands:missing");
  j.close();
});

it("keeps correction history, computes current open elapsed, and does not infer overdue from missing deadline", () => {
  const j = journal();
  const base = { task: "task", revision: "rev", dimension: "elapsed" as const, startAt: at(0), endAt: at(10), observedAt: at(20), source: "journal", evidence: "begin/end", coverage: "observed" as const };
  const old = j.timeHealth.recordTime(base);
  j.timeHealth.recordTime({ ...base, endAt: at(20), observedAt: at(25) }, old);
  j.timeHealth.recordTime({ ...base, startAt: at(20), endAt: undefined, observedAt: at(25), coverage: "partial" });
  const p = j.timeHealth.project("task", at(30));
  expect(p.wallElapsedMs).toBe(30000);
  expect(p.history.time).toBe(3);
  expect(p.coverage).toContain("elapsed:open");
  const deadline = j.timeHealth.recordHealth({ task: "task", revision: "rev", dimension: "deadline", value: at(15), source: "brief", evidence: "declared deadline", observedAt: at(0) });
  expect(j.timeHealth.project("task", at(30)).health.deadline).toMatchObject({ value: { at: at(15), overdue: true }, ageMs: 30000, source: "brief" });
  j.timeHealth.recordHealth({ task: "task", revision: "rev", dimension: "deadline", value: null, source: "brief", evidence: "deadline removed", observedAt: at(25) }, deadline);
  expect(j.timeHealth.project("task", at(30)).health.deadline).toMatchObject({ value: null, ageMs: 5000 });
  expect(p.timeToTechnicalAcceptMs).toBeNull();
  j.close();
});

it("rejects unproven effort, invalid endpoints, and duplicate corrections", () => {
  const j = journal();
  const fact = { task: "task", revision: "rev", dimension: "effort" as const, startAt: at(0), endAt: at(10), observedAt: at(20), source: "bridge", evidence: "run", coverage: "observed" as const };
  expect(() => j.timeHealth.recordTime(fact)).toThrow(/Effort requires/);
  const id = j.timeHealth.recordTime({ ...fact, assignment: "agent", execution: "run" });
  expect(() => j.timeHealth.recordTime({ ...fact, assignment: "agent", execution: "run", endAt: at(30) })).toThrow(/endpoint/);
  j.timeHealth.recordTime({ ...fact, assignment: "agent", execution: "run", endAt: at(15) }, id);
  expect(() => j.timeHealth.recordTime({ ...fact, assignment: "agent", execution: "run" }, id)).toThrow(/superseded/);
  expect(j.timeHealth.project("task", at(30)).agentEffortMs).toBe(15000);
  j.close();
});
