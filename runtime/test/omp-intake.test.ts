import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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

it("replays the same task id for the same session at the same instant", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1700000000000);
  const first = journal.intakeOmpTask("session-one", "Review deployment safety");
  const replay = journal.intakeOmpTask("session-one", "Unrelated second prompt");
  expect(replay.taskId).toBe(first.taskId);
  const snapshot = journal.webSnapshot();
  expect(snapshot.tasks).toEqual([expect.objectContaining({ id: first.taskId })]);
});
