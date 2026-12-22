import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { coordinator } from "./coordinator-fixture.js";
import { command, recordAuthority, register, sendContract } from "./policy-fixture.js";

let dir: string;
let file: string;
let journal: Journal;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz-owner-"));
  file = path.join(dir, "db");
  journal = new Journal({ file, busyTimeoutMs: 10 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON;
    INSERT INTO workflows VALUES('w','active',NULL);
    INSERT INTO tasks VALUES('t','w','active',NULL,NULL),('t2','w','active',NULL,NULL);
    INSERT INTO rooms(id,task_id,lifecycle) VALUES('r','t','active'),('r2','t2','active');
    INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision,created_at) VALUES('c','r','key','planned','grant','now');
    INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token,owner_identity,lease_until)
    VALUES('old','worktree','r2','write','unknown_writer',1,'old','2000-01-01');`);
  db.close();
  register(file);
  recordAuthority(journal);
  journal.commands.prepare(command);
});
afterEach(() => { journal.close(); rmSync(dir, { recursive: true, force: true }); });
function active() {
  const daemon = journal.ownership.acquireDaemon("d");
  journal.ownership.enableDispatch(daemon, "reconciliation complete");
  return coordinator(journal, file, daemon, "r", "coordinator");
}

it("allows exactly one of two simultaneous startup connections to own dispatch", async () => {
  const gate = new SharedArrayBuffer(4);
  const workers = ["one", "two"].map(owner => new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
      // Worker eval is CommonJS; exercise the built ESM loading boundary in each independent startup.
      const { Journal } = await import(workerData.module);
      const journal = new Journal({ file: workerData.file, busyTimeoutMs: 1000 });
      parentPort.postMessage('ready');
      Atomics.wait(new Int32Array(workerData.gate), 0, 0);
      try {
        const fence = journal.ownership.acquireDaemon(workerData.owner);
        journal.ownership.enableDispatch(fence, 'startup reconciliation');
        parentPort.postMessage('owner');
      } catch { parentPort.postMessage('refused'); }
      journal.close();
    })().catch(error => { throw error; });
  `, { eval: true, workerData: { file, owner, gate, module: new URL('../dist/persistence/journal.js', import.meta.url).href } }));
  const ready = workers.map(worker => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    worker.once('message', () => resolve()); worker.once('error', reject);
    return promise;
  });
  const results = workers.map(worker => {
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    worker.on('message', value => { if (value !== 'ready') resolve(value); });
    worker.once('error', reject);
    return promise;
  });
  await Promise.all(ready);
  Atomics.store(new Int32Array(gate), 0, 1);
  Atomics.notify(new Int32Array(gate), 0);
  expect((await Promise.all(results)).sort()).toEqual(['owner', 'refused']);
  await Promise.all(workers.map(worker => worker.terminate()));
});
it("serializes startup contenders and preserves generation across release/reopen", () => {
  const first = journal.ownership.acquireDaemon("first");
  const second = new Journal({ file, busyTimeoutMs: 10 });
  try {
    expect(() => second.ownership.acquireDaemon("second")).toThrow(/disposition/);
    journal.ownership.releaseDaemon(first);
    const next = second.ownership.acquireDaemon("second");
    expect(next.generation).toBe(first.generation + 1);
    expect(() => journal.ownership.enableDispatch(first, "stale reconnect")).toThrow(/Stale/);
  } finally { second.close(); }
});
it("starts dispatch disabled and fences daemon and coordinator handovers", () => {
  const daemon = journal.ownership.acquireDaemon("d");
  const first = coordinator(journal, file, daemon, "r", "first");
  expect(() => journal.ownership.assertDispatch(first, "c")).toThrow(/disabled/);
  journal.ownership.enableDispatch(daemon, "verified state");
  journal.ownership.assertDispatch(first, "c");
  const db = new DatabaseSync(file);
  db.exec("UPDATE commands SET state='failed' WHERE id='c'");
  db.close();
  const next = coordinator(journal, file, daemon, "r", "next", { generation: first.generation, evidence: "prior coordinator detached and authority revoked" });
  expect(() => journal.ownership.assertDispatch(first, "c")).toThrow(/coordinator/);
  journal.ownership.assertDispatch(next, "c");
  const replacement = journal.ownership.acquireDaemon("new", { generation: daemon.generation, evidence: "prior process verified stopped" });
  expect(() => journal.ownership.assertDispatch(next, "c")).toThrow(/Stale/);
  expect(replacement.generation).toBe(2);
});
it("does not treat expired daemon or resource leases as stopped writers", () => {
  const fence = active();
  const db = new DatabaseSync(file);
  db.exec("UPDATE daemon_ownership SET lease_until='2000-01-01'");
  expect(() => journal.ownership.acquireDaemon("other")).toThrow(/disposition/);
  expect(() => journal.ownership.reassignResource(fence, "worktree", "new", { generation: 1, evidence: "" })).toThrow(/disposition/);
  expect(db.prepare("SELECT state FROM resource_ownership WHERE id='old'").get()?.state).toBe("unknown_writer");
  expect(journal.ownership.reassignResource(fence, "worktree", "new", { generation: 1, evidence: "verified old process stopped; worktree inspected" })).toBe(2);
  expect(() => journal.ownership.reassignResource(fence, "worktree", "third", { generation: 1, evidence: "old receipt" })).toThrow(/Stale/);
  expect(db.prepare("SELECT owner_identity FROM resource_ownership WHERE id='new'").get()?.owner_identity).toBe("coordinator");
  db.close();
});
it("serializes handover against the synchronous write boundary and rejects cross-room commands", () => {
  const fence = active();
  const second = new Journal({ file, busyTimeoutMs: 1 });
  try {
    const crossRoom = fence;
    const authorized = coordinator(journal, file, fence.daemon, command.roomId, "lead");
    journal.ownership.reassignResource(authorized, command.resource, "reconciled", {
      generation: 1, evidence: "previous writer stopped and worktree verified",
    });
    const { event, snapshot, attempt } = sendContract();
    expect(() => journal.commitAttempt(event, snapshot, attempt, crossRoom, () => { throw new Error("must not write"); })).toThrow(/room/);
    journal.commitAttempt(event, snapshot, attempt, authorized, () => {
      expect(() => second.ownership.acquireDaemon("contender", { generation: 1, evidence: "handover" })).toThrow(/locked/);
    });
  } finally { second.close(); }
});
it("keeps stale reconnect fenced after reopening the journal", () => {
  const fence = active();
  const db = new DatabaseSync(file);
  db.exec("UPDATE commands SET state='failed' WHERE id='c'");
  db.close();
  coordinator(journal, file, fence.daemon, "r", "replacement", { generation: 1, evidence: "verified handover" });
  journal.close();
  journal = new Journal({ file, busyTimeoutMs: 10 });
  expect(() => journal.ownership.assertDispatch(fence, "c")).toThrow(/coordinator/);
});
