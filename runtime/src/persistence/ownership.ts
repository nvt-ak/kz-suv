import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { GrantScope, Policy } from "./policy.js";

export interface DaemonFence {
  readonly owner: string;
  readonly generation: number;
  readonly token: string;
}
export interface DispatchFence {
  readonly daemon: DaemonFence;
  readonly room: string;
  readonly coordinator: string;
  readonly generation: number;
}
export interface PriorDisposition {
  readonly generation: number;
  /** Verified stopped/released/quarantined disposition, never a lease timeout. */
  readonly evidence: string;
}

/** Same-user internal fence only. Does not fence external agents or revoke OS access. */
export class Ownership {
  constructor(
    private readonly db: DatabaseSync,
    private readonly policy: Policy,
  ) {}

  private transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = action();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  acquireDaemon(owner: string, prior?: PriorDisposition, identity?: { pid: number; startedAt: string }): DaemonFence {
    if (!owner.trim()) throw new Error("Owner identity required");
    return this.transaction(() => {
      const row = this.db
        .prepare("SELECT * FROM daemon_ownership WHERE singleton=1")
        .get();
      if (
        row &&
        row.owner_identity !== "" &&
        (!prior?.evidence.trim() || prior.generation !== row.generation)
      ) {
        throw new Error(
          "Prior daemon disposition required; lease expiry is not disposition",
        );
      }
      const generation = row ? Number(row.generation) + 1 : 1;
      const token = randomUUID();
      this.db
        .prepare(
          `INSERT INTO daemon_ownership(singleton,owner_identity,generation,fence_token,dispatch_enabled)
        VALUES(1,?,?,?,0) ON CONFLICT(singleton) DO UPDATE SET
        owner_identity=excluded.owner_identity,generation=excluded.generation,
        fence_token=excluded.fence_token,dispatch_enabled=0,lease_until=NULL`,
        )
        .run(owner, generation, token);
      this.db
        .prepare(
          `INSERT INTO ownership_history(kind,scope,generation,owner_identity,evidence)
        VALUES('daemon','singleton',?,?,?)`,
        )
        .run(
          generation,
          owner,
          prior?.evidence ?? (identity ? JSON.stringify({ kind: "daemon-process", owner, pid: identity.pid, startedAt: identity.startedAt }) : "initial or released ownership"),
        );
      return { owner, generation, token };
    });
  }

  assertDaemon(fence: DaemonFence, dispatch = false): void {
    const row = this.db
      .prepare(
        `SELECT dispatch_enabled FROM daemon_ownership
      WHERE singleton=1 AND owner_identity=? AND generation=? AND fence_token=?`,
      )
      .get(fence.owner, fence.generation, fence.token);
    if (!row || (dispatch && row.dispatch_enabled !== 1))
      throw new Error("Stale or disabled daemon fence");
  }

  /** Caller supplies reconciliation evidence; acquiring ownership never enables dispatch. */
  enableDispatch(fence: DaemonFence, reconciliation: string): void {
    if (!reconciliation.trim())
      throw new Error("Reconciliation evidence required");
    this.transaction(() => {
      this.assertDaemon(fence);
      const barrier = this.db
        .prepare("SELECT reconciled_at FROM restore_barrier WHERE singleton=1")
        .get();
      if (barrier && barrier.reconciled_at === null)
        throw new Error(
          "Restore history and authority reconciliation required",
        );
      this.db
        .prepare(
          "UPDATE daemon_ownership SET dispatch_enabled=1 WHERE singleton=1",
        )
        .run();
      this.db
        .prepare(
          `INSERT INTO ownership_history(kind,scope,generation,owner_identity,evidence)
        VALUES('reconciled','singleton',?,?,?)`,
        )
        .run(fence.generation, fence.owner, reconciliation);
    });
  }

  /** Attestation must cover the post-snapshot gap: commands, live executions,
   * grants/revocations, resources and ownership from an authoritative source. */
  reconcileRestore(fence: DaemonFence, evidence: string): void {
    if (!evidence.trim())
      throw new Error("Restore reconciliation evidence required");
    this.transaction(() => {
      this.assertDaemon(fence);
      const barrier = this.db
        .prepare("SELECT reconciled_at FROM restore_barrier WHERE singleton=1")
        .get();
      if (!barrier || barrier.reconciled_at !== null)
        throw new Error("No pending restore barrier");
      this.db
        .prepare("UPDATE restore_barrier SET reconciled_at=? WHERE singleton=1")
        .run(new Date().toISOString());
      this.db
        .prepare(
          `INSERT INTO ownership_history(kind,scope,generation,owner_identity,evidence)
        VALUES('restore-reconciled','singleton',?,?,?)`,
        )
        .run(fence.generation, fence.owner, evidence);
    });
  }

  releaseDaemon(fence: DaemonFence): void {
    this.transaction(() => {
      this.assertDaemon(fence);
      this.policy.assertSafeOwnerRelease();
      this.db
        .prepare(
          "UPDATE daemon_ownership SET owner_identity='',dispatch_enabled=0 WHERE singleton=1",
        )
        .run();
    });
  }

  acquireCoordinator(
    daemon: DaemonFence,
    room: string,
    coordinator: string,
    prior?: PriorDisposition,
  ): DispatchFence {
    if (!coordinator.trim()) throw new Error("Coordinator identity required");
    return this.transaction(() => {
      this.assertDaemon(daemon);
      const member = this.db
        .prepare(
          `SELECT 1 FROM room_members m JOIN rooms r ON r.id=m.room_id
        WHERE m.id=? AND m.room_id=? AND m.role='coordinator' AND m.detached_at IS NULL AND r.lifecycle='active'`,
        )
        .get(coordinator, room);
      if (!member) throw new Error("Active coordinator member required");
      const row = this.db
        .prepare(
          "SELECT coordinator_id,coordinator_generation FROM rooms WHERE id=?",
        )
        .get(room);
      if (!row) throw new Error("Unknown room");
      if (
        row.coordinator_id !== null &&
        (!prior?.evidence.trim() ||
          prior.generation !== row.coordinator_generation)
      ) {
        throw new Error("Prior coordinator disposition required");
      }
      if (
        row.coordinator_id !== null &&
        this.db
          .prepare(
            `SELECT 1 FROM commands c LEFT JOIN command_records cr ON cr.command_id=c.id
        WHERE c.room_id=? AND (c.state NOT IN ('completed','failed') OR
        (cr.command_id IS NOT NULL AND (cr.delivery='uncertain' OR cr.execution NOT IN ('completed','failed')))) LIMIT 1`,
          )
          .get(room)
      )
        throw new Error(
          "Unresolved command attempts require reconciliation before handover",
        );
      const generation = Number(row.coordinator_generation) + 1;
      this.db
        .prepare(
          "UPDATE rooms SET coordinator_id=?,coordinator_generation=?,coordinator_daemon_generation=? WHERE id=?",
        )
        .run(coordinator, generation, daemon.generation, room);
      this.db
        .prepare(
          `INSERT INTO ownership_history(kind,scope,generation,owner_identity,evidence)
        VALUES('coordinator',?,?,?,?)`,
        )
        .run(
          room,
          generation,
          coordinator,
          prior?.evidence ?? "initial ownership",
        );
      return { daemon, room, coordinator, generation };
    });
  }

  assertDispatch(fence: DispatchFence, commandId?: string): void {
    this.assertDaemon(fence.daemon, true);
    const row = this.db
      .prepare(
        `SELECT lifecycle FROM rooms
      WHERE id=? AND coordinator_id=? AND coordinator_generation=? AND coordinator_daemon_generation=?`,
      )
      .get(
        fence.room,
        fence.coordinator,
        fence.generation,
        fence.daemon.generation,
      );
    if (
      !row ||
      row.lifecycle !== "active" ||
      !this.db
        .prepare(
          `SELECT 1 FROM room_members
      WHERE id=? AND room_id=? AND role='coordinator' AND detached_at IS NULL`,
        )
        .get(fence.coordinator, fence.room)
    )
      throw new Error("Stale or inactive coordinator fence");
    if (
      commandId &&
      !this.db
        .prepare("SELECT id FROM commands WHERE id=? AND room_id=?")
        .get(commandId, fence.room)
    ) {
      throw new Error("Command room does not match coordinator");
    }
  }

  reconcileResume(
    scope: GrantScope,
    fence: DispatchFence,
    reconciliation: string,
    acknowledgment: string,
  ): void {
    this.transaction(() => {
      this.assertDispatch(fence);
      this.policy.reconcileResume(scope, fence, reconciliation, acknowledgment);
    });
  }

  reassignResource(
    fence: DispatchFence,
    resource: string,
    ownershipId: string,
    prior: PriorDisposition,
  ): number {
    if (!prior.evidence.trim())
      throw new Error("Prior writer disposition required");
    return this.transaction(() => {
      this.assertDispatch(fence);
      if (
        this.db
          .prepare("SELECT 1 FROM resource_definitions WHERE resource_key=?")
          .get(resource)
      )
        throw new Error(
          "Registered resources require verified ResourceRegistry handover",
        );
      const current = this.db
        .prepare(
          `SELECT * FROM resource_ownership WHERE resource_key=?
        ORDER BY fence_token DESC LIMIT 1`,
        )
        .get(resource);
      if (
        !current ||
        current.mode !== "write" ||
        current.fence_token !== prior.generation
      )
        throw new Error("Stale resource fence");
      this.policy.assertResourceReassignable(resource, String(current.room_id));
      const generation = Number(current.fence_token) + 1;
      this.db
        .prepare(
          `UPDATE resource_ownership SET state='released',disposition_evidence=?
        WHERE resource_key=? AND mode='write' AND state IN('held','unknown_writer','quarantined')`,
        )
        .run(prior.evidence, resource);
      this.db
        .prepare(
          `INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token,owner_identity,disposition_evidence)
        VALUES(?,?,?,'write','held',?,?,?)`,
        )
        .run(
          ownershipId,
          resource,
          fence.room,
          generation,
          fence.coordinator,
          prior.evidence,
        );
      this.db
        .prepare(
          `INSERT INTO ownership_history(kind,scope,generation,owner_identity,evidence)
        VALUES('resource',?,?,?,?)`,
        )
        .run(resource, generation, fence.coordinator, prior.evidence);
      return generation;
    });
  }
}

export const OWNERSHIP_SCHEMA = `
CREATE TABLE ownership_history (
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL, scope TEXT NOT NULL,
 generation INTEGER NOT NULL, owner_identity TEXT NOT NULL, evidence TEXT NOT NULL,
 recorded_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
`;
