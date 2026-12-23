import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { loadContext } from "../src/config/load.js";
import { Journal } from "../src/persistence/journal.js";
import { ownIdentity } from "../src/lifecycle/identity.js";
import { acquireLock, releaseLock } from "../src/lifecycle/lock.js";
import { verifyRecovery } from "../src/lifecycle/recovery.js";

let root: string | undefined;
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); root = undefined; });
it("refuses a live pane, live worker or unaccounted command without changing owner", () => {
  root = mkdtempSync(join(tmpdir(), "kz-recovery-"));
  mkdirSync(join(root, "runtime"), { mode: 0o700 });
  const context = loadContext({ argv: ["recover", "--data-dir", root], env: {} });
  const journal = new Journal({ file: context.paths.db, busyTimeoutMs: 1000 });
  journal.ownership.acquireDaemon("previous-daemon");
  journal.close();
  const db = new DatabaseSync(context.paths.db);
  // Recovery only reads retained records; seed a compact legacy record without its upstream graph.
  db.exec("PRAGMA foreign_keys=OFF");
  const id = ownIdentity()!;
  const lock = { schemaVersion: 1 as const, pid: id.pid, startedAt: id.startedAt,
    bootId: "test-current", createdAt: new Date().toISOString(), version: "0.1.0" };
  expect(acquireLock(context.paths.lock, lock).ok).toBe(true);
  const token = "b".repeat(64);
  writeFileSync(join(root, "runtime", "policy.operator.json"), JSON.stringify({ principal: "operator", token }), { mode: 0o600 });
  const commandId = "command:uncertain";
  db.prepare("INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision,target_session_id,target_incarnation,attempt_marker_event_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(commandId, "room", "key", "prepared", "r1", "session", "incarnation", null, new Date().toISOString());
  db.prepare("INSERT INTO command_records(command_id,contract,delivery,execution,updated_at) VALUES(?,?,?,?,?)")
    .run(commandId, "{}", "submitted", "unknown", new Date().toISOString());
  db.prepare(`INSERT INTO command_attempts(id,command_id,marker_event_id,target_session_id,target_incarnation,run_evidence,payload_hash,state,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run("omp:uncertain", commandId, "marker", "session", "incarnation",
      JSON.stringify({ terminal: "t20c", pid: process.pid }), "a".repeat(64), "resolved", new Date().toISOString());
  db.close();
  const manifest = join(root, "recovery.json");
  const save = (commands: unknown[]) => writeFileSync(manifest, JSON.stringify({ generation: 1, principal: "operator", token,
    evidence: "Verified terminated daemon and task disposition", commands, resources: [], provisions: [] }), { mode: 0o600 });
  const control = (terminals: { pane: string; terminal: string }[]) => ({ list: () => ({ spaces: [{ tabs: [{ terminals }] }] }) });
  try {
    save([]);
    expect(() => verifyRecovery(context, manifest, control([]))).toThrow(/account for every uncertain command/);
    save([{ id: commandId, evidence: "Confirmed command cannot execute" }]);
    expect(() => verifyRecovery(context, manifest, control([{ pane: "p1", terminal: "t20c" }]))).toThrow(/remains in App/);
    expect(() => verifyRecovery(context, manifest, control([]))).toThrow(/remains live/);
    const priorDb = new DatabaseSync(context.paths.db);
    priorDb.prepare("UPDATE command_attempts SET run_evidence=? WHERE id='omp:uncertain'")
      .run(JSON.stringify({ terminal: "t20c", pid: 2147483647 }));
    priorDb.close();
    expect(verifyRecovery(context, manifest, control([]))).toMatchObject({ generation: 1,
      evidence: expect.stringContaining(commandId) });
    const receiptDb = new DatabaseSync(context.paths.db);
    receiptDb.exec("PRAGMA foreign_keys=OFF");
    receiptDb.prepare("INSERT INTO state_snapshots(aggregate_id,version,state,event_id) VALUES(?,?,?,?)")
      .run("omp-provision:uncertain", 1, JSON.stringify({ status: "submitted", paneId: "p1", terminalId: "t20c" }), "event");
    receiptDb.close();
    expect(() => verifyRecovery(context, manifest, control([]))).toThrow(/account for every nonterminal provision receipt/);
    const check = new DatabaseSync(context.paths.db, { readOnly: true });
    try { expect(check.prepare("SELECT generation FROM daemon_ownership").get()).toMatchObject({ generation: 1 }); }
    finally { check.close(); }
  } finally { releaseLock(context.paths.lock, lock); }
});
