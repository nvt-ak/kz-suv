import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { restoreDatabase } from "../src/persistence/backup.js";

it("snapshots committed WAL data and blocks dispatch until post-snapshot reconciliation", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-restore-"));
  const file = path.join(dir, "live.db");
  const backup = path.join(dir, "backup.db");
  const restored = path.join(dir, "restored.db");
  try {
    const live = new Journal({ file, busyTimeoutMs: 100 });
    const original = live.ownership.acquireDaemon("old");
    live.ingest(
      {
        id: "before",
        aggregateId: "a",
        aggregateSequence: 1,
        sourceId: "s",
        lifetime: "l",
        connectionEpoch: "e",
        observedAt: "2026-12-22",
        payloadVersion: 1,
        payload: {},
      },
      { version: 1, state: {} },
    );
    const manifest = live.backup(backup);
    expect(manifest.journalPosition).toBe(1);
    live.ingest(
      {
        id: "after",
        aggregateId: "a",
        aggregateSequence: 2,
        sourceId: "s",
        lifetime: "l",
        connectionEpoch: "e",
        observedAt: "2026-12-22",
        payloadVersion: 1,
        payload: {},
      },
      { version: 1, state: {} },
    );
    expect(() => restoreDatabase(backup, restored, "")).toThrow(/disposition/);
    restoreDatabase(backup, restored, "old dispatcher verified stopped");
    const recovered = new Journal({ file: restored, busyTimeoutMs: 100 });
    try {
      expect(recovered.highWatermark()).toBe(1);
      expect(recovered.eventsAfter(0, 10).map((x) => x.id)).toEqual(["before"]);
      expect(() =>
        recovered.ownership.enableDispatch(original, "old evidence"),
      ).toThrow(/Stale/);
      const next = recovered.ownership.acquireDaemon("new");
      expect(next.generation).toBeGreaterThan(original.generation);
      expect(() =>
        recovered.ownership.enableDispatch(next, "snapshot ledger only"),
      ).toThrow(/Restore history/);
      expect(() => recovered.ownership.reconcileRestore(next, "")).toThrow(
        /evidence/,
      );
      recovered.ownership.reconcileRestore(
        next,
        "authoritative post-snapshot commands, live executions, grants, revocations, ownership and resources checked",
      );
      recovered.ownership.enableDispatch(next, "gap reconciled");
    } finally {
      recovered.close();
    }
    live.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("rejects altered snapshots and destinations with stale WAL sidecars", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-restore-reject-"));
  try {
    const source = new Journal({
      file: path.join(dir, "source"),
      busyTimeoutMs: 100,
    });
    const backup = path.join(dir, "snapshot");
    source.backup(backup);
    source.close();
    const db = new DatabaseSync(backup);
    db.exec("CREATE TABLE tampered(x TEXT)");
    db.close();
    expect(() =>
      restoreDatabase(backup, path.join(dir, "target"), "verified stopped"),
    ).toThrow(/checksum/);
    writeFileSync(path.join(dir, "target-wal"), "stale WAL");
    expect(() =>
      restoreDatabase(backup, path.join(dir, "target"), "verified stopped"),
    ).toThrow(/unused and offline/);
    const manifest = JSON.parse(
      readFileSync(`${backup}.manifest.json`, "utf8"),
    );
    expect(manifest.artifactsCoverage.included).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
