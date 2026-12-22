import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, afterEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { coordinator } from "./coordinator-fixture.js";
import { payloadHash, type CommandContract } from "../src/persistence/commands.js";
import type { DispatchFence } from "../src/persistence/ownership.js";
import { recordAuthority } from "./policy-fixture.js";
let dir: string, file: string, j: Journal, f: DispatchFence;
const c: CommandContract = { id:"cmd",roomId:"room",idempotencyKey:"key",machineId:"machine",coreId:"core",terminalId:"terminal",incarnation:"inc",provider:"omp",runEvidence:"verified run",workflowId:"wf",taskId:"task",revision:"r1",authorization:"grant-1",authorityRevision:"g1",resource:"worktree",action:"pane.adopt",candidate:"candidate",planRevision:"plan1",payloadHash:payloadHash(Buffer.from("hello")) };
const a = { id:"attempt",commandId:"cmd",targetSessionId:"terminal",targetIncarnation:"inc",runEvidence:"verified run",payloadHash:c.payloadHash };
const e = { id:"marker",aggregateId:"command:cmd",aggregateSequence:1,sourceId:"ledger",connectionEpoch:"local",lifetime:"daemon",observedAt:"2026-12-19",payloadVersion:1,payload:{} };
beforeEach(() => {
 dir=mkdtempSync(path.join(tmpdir(),"kz-commands-")); file=path.join(dir,"db"); j=new Journal({file,busyTimeoutMs:100});
 const db=new DatabaseSync(file); db.exec(`PRAGMA foreign_keys=ON;
 INSERT INTO machines VALUES('machine','machine');
 INSERT INTO core_instances(id,machine_id,external_id) VALUES('core','machine','core');
 INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES('terminal','core','terminal','inc');
 INSERT INTO workflows(id,state) VALUES('wf','active');
 INSERT INTO tasks(id,workflow_id,state,brief_revision) VALUES('task','wf','active','r1');
 INSERT INTO rooms(id,task_id,lifecycle) VALUES('room','task','active');`); db.close();
 const daemon=j.ownership.acquireDaemon("main"); j.ownership.enableDispatch(daemon,"reconciled"); f=coordinator(j,file,daemon,"room","lead");
 recordAuthority(j, c);
});
afterEach(()=>{ j.close(); rmSync(dir,{recursive:true,force:true}); });
function send(write:()=>undefined) { j.commitAttempt(e,{version:1,state:{}},a,f,write); }
it("persists full command contract and rejects local key conflicts",()=>{
 expect(j.commands.prepare(c)).toBe("cmd"); expect(j.commands.prepare(c)).toBe("cmd");
 expect(()=>j.commands.prepare({...c,payloadHash:payloadHash(Buffer.from("changed"))})).toThrow(/CONFLICT/);
 expect(()=>j.commands.prepare({...c,id:"bad",idempotencyKey:"other",machineId:"wrong"})).toThrow(/mismatch/);
 expect(()=>j.commands.prepare({...c,authorization:""})).toThrow(/Incomplete/);
 j.close(); j=new Journal({file,busyTimeoutMs:100}); expect(j.commands.prepare(c)).toBe("cmd");
});
it("deduplicates semantic triggers across snapshots/reconnect and reopen atomically",()=>{
 const trigger={taskId:"task",revision:"r1",kind:"run-complete",cause:"run-42"};
 expect(j.commands.trigger(trigger,c)).toBe("cmd");
 j.close(); j=new Journal({file,busyTimeoutMs:100});
 expect(j.commands.trigger(trigger,{...c,id:"candidate-other"})).toBe("cmd");
 expect(()=>j.commands.trigger(trigger,{...c,runEvidence:"other run"})).toThrow(/CONFLICT/);
 const db=new DatabaseSync(file,{readOnly:true}); expect(db.prepare("SELECT count(*) n FROM commands").get()?.n).toBe(1); db.close();
});
it("commits marker before write, keeps delivery independent of execution and forbids resend",()=>{
 j.commands.prepare(c); let writes=0;
 send(()=>{ const db=new DatabaseSync(file,{readOnly:true}); expect(db.prepare("SELECT state FROM command_attempts").get()?.state).toBe("unresolved"); db.close(); writes++; });
 expect(j.commands.state("cmd")).toEqual({delivery:"submitted",execution:"unknown"});
 expect(()=>send(()=>{ writes++; })).toThrow(/already attempted/); expect(writes).toBe(1);
 j.commands.reconcile({id:"ack",attemptId:a.id,delivery:"acknowledged",evidence:"verified response",observedAt:"now"});
 expect(j.commands.state("cmd")).toEqual({delivery:"acknowledged",execution:"unknown"});
 j.commands.reconcile({id:"done",attemptId:a.id,execution:"completed",evidence:"verified result",observedAt:"later"});
 expect(j.commands.state("cmd")).toEqual({delivery:"acknowledged",execution:"completed"});
 expect(()=>j.commands.reconcile({id:"conflict",attemptId:a.id,execution:"failed",evidence:"contradiction",observedAt:"later"})).toThrow(/conflict/);
});
it.each([false,true])("recovers uncertain with no resend when write started=%s", started=>{
 j.commands.prepare(c); let writes=0;
 expect(()=>send(()=>{if(started) writes++; throw new Error("crash boundary");})).toThrow();
 j.close(); j=new Journal({file,busyTimeoutMs:100}); expect(j.recoverAttempts()).toBe(1); expect(j.recoverAttempts()).toBe(0);
 expect(j.commands.state("cmd")).toEqual({delivery:"uncertain",execution:"unknown"});
 expect(()=>send(()=>{ writes++; })).toThrow(/already attempted/); expect(writes).toBe(started?1:0);
 j.commands.reconcile({id:"result",attemptId:a.id,execution:"execution_observed",evidence:"run-linked evidence",observedAt:"now"});
 expect(j.commands.state("cmd")).toEqual({delivery:"uncertain",execution:"execution_observed"});
});
it("does not write on marker COMMIT failure or mismatched run/hash",()=>{
 j.commands.prepare(c); let writes=0;
 expect(()=>j.commitAttempt(e,{version:1,state:{}},{...a,runEvidence:"wrong"},f,()=>{ writes++; })).toThrow(/mismatch/);
 const db=new DatabaseSync(file); db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE bad_fk(id TEXT REFERENCES commands(id) DEFERRABLE INITIALLY DEFERRED);
 CREATE TRIGGER reject_marker AFTER INSERT ON command_attempts BEGIN INSERT INTO bad_fk VALUES('missing'); END;`); db.close();
 expect(()=>send(()=>{ writes++; })).toThrow(/FOREIGN KEY/); expect(writes).toBe(0);
 const reader=new DatabaseSync(file,{readOnly:true}); expect(reader.prepare("SELECT count(*) n FROM command_attempts").get()?.n).toBe(0); reader.close();
});
