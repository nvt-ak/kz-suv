import { mkdtempSync, rmSync } from "node:fs";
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
