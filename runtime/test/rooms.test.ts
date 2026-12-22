import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function open() {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-room-")); dirs.push(dir);
  const file = path.join(dir, "db");
  const journal = new Journal({ file, busyTimeoutMs: 100 });
  const db = new DatabaseSync(file); db.exec("PRAGMA foreign_keys=ON");
  db.exec(`INSERT INTO machines VALUES('machine','machine');
    INSERT INTO provider_sessions VALUES('s1',NULL,'omp','native1','machine','verified');
    INSERT INTO provider_sessions VALUES('s2',NULL,'claude','native2','machine','verified');`);
  return { file, journal, db };
}

it("keeps room, grant, checkpoint, uncertain command and ownership across zero sessions and reopen", () => {
  const { file, journal: j, db } = open();
  try {
    j.rooms.register({ task: "task", workflow: "workflow", room: "room", briefRevision: "rev1" });
    j.rooms.lifecycle("room", "active");
    j.rooms.attach({ room: "room", member: "first", session: "s1", actualIdentity: "first", role: "coordinator" });
    const daemon = j.ownership.acquireDaemon("daemon");
    j.ownership.enableDispatch(daemon, "reconciled pending work");
    const first = j.rooms.handover(daemon, "room", "first");
    db.exec(`INSERT INTO approvals(id,task_id,actor_identity,action,scope,revision,granted_at)
      VALUES('grant','task','human','review','task','rev1','now');
      INSERT INTO workflow_checkpoints VALUES('checkpoint','task','rev1','pending','now');
      INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision)
      VALUES('command','room','key','uncertain','rev1');
      INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token)
      VALUES('lease','writer-worktree','room','write','held',1);
      INSERT INTO policy_grants(id,revision,task_id,resource,action,candidate,plan_revision,task_revision,
        activation_evidence,capability_evidence,terminal,incarnation,run_evidence,issuer,evidence,expires_at,recorded_at)
      VALUES('authority','rev1','task','writer-worktree','dispatch','candidate','plan','rev1',
        'activated','capable','terminal','incarnation','run','human','authorized','2099','now');
      INSERT INTO command_records(command_id,contract,delivery,execution,updated_at)
      VALUES('command','{}','uncertain','unknown','now');
      INSERT INTO policy_approvals(grant_sequence,actor,evidence,expires_at,recorded_at)
      VALUES((SELECT sequence FROM policy_grants WHERE id='authority'),'human','approved','2099','now');
      INSERT INTO policy_stops(grant_sequence,cutoff,actor,evidence,stop_requested,dispatch_fenced)
      VALUES((SELECT sequence FROM policy_grants WHERE id='authority'),1,'human','stop evidence','now','now');
      INSERT INTO policy_stop_workers(stop_sequence,terminal,incarnation,run_evidence,evidence,confirmed_at)
      VALUES((SELECT sequence FROM policy_grants WHERE id='authority'),'terminal','incarnation','run','stopped','now');`);
    j.rooms.lifecycle("room", "suspended");
    j.rooms.detach("first");
    expect(j.rooms.continuation("room").members.filter(m => m.detached_at === null)).toHaveLength(0);
    expect(j.rooms.continuation("room").approvals).toHaveLength(1);
    expect(j.rooms.continuation("room").resources).toHaveLength(1);
    expect(j.rooms.continuation("room").checkpoints).toHaveLength(1);
    expect(j.rooms.continuation("room").commands[0]?.state).toBe("uncertain");
    const resumed = new Journal({ file, busyTimeoutMs: 100 });
    const state = resumed.rooms.continuation("room");
    expect(state.room.lifecycle).toBe("suspended");
    expect(state.room.coordinator_generation).toBe(first.generation);
    expect(state.commands).toHaveLength(1);
    expect(state.grants[0]?.id).toBe("authority");
    expect(state.policyApprovals).toHaveLength(1);
    expect(state.stops).toHaveLength(1);
    expect(state.workerStops[0]?.evidence).toBe("stopped");
    expect(state.commands[0]?.delivery).toBe("uncertain");
    expect(state.resources[0]?.state).toBe("held");
    expect(() => resumed.rooms.register({ task: "task", workflow: "workflow", room: "other", briefRevision: "rev1" })).toThrow();
    resumed.rooms.attach({ room: "room", member: "second", session: "s2", actualIdentity: "second", role: "coordinator" });
    expect(resumed.rooms.continuation("room").room.lifecycle).toBe("suspended");
    expect(() => resumed.rooms.handover(daemon, "room", "second")).toThrow();
    resumed.rooms.lifecycle("room", "active");
    expect(() => resumed.rooms.handover(daemon, "room", "second")).toThrow();
    expect(() => resumed.rooms.handover(daemon, "room", "second", { generation: first.generation, evidence: "not yet reconciled" })).toThrow("Unresolved command attempts");
    expect(() => resumed.ownership.acquireCoordinator(daemon, "room", "second", { generation: first.generation, evidence: "bypass attempt" })).toThrow("Unresolved command attempts");
    db.exec("UPDATE commands SET state='failed' WHERE id='command'; UPDATE command_records SET delivery='acknowledged',execution='failed' WHERE command_id='command'");
    const second = resumed.rooms.handover(daemon, "room", "second", { generation: first.generation, evidence: "explicit handover after reconciliation" });
    expect(second.generation).toBe(first.generation + 1);
    expect(() => resumed.ownership.assertDispatch(first)).toThrow();
    expect(resumed.rooms.continuation("room").approvals).toHaveLength(1);
    resumed.close();
  } finally { if (db.isOpen) db.close(); j.close(); }
});

it("registers independent rooms, dependencies and logged cross-room communication without UI side effects", () => {
  const { journal: j, db } = open();
  try {
    j.rooms.register({ task: "a", workflow: "w", room: "a", briefRevision: "r" });
    j.rooms.register({ task: "b", workflow: "w", room: "b", briefRevision: "r" });
    j.rooms.attach({ room: "a", member: "observer", session: "s1", actualIdentity: "observer", role: "observer" });
    j.rooms.dependency("a", "b", "integration");
    j.rooms.lifecycle("a", "active");
    expect(() => j.rooms.lifecycle("a", "completed")).toThrow("Unresolved room dependencies");
    expect(() => j.rooms.dependency("b", "a", "review")).toThrow("Cyclic");
    j.rooms.communicate({ from: "a", to: "b", sender: "observer", message: "ready for review" });
    expect(j.rooms.continuation("b").communications[0]?.message).toBe("ready for review");
    expect(j.rooms.continuation("a").dependencies).toHaveLength(1);
    expect(() => j.rooms.attach({ room: "a", member: "duplicate", session: "s1", actualIdentity: "same", role: "observer" })).toThrow();
    const daemon = j.ownership.acquireDaemon("owner");
    expect(() => j.rooms.handover(daemon, "a", "observer")).toThrow();
    expect(() => j.ownership.acquireCoordinator(daemon, "a", "observer")).toThrow("Active coordinator member");
    expect(() => j.ownership.acquireCoordinator(daemon, "a", "missing")).toThrow("Active coordinator member");
    j.rooms.detach("observer");
    expect(() => j.ownership.acquireCoordinator(daemon, "a", "observer")).toThrow("Active coordinator member");
    expect(db.prepare("SELECT count(*) AS n FROM tabs").get()?.n).toBe(0);
    expect(db.prepare("SELECT count(*) AS n FROM resource_ownership").get()?.n).toBe(0);
  } finally { db.close(); j.close(); }
});

it("enforces lifecycle and retains blocked uncertain work instead of resetting it", () => {
  const { journal: j, db } = open();
  try {
    j.rooms.register({ task: "t", workflow: "w", room: "r", briefRevision: "rev" });
    expect(() => j.rooms.lifecycle("r", "completed")).toThrow();
    j.rooms.lifecycle("r", "active");
    db.exec("INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision) VALUES('c','r','k','uncertain','rev')");
    j.rooms.lifecycle("r", "blocked");
    expect(j.rooms.continuation("r").commands[0]?.state).toBe("uncertain");
    j.rooms.lifecycle("r", "active");
    expect(() => j.rooms.lifecycle("r", "completed")).toThrow("Unresolved room commands");
    db.exec("UPDATE commands SET state='failed' WHERE id='c'");
    j.rooms.lifecycle("r", "completed"); j.rooms.lifecycle("r", "archived");
    expect(() => j.rooms.lifecycle("r", "active")).toThrow();
  } finally { db.close(); j.close(); }
});
