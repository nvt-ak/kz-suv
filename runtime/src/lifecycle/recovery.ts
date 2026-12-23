import { constants, fstatSync, openSync, closeSync, readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Context } from "../config/load.js";
import { readOperator, OPERATOR_CREDENTIAL_FILE } from "../ipc/gateway.js";
import { readLock } from "./lock.js";
import { isProcessAlive, verifyIdentity } from "./identity.js";
import { cliHerdrControl, type HerdrControl } from "../provider/omp-herdr.js";
import type { PriorDisposition } from "../persistence/ownership.js";
import path from "node:path";

const text = z.string().trim().min(1).max(2048);
const recoverySchema = z.strictObject({
  generation: z.number().int().positive(),
  principal: text,
  token: z.string().regex(/^[a-f0-9]{64}$/),
  evidence: text,
  /** Each uncertain command needs an independently verified terminal disposition. */
  commands: z.array(z.strictObject({ id: text, evidence: text })),
  resources: z.array(z.strictObject({ id: text, evidence: text })),
  provisions: z.array(z.strictObject({ id: text, evidence: text })),
});

/** Restart can reclaim a retained fence only when the former daemon is proven dead and no work is uncertain. */
export function verifySafeRestart(context: Context, ownsCurrentLock = true): PriorDisposition | undefined {
  if (ownsCurrentLock) {
    const lock = readLock(context.paths.lock);
    if (lock.kind !== "held" || lock.record.pid !== process.pid)
      throw new Error("Automatic restart requires the new daemon's lock");
  }
  const db = new DatabaseSync(context.paths.db, { readOnly: true });
  try {
    const owner = db.prepare("SELECT generation,owner_identity FROM daemon_ownership WHERE singleton=1 AND owner_identity<>''")
      .get() as { generation: number; owner_identity: string } | undefined;
    if (!owner) return undefined;
    const pending = db.prepare("SELECT command_id,execution FROM command_records WHERE execution NOT IN ('completed','failed') ORDER BY command_id")
      .all() as { command_id: string; execution: string }[];
    const held = db.prepare("SELECT COUNT(*) AS n FROM resource_ownership WHERE state='held' AND mode='write'")
      .get() as { n: number };
    const provisions = db.prepare("SELECT state FROM state_snapshots WHERE aggregate_id LIKE 'omp-provision:%'")
      .all() as { state: string }[];
    const uncertain = provisions.filter(p => !["blocked", "completed"].includes(
      z.object({ status: text }).parse(JSON.parse(p.state)).status));
    const history = db.prepare("SELECT evidence FROM ownership_history WHERE kind='daemon' AND scope='singleton' AND generation=?")
      .get(owner.generation) as { evidence: string } | undefined;
    let recorded: unknown;
    try { recorded = JSON.parse(history?.evidence ?? ""); } catch { /* legacy history has no process identity */ }
    const identity = z.object({ kind: z.literal("daemon-process"), owner: z.literal(owner.owner_identity),
      pid: z.number().int().positive(), startedAt: text }).safeParse(recorded);
    const blockers: string[] = [];
    if (pending.length || held.n || uncertain.length)
      blockers.push(`${pending.length} uncertain command(s)${pending.length ? ` [${pending.map(c => `${c.command_id} (${c.execution})`).join(", ")}]` : ""}, ${held.n} held writer(s), ${uncertain.length} unresolved provision(s)`);
    if (!identity.success) blockers.push("prior daemon identity unknown");
    else if (verifyIdentity(identity.data) !== "gone") blockers.push("prior daemon is not proven dead");
    if (blockers.length) throw new Error(`Automatic restart blocked: ${blockers.join("; ")}; use authorized recover`);
    if (!identity.success) throw new Error("Automatic restart blocked: prior daemon identity unknown; use authorized recover");
    return { generation: owner.generation, evidence: `automatic clean restart: prior daemon pid ${identity.data.pid} verified gone; no uncertain commands, held writers or unresolved provisions` };
  } finally { db.close(); }
}

/** Recovery is opt-in, never inferred from a dead process or an expired lease. */
export function verifyRecovery(context: Context, file: string, control: Pick<HerdrControl, "list"> = cliHerdrControl): PriorDisposition {
  const operator = readOperator(path.join(context.paths.runtimeDir, OPERATOR_CREDENTIAL_FILE));
  if (!operator) throw new Error("Recovery requires a provisioned operator credential");
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let raw: string;
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== process.getuid?.() || (st.mode & 0o777) !== 0o600 || st.size > 65536)
      throw new Error("Recovery manifest must be an owner-only regular file");
    raw = readFileSync(fd, "utf8");
  } finally { closeSync(fd); }
  const request = recoverySchema.parse(JSON.parse(raw));
  if (request.principal !== operator.principal ||
    !timingSafeEqual(Buffer.from(request.token, "hex"), Buffer.from(operator.token, "hex")))
    throw new Error("Recovery operator authentication failed");
  // The child holds its own lock here; reject any other lock owner.
  const lock = readLock(context.paths.lock);
  if (lock.kind !== "held" || lock.record.pid !== process.pid) throw new Error("Recovery requires the current daemon lock");
  const db = new DatabaseSync(context.paths.db, { readOnly: true });
  try {
    const owner = db.prepare("SELECT generation,owner_identity FROM daemon_ownership WHERE singleton=1").get() as { generation: number; owner_identity: string } | undefined;
    if (!owner?.owner_identity || owner.generation !== request.generation) throw new Error("Recovery generation mismatch or prior owner already released");
    const commands = db.prepare(`SELECT r.command_id,r.delivery,r.execution,a.run_evidence FROM command_records r
      LEFT JOIN command_attempts a ON a.command_id=r.command_id`).all() as { command_id: string; delivery: string; execution: string; run_evidence: string | null }[];
    // execution_observed proves a turn ended, not task completion or release of its writer.
    // Keep it in the reconciliation manifest rather than silently marking the task done.
    const pending = commands.filter(c => c.execution !== "completed" && c.execution !== "failed");
    if (pending.length !== request.commands.length || new Set(request.commands.map(c => c.id)).size !== pending.length ||
      pending.some(c => !request.commands.some(d => d.id === c.command_id))) throw new Error("Recovery must account for every uncertain command exactly once");
    const bindings = db.prepare(`SELECT o.id,b.run_evidence FROM resource_ownership o
      LEFT JOIN resource_bindings b ON b.ownership_id=o.id WHERE o.state='held' AND o.mode='write'`).all() as { id: string; run_evidence: string | null }[];
    if (bindings.length !== request.resources.length || new Set(request.resources.map(r => r.id)).size !== bindings.length ||
      bindings.some(b => !request.resources.some(r => r.id === b.id))) throw new Error("Recovery must account for every retained writer resource exactly once");
    if (bindings.some(b => !b.run_evidence)) throw new Error("Recovery blocked: missing retained writer identity");
    const provisions = db.prepare("SELECT aggregate_id,state FROM state_snapshots WHERE aggregate_id LIKE 'omp-provision:%'").all() as { aggregate_id: string; state: string }[];
    const uncertain = provisions.filter(p => !["blocked", "completed"].includes(z.object({ status: text }).parse(JSON.parse(p.state)).status));
    if (uncertain.length !== request.provisions.length || new Set(request.provisions.map(p => p.id)).size !== uncertain.length ||
      uncertain.some(p => !request.provisions.some(r => r.id === p.aggregate_id)))
      throw new Error("Recovery must account for every nonterminal provision receipt exactly once");
    const listed = z.object({ spaces: z.array(z.object({ tabs: z.array(z.object({ terminals: z.array(z.object({ pane: z.string(), terminal: z.string() })) })) })) }).parse(control.list());
    const live = listed.spaces.flatMap(s => s.tabs.flatMap(t => t.terminals));
    for (const provision of uncertain) {
      const state = z.object({ terminalId: text.optional(), paneId: text.optional() }).parse(JSON.parse(provision.state));
      if (!state.terminalId || !state.paneId) throw new Error(`Recovery blocked: unbound provision ${provision.aggregate_id} needs independent pane disposition`);
      if (live.some(p => p.terminal === state.terminalId || p.pane === state.paneId))
        throw new Error(`Recovery blocked: provision pane ${state.paneId} remains in App`);
    }
    for (const command of [...pending, ...bindings.map(b => ({ command_id: b.id, run_evidence: b.run_evidence }))]) {
      if (!command.run_evidence) throw new Error(`Recovery blocked: missing attempt for ${command.command_id}`);
      const run = z.object({ terminal: text, pid: z.number().int().positive() }).parse(JSON.parse(command.run_evidence));
      if (live.some(p => p.terminal === run.terminal)) throw new Error(`Recovery blocked: OMP terminal ${run.terminal} remains in App`);
      if (isProcessAlive(run.pid)) throw new Error(`Recovery blocked: OMP pid ${run.pid} remains live`);
    }
    return { generation: request.generation, evidence: `operator:${request.principal}; ${request.evidence}; ${[...request.commands, ...request.resources, ...request.provisions].map(c => `${c.id}: ${c.evidence}`).join("; ")}` };
  } finally { db.close(); }
}
