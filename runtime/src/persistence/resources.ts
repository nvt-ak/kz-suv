import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import path from "node:path";
import type { DispatchFence, Ownership } from "./ownership.js";
import type { Policy } from "./policy.js";
import { absolutePath, allocateWorktree, inspectRepository, instructionPins, pinRepositories,
  type RepositoryPin, type RepositoryPreparation } from "./workspaces.js";

type Row = Record<string, SQLOutputValue>;
export type Resource =
  | { kind: "worktree" | "database" | "cache"; path: string }
  | { kind: "port"; host: string; port: number; protocol: "tcp" | "udp" }
  | { kind: "service" | "external"; authority: string; scope: string };
export interface WorkerBinding { writer: string; terminal: string; incarnation: string; runEvidence: string }
export interface ResourceLease {
  id: string; key: string; generation: number; room: string; coordinatorGeneration: number; worker: WorkerBinding;
}
export interface Disposition {
  generation: number;
  worker: WorkerBinding;
  kind: "stopped" | "released";
  verifier: string;
  evidence: string;
}
export interface WorkspacePreparation {
  id: string;
  kind: "code" | "read" | "docs" | "conversation";
  taskRevision: string;
  worker: WorkerBinding;
  repositories: RepositoryPreparation[];
  resources: { resource: Resource; mode: "read" | "write" }[];
  instructions: string[];
  setupEvidence: string;
  acknowledgment: string;
  /** Private task artifact directory; required for code/read assignments. */
  artifacts?: string;
  /** Explicit, already verified handover receipts; never infer ownership from a folder name. */
  reuse?: ResourceLease[];
}
interface PreparationRecord {
  request: WorkspacePreparation;
  repositories: RepositoryPin[];
  instructions: { path: string; hash: string }[];
  leases: ResourceLease[];
}
interface Identity { kind: Resource["kind"]; path?: string; host?: string; port?: number; protocol?: string; authority?: string; scope?: string }

/** Stable global identity; paths and subtree scopes overlap independently of room/task names. */
export function resourceIdentity(resource: Resource): { key: string; identity: Identity } {
  let identity: Identity;
  if ("path" in resource) identity = { kind: resource.kind, path: absolutePath(resource.path) };
  else if (resource.kind === "port") {
    if (!Number.isInteger(resource.port) || resource.port < 1 || resource.port > 65535 || !resource.host.trim())
      throw new Error("Invalid port identity");
    // DNS/loopback aliases cannot safely establish separate bind scopes. Reserve machine-wide per protocol/port.
    identity = { kind: "port", host: "*", port: resource.port, protocol: resource.protocol };
  } else {
    if (!resource.authority.trim() || !resource.scope.startsWith("/") || resource.scope.includes("\\"))
      throw new Error("Canonical resource authority and absolute scope required");
    const scope = path.posix.normalize(resource.scope).replace(/\/$/, "") || "/";
    identity = { kind: resource.kind, authority: resource.authority, scope };
  }
  return { key: JSON.stringify(identity), identity };
}
function overlaps(a: Identity, b: Identity): boolean {
  if (a.path && b.path) return a.path === b.path || a.path.startsWith(`${b.path.endsWith(path.sep) ? b.path : b.path + path.sep}`) ||
    b.path.startsWith(`${a.path.endsWith(path.sep) ? a.path : a.path + path.sep}`);
  if (a.kind !== b.kind) return false;
  if (a.kind === "port") return a.protocol === b.protocol && a.port === b.port;
  if (a.authority !== b.authority) return false;
  const left = a.scope!, right = b.scope!;
  return left === right || left.startsWith(right.endsWith("/") ? right : right + "/") || right.startsWith(left.endsWith("/") ? left : left + "/");
}
function bindingRequired(worker: WorkerBinding): void {
  if (Object.values(worker).some(v => !v.trim())) throw new Error("Verified worker identity required");
}

/** Trusted local APIs, serialized by the same database write lock as command admission/final write. Not an OS sandbox. */
export class ResourceRegistry {
  constructor(private readonly db: DatabaseSync, private readonly ownership: Ownership, private readonly policy: Policy) {}

  private transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = action(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  private claim(fence: DispatchFence, resource: Resource, mode: "read" | "write", worker: WorkerBinding): ResourceLease {
    this.ownership.assertDispatch(fence);
    bindingRequired(worker);
    if (!this.db.prepare("SELECT 1 FROM terminal_sessions WHERE id=? AND incarnation=?").get(worker.terminal, worker.incarnation))
      throw new Error("Unknown worker incarnation");
    const { key, identity } = resourceIdentity(resource);
    const rows = this.db.prepare(`SELECT o.*,d.identity FROM resource_ownership o LEFT JOIN resource_definitions d USING(resource_key)
      WHERE o.state IN('held','unknown_writer','quarantined')`).all();
    for (const row of rows) {
      let legacyIdentity: Identity | undefined;
      if (!row.identity && path.isAbsolute(String(row.resource_key))) legacyIdentity = { kind: "worktree", path: absolutePath(String(row.resource_key)) };
      const conflicting = row.resource_key === key || (row.identity && overlaps(identity, JSON.parse(String(row.identity)) as Identity)) ||
        (legacyIdentity && overlaps(identity, legacyIdentity));
      if (conflicting && (mode === "write" || row.mode === "write")) throw new Error(`Resource conflict: ${row.resource_key}`);
    }
    this.policy.assertResourceReassignable(key, fence.room);
    this.db.prepare("INSERT OR IGNORE INTO resource_definitions VALUES(?,?,?)").run(key, resource.kind, JSON.stringify(identity));
    const generation = Number(this.db.prepare("SELECT coalesce(max(fence_token),0)+1 AS generation FROM resource_ownership WHERE resource_key=?").get(key)!.generation);
    const id = randomUUID();
    this.db.prepare(`INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token,owner_identity)
      VALUES(?,?,?,?,'held',?,?)`).run(id, key, fence.room, mode, generation, worker.writer);
    this.db.prepare("INSERT INTO resource_bindings VALUES(?,?,?,?,?,?)").run(id, fence.generation, worker.writer, worker.terminal, worker.incarnation, worker.runEvidence);
    this.db.prepare("INSERT INTO room_resources(id,room_id,ownership_id,ownership_mode,fence_token) VALUES(?,?,?,?,?)")
      .run(randomUUID(), fence.room, id, mode, generation);
    return { id, key, generation, room: fence.room, coordinatorGeneration: fence.generation, worker: { ...worker } };
  }

  acquire(fence: DispatchFence, resource: Resource, mode: "read" | "write", worker: WorkerBinding): ResourceLease {
    return this.transaction(() => this.claim(fence, resource, mode, worker));
  }

  private current(lease: ResourceLease): Row {
    const row = this.db.prepare(`SELECT o.*,b.coordinator_generation,b.writer,b.terminal,b.incarnation,b.run_evidence
      FROM resource_ownership o JOIN resource_bindings b ON b.ownership_id=o.id WHERE o.id=?`).get(lease.id);
    if (!row || row.resource_key !== lease.key || row.fence_token !== lease.generation || row.room_id !== lease.room ||
        row.coordinator_generation !== lease.coordinatorGeneration || row.writer !== lease.worker.writer ||
        row.terminal !== lease.worker.terminal || row.incarnation !== lease.worker.incarnation || row.run_evidence !== lease.worker.runEvidence || row.state === "released")
      throw new Error("Stale resource ownership");
    return row;
  }

  markUnknown(fence: DispatchFence, lease: ResourceLease, evidence: string, quarantine = false): void {
    this.transaction(() => {
      this.ownership.assertDispatch(fence);
      if (!evidence.trim()) throw new Error("Disposition evidence required");
      this.current(lease);
      if (lease.room !== fence.room) throw new Error("Cross-room ownership change");
      this.db.prepare("UPDATE resource_ownership SET state=?,disposition_evidence=? WHERE id=?")
        .run(quarantine ? "quarantined" : "unknown_writer", evidence, lease.id);
    });
  }

  private release(lease: ResourceLease, disposition: Disposition): void {
    const row = this.current(lease);
    if (disposition.generation !== lease.generation || disposition.worker.writer !== lease.worker.writer ||
        disposition.worker.terminal !== lease.worker.terminal || disposition.worker.incarnation !== lease.worker.incarnation ||
        disposition.worker.runEvidence !== lease.worker.runEvidence ||
        !disposition.verifier.trim() || !disposition.evidence.trim() || !["stopped", "released"].includes(disposition.kind))
      throw new Error("Verified prior worker disposition required; expiry or quarantine is not release");
    this.policy.assertResourceReassignable(lease.key, String(row.room_id));
    this.db.prepare("UPDATE resource_ownership SET state='released',disposition_evidence=? WHERE id=?")
      .run(JSON.stringify(disposition), lease.id);
    this.db.prepare("UPDATE execution_workspaces SET state='handed_over' WHERE id IN (SELECT workspace_id FROM execution_workspace_resources WHERE ownership_id=?)").run(lease.id);
  }

  handover(fence: DispatchFence, lease: ResourceLease, next: WorkerBinding, disposition: Disposition, acknowledgment: string): ResourceLease {
    return this.transaction(() => {
      this.ownership.assertDispatch(fence);
      if (!acknowledgment.trim()) throw new Error("New writer acknowledgment required");
      const row = this.current(lease);
      this.release(lease, disposition);
      const definition = this.db.prepare("SELECT identity FROM resource_definitions WHERE resource_key=?").get(lease.key)!;
      const identity = JSON.parse(String(definition.identity)) as Identity;
      const resource = (identity.path ? { kind: identity.kind, path: identity.path } : identity) as Resource;
      const acquired = this.claim(fence, resource, row.mode as "read" | "write", next);
      this.db.prepare(`INSERT INTO resource_handovers(prior_ownership_id,next_ownership_id,disposition,verifier,evidence,acknowledgment)
        VALUES(?,?,?,?,?,?)`).run(lease.id, acquired.id, disposition.kind, disposition.verifier, disposition.evidence, acknowledgment);
      return acquired;
    });
  }

  releaseVerified(fence: DispatchFence, lease: ResourceLease, disposition: Disposition): void {
    this.transaction(() => {
      this.ownership.assertDispatch(fence);
      if (fence.room !== lease.room) throw new Error("Cross-room release requires explicit handover");
      this.release(lease, disposition);
      this.db.prepare(`INSERT INTO resource_handovers(prior_ownership_id,disposition,verifier,evidence,acknowledgment)
        VALUES(?,?,?,?,?)`).run(lease.id, disposition.kind, disposition.verifier, disposition.evidence, "release only; no cleanup authority");
    });
  }

  prepare(fence: DispatchFence, input: WorkspacePreparation): { id: string; candidate: string; repositories: RepositoryPin[]; leases: ResourceLease[] } {
    // Detach caller-owned objects before allocation and keep failed allocations recoverable, never auto-clean them.
    input = structuredClone(input);
    if (!["code", "read", "docs", "conversation"].includes(input.kind)) throw new Error("Unknown assignment kind");
    bindingRequired(input.worker);
    if (input.kind !== "code" && input.repositories.some(repo => repo.create)) throw new Error("Only code assignments allocate worktrees");
    if (!input.id.trim() || !input.setupEvidence.trim() || !input.acknowledgment.trim() ||
        ((input.kind === "code" || input.kind === "read") && !input.artifacts) ||
        (input.kind === "code" && !input.repositories.length) || (input.kind === "read" && !input.repositories.length))
      throw new Error("Incomplete workspace preparation");
    this.transaction(() => {
      this.ownership.assertDispatch(fence);
      const task = this.db.prepare("SELECT t.brief_revision FROM tasks t JOIN rooms r ON r.task_id=t.id WHERE r.id=?").get(fence.room);
      if (task?.brief_revision !== input.taskRevision) throw new Error("Workspace task revision mismatch");
      this.db.prepare("INSERT INTO execution_workspaces VALUES(?,?,?,?,'preparing',?,NULL,?,?)")
        .run(input.id, fence.room, input.taskRevision, input.kind, input.worker.writer, JSON.stringify({ request: input }), input.setupEvidence);
    });
    try {
      const leases = this.transaction(() => {
        const leases: ResourceLease[] = [];
        const requested = [
          ...input.repositories.map(repo => ({ resource: { kind: "worktree" as const, path: repo.cwd }, mode: input.kind === "code" ? "write" as const : "read" as const })),
          ...input.resources,
          ...(input.artifacts ? [{ resource: { kind: "cache" as const, path: input.artifacts }, mode: "write" as const }] : []),
        ];
        const reused = new Set<string>();
        for (const item of requested) {
          const key = resourceIdentity(item.resource).key;
          const prior = input.reuse?.find(lease => lease.key === key);
          if (prior) {
            const row = this.current(prior);
            if (row.state !== "held" || row.mode !== item.mode || prior.room !== fence.room ||
                prior.coordinatorGeneration !== fence.generation || prior.worker.writer !== input.worker.writer ||
                prior.worker.terminal !== input.worker.terminal || prior.worker.incarnation !== input.worker.incarnation ||
                prior.worker.runEvidence !== input.worker.runEvidence || reused.has(prior.id)) throw new Error("Invalid workspace handover receipt");
            this.policy.assertResourceReassignable(key, fence.room);
            if (this.db.prepare(`SELECT 1 FROM execution_workspaces w JOIN execution_workspace_resources r ON r.workspace_id=w.id
                WHERE r.ownership_id=? AND w.state IN('preparing','ready')`).get(prior.id)) throw new Error("Ownership already bound to a workspace");
            reused.add(prior.id); leases.push(prior);
          } else leases.push(this.claim(fence, item.resource, item.mode, input.worker));
        }
        if (reused.size !== (input.reuse?.length ?? 0)) throw new Error("Unused workspace handover receipt");
        for (const lease of leases) this.db.prepare("INSERT INTO execution_workspace_resources VALUES(?,?)").run(input.id, lease.id);
        return leases;
      });
      if (input.artifacts) mkdirSync(absolutePath(input.artifacts), { recursive: true, mode: 0o700 });
      for (const repo of input.repositories) if (repo.create) {
        if (input.kind !== "code") throw new Error("Only code assignments allocate worktrees");
        allocateWorktree(repo);
      }
      const repositories = input.repositories.map(repo => inspectRepository(repo, input.kind === "code"));
      const instructions = instructionPins(input.instructions);
      const candidate = pinRepositories(repositories);
      const preparation: PreparationRecord = { request: input, repositories, instructions, leases };
      this.transaction(() => {
        this.ownership.assertDispatch(fence);
        const task = this.db.prepare("SELECT t.brief_revision FROM tasks t JOIN rooms r ON r.task_id=t.id WHERE r.id=?").get(fence.room);
        if (task?.brief_revision !== input.taskRevision) throw new Error("Workspace task revision changed during setup");
        for (const lease of leases) if (this.current(lease).state !== "held") throw new Error("Workspace ownership changed during setup");
        this.db.prepare("UPDATE execution_workspaces SET state='ready',candidate=?,preparation=? WHERE id=?")
          .run(candidate, JSON.stringify(preparation), input.id);
      });
      return { id: input.id, candidate, repositories, leases };
    } catch (error) {
      this.db.prepare("UPDATE execution_workspaces SET state='blocked',evidence=? WHERE id=?").run(String(error), input.id);
      throw error;
    }
  }

  /** Called inside admission and again immediately before write. No registered workspace can silently drift. */
  assertCommand(commandId: string, fence: DispatchFence): void {
    const grant = this.db.prepare(`SELECT g.* FROM policy_grants g JOIN policy_commands p ON p.grant_sequence=g.sequence WHERE p.command_id=?`).get(commandId);
    if (!grant) return; // Policy reports missing authority.
    const assignmentKind = grant.action === "task.dispatch" ? "code" :
      grant.action === "task.dispatch.read" ? "read" : grant.action === "task.dispatch.docs" ? "docs" : undefined;
    const matching = this.db.prepare(`SELECT w.* FROM execution_workspaces w JOIN execution_workspace_resources wr ON wr.workspace_id=w.id
      JOIN resource_ownership o ON o.id=wr.ownership_id WHERE o.resource_key=? AND w.room_id=? ORDER BY w.rowid DESC LIMIT 1`).get(grant.resource!, fence.room);
    const definition = this.db.prepare("SELECT 1 FROM resource_definitions WHERE resource_key=?").get(grant.resource!);
    if (!definition) {
      const workspace = this.db.prepare("SELECT 1 FROM execution_workspaces WHERE room_id=?").get(fence.room);
      if (assignmentKind || workspace) throw new Error("Workspace command references an unregistered resource");
      return; // Non-workspace policy actions remain governed by their KZ-13 contracts.
    }
    if (!matching) throw new Error("Verified execution workspace required for registered resources");
    if (assignmentKind && matching.kind !== assignmentKind)
      throw new Error(`Dispatch requires a ${assignmentKind} workspace`);
    const lease = this.db.prepare(`SELECT o.*,b.coordinator_generation,b.terminal,b.incarnation,b.run_evidence FROM resource_ownership o
      JOIN resource_bindings b ON b.ownership_id=o.id JOIN execution_workspace_resources wr ON wr.ownership_id=o.id
      WHERE wr.workspace_id=? AND o.resource_key=? AND o.room_id=? AND o.state='held'
      AND b.terminal=? AND b.incarnation=? AND b.run_evidence=? AND b.coordinator_generation=?`)
      .get(matching?.id ?? null, grant.resource!, fence.room, grant.terminal!, grant.incarnation!, grant.run_evidence!, fence.generation);
    if (!lease || lease.coordinator_generation !== fence.generation || lease.terminal !== grant.terminal ||
        lease.incarnation !== grant.incarnation || lease.run_evidence !== grant.run_evidence) throw new Error("Resource writer binding is not current");
    if (assignmentKind && lease.mode !== (assignmentKind === "read" ? "read" : "write"))
      throw new Error(`Dispatch requires a ${assignmentKind === "read" ? "read" : "write"} lease`);
    if (matching.state !== "ready" || matching.task_revision !== grant.task_revision || matching.candidate !== grant.candidate)
      throw new Error("Workspace candidate/revision is not ready");
    const prep = JSON.parse(String(matching.preparation)) as PreparationRecord;
    for (const receipt of prep.leases) {
      if (receipt.room !== fence.room || receipt.coordinatorGeneration !== fence.generation ||
          receipt.worker.writer !== prep.request.worker.writer || receipt.worker.terminal !== grant.terminal ||
          receipt.worker.incarnation !== grant.incarnation || receipt.worker.runEvidence !== grant.run_evidence ||
          this.current(receipt).state !== "held") throw new Error("Workspace resource binding is not current");
    }
    const current = prep.request.repositories.map(repo => inspectRepository({ ...repo, create: false }, prep.request.kind === "code"));
    if (pinRepositories(current) !== matching.candidate || JSON.stringify(instructionPins(prep.request.instructions)) !== JSON.stringify(prep.instructions))
      throw new Error("Workspace candidate or instructions changed after preparation");
  }
}
