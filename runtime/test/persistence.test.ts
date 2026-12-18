import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

let directory: string;
let journal: Journal;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "kz-journal-"));
  journal = new Journal({
    file: path.join(directory, "journal.db"),
    busyTimeoutMs: 100,
  });
});
afterEach(() => {
  journal?.close();
  rmSync(directory, { recursive: true, force: true });
});
const event = (id: string, lifetime = "boot-a") => ({
  id,
  aggregateId: "terminal-a",
  aggregateSequence: 1,
  sourceId: "core-a",
  sourceSequence: 1,
  connectionEpoch: "connection-a",
  lifetime,
  observedAt: "2026-12-18T00:00:00Z",
  payloadVersion: 1,
  payload: { state: "working" },
});

describe("durable ingestion", () => {
  it("commits event, snapshot and cursor before acknowledgment and survives reopen", () => {
    const input = event("event-a");
    const ack = journal.ingest(
      input,
      { version: 1, state: { phase: "working" } },
      () => {
        expect(journal.snapshot("terminal-a")?.state).toEqual({
          phase: "working",
        });
        expect(journal.cursor("core-a", "boot-a", "connection-a")).toBe(1);
      },
    );
    expect(ack.inserted).toBe(true);
    journal.close();
    journal = new Journal({
      file: path.join(directory, "journal.db"),
      busyTimeoutMs: 100,
    });
    expect(journal.eventsAfter(0, 10).map((e) => e.id)).toEqual(["event-a"]);
    expect(journal.settings()).toEqual({
      journalMode: "wal",
      synchronous: 2,
      foreignKeys: 1,
      busyTimeoutMs: 100,
    });
  });
  it("deduplicates re-delivery but does not deduplicate source sequence across lifetimes", () => {
    expect(
      journal.ingest(event("event-a"), { version: 1, state: {} }).inserted,
    ).toBe(true);
    expect(
      journal.ingest(event("event-a"), { version: 1, state: {} }).inserted,
    ).toBe(false);
    expect(
      journal.ingest(
        { ...event("event-b", "boot-b"), aggregateSequence: 2 },
        { version: 2, state: {} },
      ).inserted,
    ).toBe(true);
    expect(journal.eventsAfter(0, 10).map((e) => e.id)).toEqual([
      "event-a",
      "event-b",
    ]);
  });
  it("rolls back journal, projection and cursor on constraint failure, without ACK", () => {
    journal.ingest(event("event-a"), { version: 1, state: { phase: "ready" } });
    let acknowledged = false;
    expect(() =>
      journal.ingest(
        { ...event("event-b"), sourceSequence: 2 },
        { version: 2, state: {} },
        () => {
          acknowledged = true;
        },
      ),
    ).toThrow();
    expect(acknowledged).toBe(false);
    expect(journal.eventsAfter(0, 10).map((e) => e.id)).toEqual(["event-a"]);
    expect(journal.snapshot("terminal-a")?.state).toEqual({ phase: "ready" });
    expect(journal.cursor("core-a", "boot-a", "connection-a")).toBe(1);
  });
  it("does not regress the ingestion cursor on out-of-order observed source events", () => {
    journal.ingest(
      { ...event("event-a"), sourceSequence: 5 },
      { version: 1, state: {} },
    );
    journal.ingest(
      { ...event("event-b"), sourceSequence: 3, aggregateSequence: 2 },
      { version: 2, state: {} },
    );
    expect(journal.cursor("core-a", "boot-a", "connection-a")).toBe(5);
    expect(journal.eventsAfter(0, 10).map((e) => e.sourceSequence)).toEqual([
      5, 3,
    ]);
  });
});
