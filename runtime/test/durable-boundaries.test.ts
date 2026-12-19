import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal, type Observation } from "../src/persistence/journal.js";
import type { DispatchFence } from "../src/persistence/ownership.js";

let directory: string;
let file: string;
let journal: Journal;
let fence: DispatchFence;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "kz-boundaries-"));
  file = path.join(directory, "db");
  journal = new Journal({ file, busyTimeoutMs: 100 });
});
afterEach(() => {
  journal.close();
  rmSync(directory, { recursive: true, force: true });
});
const observation = (id = "event"): Observation => ({
  id,
  aggregateId: "aggregate",
  aggregateSequence: 1,
  sourceId: "core",
  sourceSequence: 1,
  connectionEpoch: "epoch",
  lifetime: "lifetime",
  lifetimeEvidence: "verified hello boot identity",
  observedAt: "2026-12-19T00:00:00Z",
  payloadVersion: 1,
  payload: { status: "observed" },
});
function seedCommand() {
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
      INSERT INTO machines VALUES('machine','machine');
      INSERT INTO core_instances(id,machine_id,external_id) VALUES('core','machine','external');
      INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES('terminal','core','external','incarnation');
      INSERT INTO workflows(id,state) VALUES('workflow','active');
      INSERT INTO tasks(id,workflow_id,state) VALUES('task','workflow','active');
      INSERT INTO rooms(id,task_id,lifecycle) VALUES('room','task','active');
      INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision) VALUES('command','room','key','prepared','revision');`);
  } finally {
    db.close();
  }
}
function authorize() {
  const daemon = journal.ownership.acquireDaemon("daemon");
  journal.ownership.enableDispatch(daemon, "test reconciliation");
  fence = journal.ownership.acquireCoordinator(daemon, "room", "coordinator");
}
const attempt = {
  id: "attempt",
  commandId: "command",
  targetSessionId: "terminal",
  targetIncarnation: "incarnation",
  runEvidence: "verified run",
  payloadHash: "hash",
};

it("publishes only committed events visible to a separate reader, then ACKs; redelivery only ACKs", () => {
  const order: string[] = [];
  const publish = () => {
    const reader = new DatabaseSync(file, { readOnly: true });
    try {
      expect(
        reader.prepare("SELECT event_id FROM events").get()?.event_id,
      ).toBe("event");
      expect(
        reader.prepare("SELECT version FROM state_snapshots").get()?.version,
      ).toBe(1);
      expect(
        reader.prepare("SELECT source_sequence FROM ingestion_cursors").get()
          ?.source_sequence,
      ).toBe(1);
    } finally {
      reader.close();
    }
    order.push("publish");
  };
  journal.ingest(
    observation(),
    { version: 1, state: {} },
    () => order.push("ack"),
    publish,
  );
  journal.ingest(
    observation(),
    { version: 1, state: {} },
    () => order.push("ack"),
    publish,
  );
  expect(order).toEqual(["publish", "ack", "ack"]);
  expect(journal.eventsAfter(0, 10)[0]?.lifetimeEvidence).toBe(
    "verified hello boot identity",
  );
});
it("does not publish or ACK rejected transactions, and preserves the prior projection and cursor", () => {
  journal.ingest(observation(), { version: 1, state: { status: "original" } });
  const effects: string[] = [];
  expect(() =>
    journal.ingest(
      { ...observation("other"), aggregateSequence: 2, sourceSequence: 2 },
      { version: 0, state: {} },
      () => effects.push("ack"),
      () => effects.push("publish"),
    ),
  ).toThrow();
  expect(effects).toEqual([]);
  expect(journal.snapshot("aggregate")).toEqual({
    version: 1,
    state: { status: "original" },
  });
  expect(journal.cursor("core", "lifetime", "epoch")).toBe(1);
  expect(journal.eventsAfter(0, 10).map((e) => e.id)).toEqual(["event"]);
});
it("keeps source sequence reuse across connection epochs and missing source sequences distinct", () => {
  journal.ingest(observation(), { version: 1, state: {} });
  journal.ingest(
    {
      ...observation("second"),
      aggregateSequence: 2,
      connectionEpoch: "epoch2",
    },
    { version: 2, state: {} },
  );
  journal.ingest(
    {
      ...observation("third"),
      aggregateSequence: 3,
      sourceSequence: undefined,
    },
    { version: 3, state: {} },
  );
  expect(
    journal.eventsAfter(0, 10).map((e) => [e.id, e.sourceSequence]),
  ).toEqual([
    ["event", 1],
    ["second", 1],
    ["third", undefined],
  ]);
  expect(journal.cursor("core", "lifetime", "epoch2")).toBe(1);
  expect(journal.cursor("core", "lifetime", "epoch")).toBe(1);
});
it("commits the attempt and evidence before invoking write, then recovers unresolved as uncertain without resending", () => {
  seedCommand();
  authorize();
  let writes = 0;
  journal.commitAttempt(
    observation(),
    { version: 1, state: {} },
    attempt,
    fence,
    () => {
      const reader = new DatabaseSync(file, { readOnly: true });
      try {
        expect(
          reader
            .prepare(
              "SELECT state,run_evidence,payload_hash FROM command_attempts",
            )
            .get(),
        ).toMatchObject({
          state: "unresolved",
          run_evidence: "verified run",
          payload_hash: "hash",
        });
      } finally {
        reader.close();
      }
      writes++;
    },
  );
  journal.close();
  journal = new Journal({ file, busyTimeoutMs: 100 });
  expect(journal.recoverAttempts()).toBe(1);
  expect(journal.recoverAttempts()).toBe(0);
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    expect(
      reader.prepare("SELECT state FROM command_attempts").get()?.state,
    ).toBe("uncertain");
  } finally {
    reader.close();
  }
  expect(writes).toBe(1);
});
it("rejects an attempt without its command and rolls back event, projection and cursor without writing", () => {
  seedCommand();
  authorize();
  const setup = new DatabaseSync(file);
  setup.exec("DELETE FROM commands");
  setup.close();
  let writes = 0;
  expect(() =>
    journal.commitAttempt(
      observation(),
      { version: 1, state: {} },
      attempt,
      fence,
      () => writes++,
    ),
  ).toThrow();
  expect(writes).toBe(0);
  expect(journal.eventsAfter(0, 10)).toEqual([]);
  expect(journal.snapshot("aggregate")).toBeUndefined();
  expect(journal.cursor("core", "lifetime", "epoch")).toBeUndefined();
});
it("does not publish, ACK or write when COMMIT itself fails a deferred foreign key", () => {
  seedCommand();
  authorize();
  const setup = new DatabaseSync(file);
  try {
    setup.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
      CREATE TABLE deferred_checks(id TEXT REFERENCES commands(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER require_missing_command AFTER INSERT ON events BEGIN
        INSERT INTO deferred_checks VALUES('missing');
      END;`);
  } finally {
    setup.close();
  }
  const effects: string[] = [];
  expect(() =>
    journal.ingest(
      observation(),
      { version: 1, state: {} },
      () => effects.push("ack"),
      () => effects.push("publish"),
    ),
  ).toThrow(/FOREIGN KEY/);
  expect(() =>
    journal.commitAttempt(
      observation(),
      { version: 1, state: {} },
      attempt,
      fence,
      () => effects.push("write"),
    ),
  ).toThrow(/FOREIGN KEY/);
  expect(effects).toEqual([]);
  expect(journal.eventsAfter(0, 10)).toEqual([]);
  expect(journal.snapshot("aggregate")).toBeUndefined();
  expect(journal.cursor("core", "lifetime", "epoch")).toBeUndefined();
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    expect(
      reader.prepare("SELECT count(*) AS count FROM command_attempts").get()
        ?.count,
    ).toBe(0);
  } finally {
    reader.close();
  }
});
it("rejects stale terminal incarnation evidence before writing", () => {
  seedCommand();
  authorize();
  let writes = 0;
  expect(() =>
    journal.commitAttempt(
      observation(),
      { version: 1, state: {} },
      { ...attempt, targetIncarnation: "stale" },
      fence,
      () => writes++,
    ),
  ).toThrow(/Stale terminal incarnation/);
  expect(writes).toBe(0);
  expect(journal.eventsAfter(0, 10)).toEqual([]);
});
it('journals reordered events without regressing a newer authoritative projection', () => {
  journal.ingest({ ...observation('newer'), aggregateSequence: 2, sourceSequence: 8 },
    { version: 2, state: { status: 'newer' } });
  journal.ingest({ ...observation('older'), sourceSequence: 3 },
    { version: 1, state: { status: 'older' } });
  expect(journal.snapshot('aggregate')).toEqual({ version: 2, state: { status: 'newer' } });
  expect(journal.cursor('core', 'lifetime', 'epoch')).toBe(8);
  expect(journal.eventsAfter(0, 10).map(e => e.id)).toEqual(['newer', 'older']);
});
it("fails closed when WAL cannot be enabled", () => {
  expect(() => new Journal({ file: ":memory:", busyTimeoutMs: 100 })).toThrow(
    /durability/,
  );
});
it("verifies FULL/WAL/FKs on a second writer connection", () => {
  const second = new Journal({ file, busyTimeoutMs: 100 });
  try {
    expect(second.settings()).toEqual({
      journalMode: "wal",
      synchronous: 2,
      foreignKeys: 1,
      busyTimeoutMs: 100,
    });
    second.ingest(observation(), { version: 1, state: {} });
    expect(journal.eventsAfter(0, 10).map((e) => e.id)).toEqual(["event"]);
  } finally {
    second.close();
  }
});
