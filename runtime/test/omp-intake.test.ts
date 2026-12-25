import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Journal } from "../src/persistence/journal.js";

let directory: string;
let journal: Journal;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "kz-intake-"));
  journal = new Journal({
    file: path.join(directory, "journal.db"),
    busyTimeoutMs: 100,
  });
});
afterEach(() => {
  journal?.close();
  rmSync(directory, { recursive: true, force: true });
  vi.useRealTimers();
});

it("allocates distinct task ids for distinct sessions intaken in the same millisecond", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1700000000000);
  const first = journal.intakeOmpTask("session-one", "Review deployment safety");
  const second = journal.intakeOmpTask("session-two", "Review deployment safety");
  expect(first.taskId).toMatch(/^KZ-OMP-\d+$/);
  expect(second.taskId).toMatch(/^KZ-OMP-\d+$/);
  expect(second.taskId).not.toBe(first.taskId);
  const snapshot = journal.webSnapshot();
  expect(snapshot.tasks).toContainEqual(expect.objectContaining({ id: first.taskId }));
  expect(snapshot.tasks).toContainEqual(expect.objectContaining({ id: second.taskId }));
});

it("keeps the newest task's records visible past the projection cap, including after backup", () => {
  const id = (n: number) => `task-${String(n).padStart(3, "0")}`;
  for (let n = 0; n < 257; n++)
    journal.rooms.register({ task: id(n), workflow: "w", room: `room-${id(n)}`, briefRevision: "r1" });
  const { taskId } = journal.intakeOmpTask("session-newest", "Newest objective");
  journal.rooms.register({ task: "zz-no-contract", workflow: "w", room: "room-zz", briefRevision: "r1" });
  const db = new DatabaseSync(path.join(directory, "journal.db"));
  const edge = db.prepare("INSERT INTO task_edges(task_id,depends_on) VALUES(?,?)");
  const member = db.prepare("INSERT INTO room_members(id,room_id,actual_identity,role,attached_at) VALUES(?,?,?,'peer','2026-12-24')");
  for (let n = 1; n < 257; n++) {
    edge.run(id(n), id(0));
    member.run(`member-${n}`, `room-${id(n)}`, `agent-${n}`);
  }
  edge.run("zz-no-contract", taskId);
  edge.run(taskId, id(0));
  member.run("member-newest", `room:${taskId}`, "agent-newest");
  db.close();

  const verify = (source: Journal) => {
    const snapshot = source.webSnapshot() as unknown as {
      tasks: { id: string }[];
      rooms: { task_id: string }[];
      details: Record<"contracts" | "dependencies" | "members", Record<string, unknown>[]>;
      accountability: { tasks: Record<string, { provenance: unknown }> };
      coverage: { truncated: boolean };
    };
    expect(snapshot.tasks).toHaveLength(256);
    expect(snapshot.tasks.slice(0, 3).map((task) => task.id)).toEqual(["zz-no-contract", taskId, id(256)]);
    expect(snapshot.rooms.map((room) => room.task_id)).toEqual(snapshot.tasks.map((task) => task.id));
    expect(snapshot.details.contracts).toContainEqual(expect.objectContaining({
      task_id: taskId, contract: expect.objectContaining({ objective: "Newest objective" }),
    }));
    expect(snapshot.details.dependencies).toContainEqual({ task_id: taskId, depends_on: id(0) });
    expect(snapshot.details.members).toContainEqual(expect.objectContaining({ actual_identity: "agent-newest" }));
    expect(snapshot.accountability.tasks[taskId]?.provenance).toBeDefined();
    expect(snapshot.coverage.truncated).toBe(true);
  };
  verify(journal);
  const backup = path.join(directory, "backup.db");
  journal.backup(backup);
  const restored = new Journal({ file: backup, busyTimeoutMs: 100 });
  try {
    verify(restored);
  } finally {
    restored.close();
  }
});

it("replays the same task id for the same session at the same instant", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1700000000000);
  const first = journal.intakeOmpTask("session-one", "Review deployment safety");
  const replay = journal.intakeOmpTask("session-one", "Unrelated second prompt");
  expect(replay.taskId).toBe(first.taskId);
  const snapshot = journal.webSnapshot();
  expect(snapshot.tasks).toEqual([expect.objectContaining({ id: first.taskId })]);
});

it("records observed interactive session telemetry under the intake task without granting authority", () => {
  const instruction = path.join(directory, "AGENTS.md");
  const rule = "Never deploy without approval.\n";
  writeFileSync(instruction, rule);
  const hash = createHash("sha256").update(rule).digest("hex");
  const { taskId } = journal.intakeOmpTask("session-obs", "Review deployment");
  const base = {
    sessionId: "session-obs",
    epoch: "epoch-1",
    observedAt: "2026-12-24T10:00:00.000Z",
  };
  const session = {
    ...base,
    sequence: 1,
    kind: "session" as const,
    cwd: directory,
    terminalId: "term-1",
    pid: 1234,
    instructions: [{ path: instruction, hash, scope: directory }],
  };
  expect(journal.observeOmpSession(session)).toEqual({ recorded: true, taskId });
  expect(journal.observeOmpSession(session)).toEqual({ recorded: false, taskId });

  expect(journal.observeOmpSession({
    ...base,
    sequence: 2,
    kind: "tool",
    toolCallId: "call-1",
    toolName: "read",
    startedAt: "2026-12-24T10:00:01.000Z",
    endedAt: "2026-12-24T10:00:02.000Z",
    outcome: "success",
    run: 1,
    instruction: { path: instruction, scope: directory, hash, coverage: "observed" },
  })).toEqual({ recorded: true, taskId });
  expect(journal.observeOmpSession({
    ...base,
    sequence: 3,
    kind: "usage",
    sampleId: "u0",
    usageSequence: 0,
    run: 1,
    provider: "kz",
    model: "room-peer",
    timestamp: 1798095561433,
    responseId: "resp-1",
    costTotal: 0.25,
    usage: { input: 3, output: 5, cacheRead: 7, cacheWrite: 11, reasoningTokens: 2 },
  })).toEqual({ recorded: true, taskId });
  expect(journal.observeOmpSession({
    ...base,
    sequence: 4,
    kind: "turn_end",
    run: 1,
  })).toEqual({ recorded: true, taskId });

  const snapshot = journal.webSnapshot() as unknown as {
    tasks: { id: string; state: string; accepting_lead: string | null }[];
    rooms: { task_id: string; coordinator_id: string | null }[];
    decisions: unknown[];
    details: {
      progress: { task_id: string; state: string }[];
      acceptance: unknown[];
      acknowledgments: unknown[];
    };
    usage: { tasks: Record<string, { counters: Record<string, number | null>; estimate: Record<string, number> }> };
    accountability: {
      tasks: Record<string, {
        time: {
          wallElapsedMs: number | null;
          dimensionsMs: Record<string, number | null>;
          agentEffortMs: number | null;
          coverage: string[];
          health: Record<string, { value: unknown; source: string } | null>;
        };
        provenance: {
          calls: { tool: string; source: string }[];
          attempts: { outcome: string; nativeCorrelation: string }[];
          sources: { reference: string; hash: string; coverage: string }[];
          exposures: { level: string; coverage: string }[];
        };
      }>;
      usageSamples: { task: string | null; coverage: string; sourceSample: string }[];
    };
  };
  expect(snapshot.tasks).toEqual([expect.objectContaining({ id: taskId, state: "intake", accepting_lead: null })]);
  expect(snapshot.rooms).toEqual([expect.objectContaining({ task_id: taskId, coordinator_id: null })]);
  expect(snapshot.decisions).toEqual([]);
  expect(snapshot.details.acceptance).toEqual([]);
  expect(snapshot.details.acknowledgments).toEqual([]);
  expect(snapshot.details.progress.filter((row) => row.task_id === taskId).map((row) => row.state))
    .toEqual(expect.arrayContaining(["intake", "observed_session", "turn_ended"]));
  const provenance = snapshot.accountability.tasks[taskId]!.provenance;
  const time = snapshot.accountability.tasks[taskId]!.time;
  expect(time.wallElapsedMs).toBeGreaterThan(0);
  expect(time.dimensionsMs.execution).toBe(1000);
  expect(time.agentEffortMs).toBe(1000);
  expect(time.coverage).toEqual(expect.arrayContaining([
    "elapsed:partial", "elapsed:open",
    "review:missing", "rework:missing", "blocked:missing", "approval_wait:missing",
    "disconnected:missing", "blockers:missing", "deadline:missing", "ownership:missing",
    "uncertain_commands:missing",
  ]));
  expect(time.coverage).not.toEqual(expect.arrayContaining(["execution:missing", "effort:missing"]));
  expect(time.health.progress).toMatchObject({ value: "turn_ended", source: "task_progress" });
  expect(time.health.gates).toMatchObject({ value: ["review plan missing"] });
  expect(time.health.blockers).toBeNull();
  expect(time.health.deadline).toBeNull();
  expect(time.health.ownership).toBeNull();
  expect(time.health.uncertain_commands).toBeNull();
  expect(provenance.calls).toMatchObject([{ tool: "read", source: "omp-observed-v1" }]);
  expect(provenance.attempts).toMatchObject([{ outcome: "success", nativeCorrelation: "call-1" }]);
  expect(provenance.sources).toMatchObject([{ reference: instruction, hash, scope: directory, coverage: "partial" }]);
  expect(provenance.exposures).toMatchObject([{ level: "loaded", coverage: "observed" }]);
  expect(snapshot.usage.tasks[taskId]!.counters).toMatchObject({
    input: 3, output: 5, cacheRead: 7, cacheWrite: 11, reasoning: 2,
  });
  expect(snapshot.usage.tasks[taskId]!.estimate.USD).toBe(250000);
  expect(snapshot.accountability.usageSamples).toMatchObject([
    { task: taskId, coverage: "partial", sourceSample: "observed:epoch-1:u0" },
  ]);
  expect(JSON.stringify(snapshot)).not.toContain(rule.trim());
});

it("unions observed tool execution and attributes effort per execution while keeping unobserved dimensions unknown", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T10:00:00.000Z"));
  const { taskId } = journal.intakeOmpTask("session-union", "Review deployment");
  const base = { sessionId: "session-union", epoch: "epoch-union" };
  journal.observeOmpSession({
    ...base, sequence: 1, kind: "session", observedAt: "2026-12-24T10:00:00.000Z", cwd: directory,
  });
  const tool = (
    sequence: number, toolCallId: string, startedAt: string, endedAt: string,
    outcome: "success" | "failure" | "uncertain", run: number,
  ) => journal.observeOmpSession({
    ...base, sequence, kind: "tool", observedAt: endedAt, toolCallId, toolName: "bash",
    startedAt, endedAt, outcome, run,
  });
  tool(2, "a", "2026-12-24T10:00:01.000Z", "2026-12-24T10:00:04.000Z", "success", 1);
  tool(3, "b", "2026-12-24T10:00:03.000Z", "2026-12-24T10:00:06.000Z", "failure", 1);
  tool(4, "c", "2026-12-24T10:00:05.000Z", "2026-12-24T10:00:07.000Z", "success", 2);
  tool(5, "d", "2026-12-24T10:00:08.000Z", "2026-12-24T10:00:09.000Z", "uncertain", 2);
  journal.observeOmpSession({ ...base, sequence: 6, kind: "turn_end", run: 2, observedAt: "2026-12-24T10:00:10.000Z" });
  const projection = journal.timeHealth.project(taskId, "2026-12-24T10:05:00.000Z");
  expect(projection.wallElapsedMs).toBe(300000);
  expect(projection.dimensionsMs.execution).toBe(6000);
  expect(projection.agentEffortMs).toBe(7000);
  expect(projection.coverage).toContain("execution:partial");
  expect(projection.coverage).toContain("elapsed:partial");
  expect(projection.coverage).toContain("elapsed:open");
  expect(projection.health.progress).toMatchObject({ value: "turn_ended", source: "task_progress" });
  expect(projection.health.gates).toMatchObject({ value: ["review plan missing"] });
  expect(projection.health.blockers).toBeNull();
  expect(projection.health.deadline).toBeNull();
  expect(projection.health.ownership).toBeNull();
  expect(projection.health.uncertain_commands).toBeNull();
  expect(projection.timeToTechnicalAcceptMs).toBeNull();
  expect(projection.timeToHumanAcceptMs).toBeNull();
  expect(projection.history.time).toBe(8);
});

it("rehydrates observed time facts from retained journal events on reopen", () => {
  const { taskId } = journal.intakeOmpTask("session-backfill", "Review deployment");
  const base = { sessionId: "session-backfill", epoch: "epoch-backfill" };
  journal.observeOmpSession({
    ...base, sequence: 1, kind: "session", observedAt: "2026-12-24T10:00:00.000Z", cwd: directory,
  });
  journal.observeOmpSession({
    ...base, sequence: 2, kind: "tool", toolCallId: "call-1", toolName: "bash",
    startedAt: "2026-12-24T10:00:01.000Z", endedAt: "2026-12-24T10:00:03.000Z",
    outcome: "success", run: 1, observedAt: "2026-12-24T10:00:03.000Z",
  });
  journal.close();
  const db = new DatabaseSync(path.join(directory, "journal.db"));
  db.exec("DELETE FROM task_time_facts");
  db.close();
  journal = new Journal({ file: path.join(directory, "journal.db"), busyTimeoutMs: 100 });
  const projection = journal.timeHealth.project(taskId, "2026-12-24T10:01:00.000Z");
  expect(projection.wallElapsedMs).toBe(60000);
  expect(projection.dimensionsMs.execution).toBe(2000);
  expect(projection.agentEffortMs).toBe(2000);
  expect(projection.history.time).toBe(3);
});

it("refuses observed telemetry when no matching intake task exists", () => {
  expect(() => journal.observeOmpSession({
    sessionId: "unknown-session",
    epoch: "epoch-1",
    sequence: 1,
    observedAt: "2026-12-24T10:00:00.000Z",
    kind: "session",
    cwd: directory,
  })).toThrow(/intake task required/i);
});

it("isolates observed telemetry per intake session and records missing usage as explicit gaps", () => {
  const first = journal.intakeOmpTask("session-a", "First request").taskId;
  const second = journal.intakeOmpTask("session-b", "Second request").taskId;
  const base = {
    sessionId: "session-a",
    epoch: "epoch-a",
    observedAt: "2026-12-24T10:00:00.000Z",
  };
  journal.observeOmpSession({
    ...base, sequence: 1, kind: "usage", sampleId: "u0", usageSequence: 0,
    provider: "kz", model: "room-peer", timestamp: 1798095561433,
    usage: { tokensMissing: true },
  });
  journal.observeOmpSession({
    sessionId: "session-b", epoch: "epoch-b", observedAt: base.observedAt,
    sequence: 1, kind: "tool", toolCallId: "b-1", toolName: "bash",
    startedAt: base.observedAt, endedAt: base.observedAt, outcome: "failure",
  });
  const snapshot = journal.webSnapshot() as unknown as {
    usage: { tasks: Record<string, { counters: Record<string, number | null>; gaps: string[] }> };
    accountability: { tasks: Record<string, { provenance: { calls: { tool: string }[] } }> };
  };
  expect(snapshot.accountability.tasks[first]!.provenance.calls).toEqual([]);
  expect(snapshot.accountability.tasks[second]!.provenance.calls).toMatchObject([{ tool: "bash" }]);
  expect(snapshot.usage.tasks[first]!.counters).toMatchObject({
    input: null, output: null, cacheRead: null, cacheWrite: null, reasoning: null,
  });
  expect(snapshot.usage.tasks[first]!.gaps).toEqual(expect.arrayContaining([
    "missing:input", "missing:output", "missing:cost", "source:partial",
  ]));
});


it("flags observed usage sequence gaps and leaves incomplete cost and counters unknown", () => {
  const { taskId } = journal.intakeOmpTask("session-gaps", "Review deployment");
  const base = {
    sessionId: "session-gaps",
    epoch: "epoch-gaps",
    observedAt: "2026-12-24T10:00:00.000Z",
  };
  journal.observeOmpSession({
    ...base, sequence: 1, kind: "usage", sampleId: "u0", usageSequence: 0,
    usage: { tokensMissing: true },
  });
  journal.observeOmpSession({
    ...base, sequence: 2, kind: "usage", sampleId: "u2", usageSequence: 2,
    costTotal: 0.5, usage: { input: 4, output: 6 },
  });
  const snapshot = journal.webSnapshot() as unknown as {
    usage: {
      tasks: Record<string, {
        counters: Record<string, number | null>;
        estimate: Record<string, number>;
        samples: number;
        gaps: string[];
      }>;
      total: { gaps: string[] };
    };
  };
  const usage = snapshot.usage.tasks[taskId]!;
  expect(usage.samples).toBe(2);
  expect(usage.gaps).toEqual(expect.arrayContaining([
    "missing:cost", "missing:input", "missing:output",
    "missing:cacheRead", "source:partial",
  ]));
  expect(usage.estimate).toEqual({});
  expect(usage.counters.input).toBeNull();
  expect(snapshot.usage.total.gaps).toContain("sequence:missing");
});

it("refuses conflicting observed usage sample identities atomically", () => {
  journal.intakeOmpTask("session-conflict", "Review deployment");
  const base = {
    sessionId: "session-conflict",
    epoch: "epoch-conflict",
    observedAt: "2026-12-24T10:00:00.000Z",
  };
  journal.observeOmpSession({
    ...base, sequence: 1, kind: "usage", sampleId: "u0", usageSequence: 0,
    provider: "kz", model: "room-peer", timestamp: 1798095561433,
    usage: { input: 1, output: 2 },
  });
  const watermark = journal.highWatermark();
  expect(() => journal.observeOmpSession({
    ...base, sequence: 2, kind: "usage", sampleId: "u0", usageSequence: 1,
    provider: "kz", model: "room-peer", timestamp: 1798095561434,
    usage: { input: 3, output: 4 },
  })).toThrow(/Conflicting source sample/);
  expect(journal.highWatermark()).toBe(watermark);
});

it("records repeated observed tool calls and instruction exposures as distinct evidence while deduplicating exact replays", () => {
  const { taskId } = journal.intakeOmpTask("session-repeat", "Review deployment");
  const instruction = path.join(directory, "AGENTS.md");
  const rule = "Follow the deployment checklist.\n";
  writeFileSync(instruction, rule);
  const hash = createHash("sha256").update(rule).digest("hex");
  const base = {
    sessionId: "session-repeat",
    epoch: "epoch-repeat",
    observedAt: "2026-12-24T10:00:00.000Z",
  };
  const first = {
    ...base, sequence: 1, kind: "tool" as const, toolCallId: "call-1",
    toolName: "read", startedAt: "2026-12-24T10:00:01.000Z",
    endedAt: "2026-12-24T10:00:02.000Z", outcome: "success" as const, run: 1,
    instruction: { path: instruction, scope: directory, hash, coverage: "observed" as const },
  };
  expect(journal.observeOmpSession(first)).toEqual({ recorded: true, taskId });
  expect(journal.observeOmpSession(first)).toEqual({ recorded: false, taskId });
  expect(journal.observeOmpSession({
    ...first,
    sequence: 2,
    startedAt: "2026-12-24T10:00:03.000Z",
    endedAt: "2026-12-24T10:00:04.000Z",
    instruction: { path: instruction, scope: directory, hash, coverage: "partial" },
  })).toEqual({ recorded: true, taskId });
  const snapshot = journal.webSnapshot() as unknown as {
    accountability: {
      tasks: Record<string, { provenance: {
        calls: { subject: string }[];
        sources: { subject: string }[];
        exposures: { subject: string; level: string; coverage: string }[];
      } }>;
    };
  };
  const provenance = snapshot.accountability.tasks[taskId]!.provenance;
  expect(provenance.calls).toHaveLength(2);
  expect(new Set(provenance.calls.map((call) => call.subject)).size).toBe(2);
  expect(provenance.sources).toHaveLength(1);
  expect(provenance.exposures).toHaveLength(2);
  expect(provenance.exposures.map((exposure) => exposure.coverage).sort())
    .toEqual(["observed", "partial"]);
  expect(provenance.exposures.every((exposure) => exposure.level === "loaded" && exposure.subject.endsWith(":loaded"))).toBe(true);
});


it("keeps observed execution and turn evidence distinct across session epochs", () => {
  const { taskId } = journal.intakeOmpTask("session-resume", "Review deployment");
  const observeEpoch = (epoch: string, observedAt: string) => {
    const base = { sessionId: "session-resume", epoch, observedAt };
    journal.observeOmpSession({ ...base, sequence: 1, kind: "session", cwd: directory });
    journal.observeOmpSession({ ...base, sequence: 2, kind: "turn_end", run: 1 });
  };
  observeEpoch("epoch-1", "2026-12-24T10:00:00.000Z");
  observeEpoch("epoch-2", "2026-12-24T11:00:00.000Z");
  const snapshot = journal.webSnapshot() as unknown as {
    details: { progress: { task_id: string; state: string; evidence: string }[] };
    accountability: { tasks: Record<string, { provenance: { sources: { execution: string }[] } }> };
  };
  const turns = snapshot.details.progress.filter(
    (row) => row.task_id === taskId && row.state === "turn_ended",
  );
  expect(turns).toHaveLength(2);
  expect(turns.map((row) => row.evidence).sort()).toEqual([
    "observed:session-resume:epoch-1:run:1: OMP interactive turn ended; coverage partial; not acceptance",
    "observed:session-resume:epoch-2:run:1: OMP interactive turn ended; coverage partial; not acceptance",
  ]);
});
