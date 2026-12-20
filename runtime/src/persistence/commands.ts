import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { DispatchFence } from "./ownership.js";
import type { CommandAttempt } from "./journal.js";
import type { Action, Policy } from "./policy.js";

export interface CommandContract {
  id: string;
  roomId: string;
  idempotencyKey: string;
  machineId: string;
  coreId: string;
  terminalId: string;
  incarnation: string;
  provider: string;
  runEvidence: string;
  workflowId: string;
  taskId: string;
  revision: string;
  authorization: string;
  authorityRevision: string;
  action: Action;
  resource: string;
  candidate: string;
  planRevision: string;
  payloadHash: string;
}
export interface TriggerContract {
  taskId: string;
  revision: string;
  kind: string;
  /** Stable semantic event/run identity; never a snapshot ID or connection epoch. */
  cause: string;
}
export interface Outcome {
  id: string;
  attemptId: string;
  delivery?: "acknowledged";
  execution?: "execution_observed" | "completed" | "failed";
  evidence: string;
  observedAt: string;
}
function required(value: object): void {
  if (Object.values(value).some(v => typeof v !== "string" || !v.trim()))
    throw new Error("Incomplete command evidence");
}
function contract(c: CommandContract): string {
  required(c);
  if (!/^[a-f0-9]{64}$/.test(c.payloadHash)) throw new Error("Invalid payload hash");
  return JSON.stringify([c.id,c.roomId,c.idempotencyKey,c.machineId,c.coreId,c.terminalId,
    c.incarnation,c.provider,c.runEvidence,c.workflowId,c.taskId,c.revision,
    c.authorization,c.authorityRevision,c.payloadHash,c.action,c.resource,c.candidate,c.planRevision]);
}
export function payloadHash(payload: Uint8Array): string {
  return createHash("sha256").update(payload).digest("hex");
}

/** Internal durable library. Evidence is supplied by a trusted policy/identity gateway,
 * not accepted from unauthenticated IPC. No target dedup capability is assumed.
 */
export class CommandLedger {
  constructor(private readonly db: DatabaseSync, private readonly policy: Policy) {}

  private transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = action(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  private prepareInside(c: CommandContract): string {
    const encoded = contract(c);
    const old = this.db.prepare(`SELECT c.id,r.contract FROM commands c
      LEFT JOIN command_records r ON r.command_id=c.id WHERE c.room_id=? AND c.idempotency_key=?`).get(c.roomId,c.idempotencyKey);
    if (old) {
      if (old.contract !== encoded) throw new Error("COMMAND_DEDUP_CONFLICT");
      return String(old.id);
    }
    if (!this.db.prepare(`SELECT t.id FROM tasks t JOIN rooms r ON r.task_id=t.id
      JOIN terminal_sessions s ON s.id=? JOIN core_instances core ON core.id=s.core_instance_id
      WHERE t.id=? AND t.workflow_id=? AND r.id=? AND s.incarnation=?
      AND core.id=? AND core.machine_id=?`).get(c.terminalId,c.taskId,c.workflowId,c.roomId,c.incarnation,c.coreId,c.machineId))
      throw new Error("Command target/task mismatch");
    const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision,target_session_id,target_incarnation,created_at)
      VALUES(?,?,?,'prepared',?,?,?,?)`).run(c.id,c.roomId,c.idempotencyKey,c.authorityRevision,c.terminalId,c.incarnation,now);
    this.db.prepare("INSERT INTO command_records(command_id,contract,updated_at) VALUES(?,?,?)").run(c.id,encoded,now);
    this.policy.queue(c);
    return c.id;
  }

  prepare(c: CommandContract): string {
    return this.transaction(() => this.prepareInside(c));
  }

  /** Trigger and command commit together; reconnect/snapshot replay returns the original command. */
  trigger(t: TriggerContract, c: CommandContract): string {
    required(t);
    if (t.taskId !== c.taskId || t.revision !== c.revision) throw new Error("Trigger scope mismatch");
    const encoded = JSON.stringify([t.taskId,t.revision,t.kind,t.cause]);
    const key = createHash("sha256").update(encoded).digest("hex");
    return this.transaction(() => {
      const old = this.db.prepare("SELECT command_id,contract FROM trigger_records WHERE dedup_key=?").get(key);
      if (old) {
        const stored = this.db.prepare("SELECT contract FROM command_records WHERE command_id=?").get(old.command_id!);
        const canonical = { ...c, id: String(old.command_id) };
        if (old.contract !== encoded || stored?.contract !== contract(canonical)) throw new Error("TRIGGER_DEDUP_CONFLICT");
        return String(old.command_id);
      }
      const id = this.prepareInside(c);
      this.db.prepare("INSERT INTO workflow_triggers(id,task_id,dedup_key,command_id,observed_at) VALUES(?,?,?,?,?)").run(key,t.taskId,key,id,new Date().toISOString());
      this.db.prepare("INSERT INTO trigger_records VALUES(?,?,?)").run(key,encoded,id);
      return id;
    });
  }

  /** Called under the journal's writer reservation before marker commit and again at send. */
  assertAttempt(a: CommandAttempt, fence: DispatchFence, initial: boolean): void {
    const row = this.db.prepare(`SELECT c.*,r.contract FROM commands c LEFT JOIN command_records r ON r.command_id=c.id WHERE c.id=?`).get(a.commandId);
    if (!row || row.room_id !== fence.room) throw new Error("Command scope mismatch");
    if (initial && this.db.prepare("SELECT id FROM command_attempts WHERE command_id=?").get(a.commandId)) throw new Error("Command already attempted; no resend");
    if (!this.db.prepare("SELECT id FROM terminal_sessions WHERE id=? AND incarnation=?").get(a.targetSessionId,a.targetIncarnation))
      throw new Error("Stale terminal incarnation");
    if (!row.contract) throw new Error("Missing prepared command contract");
    const values = JSON.parse(String(row.contract)) as string[];
    if (values[5] !== a.targetSessionId || values[6] !== a.targetIncarnation || values[8] !== a.runEvidence || values[14] !== a.payloadHash)
      throw new Error("Attempt contract mismatch");
  }

  markSubmitted(id: string): void {
    this.db.prepare(`UPDATE command_records SET delivery='submitted',updated_at=? WHERE command_id=? AND delivery='prepared'`).run(new Date().toISOString(),id);
  }

  state(id: string): { delivery: string; execution: string } | undefined {
    const row = this.db.prepare("SELECT delivery,execution FROM command_records WHERE command_id=?").get(id);
    return row ? { delivery: String(row.delivery), execution: String(row.execution) } : undefined;
  }

  reconcile(o: Outcome): void {
    required({ id:o.id, attemptId:o.attemptId, evidence:o.evidence, observedAt:o.observedAt });
    if ((!o.delivery && !o.execution) || (o.delivery && o.delivery !== "acknowledged") ||
      (o.execution && !["execution_observed","completed","failed"].includes(o.execution))) throw new Error("Invalid outcome");
    this.transaction(() => {
      const a = this.db.prepare(`SELECT a.command_id,r.delivery,r.execution FROM command_attempts a
        JOIN command_records r ON r.command_id=a.command_id WHERE a.id=?`).get(o.attemptId);
      if (!a) throw new Error("Unknown attempt");
      if (this.db.prepare("SELECT 1 FROM policy_unsent WHERE attempt_id=?").get(o.attemptId)) throw new Error("Known-unsent attempt cannot have a target outcome");
      const prior = this.db.prepare("SELECT * FROM command_outcomes WHERE id=?").get(o.id);
      if (prior) {
        if (prior.attempt_id !== o.attemptId || prior.delivery !== (o.delivery ?? null) || prior.execution !== (o.execution ?? null) || prior.evidence !== o.evidence || prior.observed_at !== o.observedAt)
          throw new Error("Outcome conflict");
        return;
      }
      if ((a.execution === "completed" || a.execution === "failed") && o.execution && o.execution !== a.execution)
        throw new Error("Terminal outcome conflict");
      this.db.prepare("INSERT INTO command_outcomes VALUES(?,?,?,?,?,?)").run(o.id,o.attemptId,o.delivery ?? null,o.execution ?? null,o.evidence,o.observedAt);
      this.db.prepare(`UPDATE command_records SET delivery=?,execution=?,updated_at=? WHERE command_id=?`).run(o.delivery ?? a.delivery!,o.execution ?? a.execution!,o.observedAt,a.command_id!);
      this.db.prepare("UPDATE command_attempts SET state='resolved' WHERE id=?").run(o.attemptId);
    });
  }
}
