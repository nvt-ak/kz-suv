import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { DaemonFence, DispatchFence, Ownership } from "./ownership.js";

type Lifecycle =
  | "created"
  | "active"
  | "suspended"
  | "blocked"
  | "completed"
  | "archived";
type Role = "observer" | "coordinator" | "worker";
const transitions: Record<Lifecycle, readonly Lifecycle[]> = {
  created: ["active"],
  active: ["suspended", "blocked", "completed"],
  suspended: ["active", "blocked"],
  blocked: ["active", "suspended"],
  completed: ["archived"],
  archived: [],
};
function identity(value: string): string {
  if (!value.trim()) throw new Error("Identity required");
  return value;
}

/** Trusted local registry. Rooms group durable records, never OS permissions or UI layout. */
export class RoomRegistry {
  constructor(
    private readonly db: DatabaseSync,
    private readonly ownership: Ownership,
  ) {}

  private transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  register(input: {
    task: string;
    workflow: string;
    room: string;
    briefRevision: string;
  }): void {
    Object.values(input).forEach(identity);
    this.transaction(() => {
      this.db
        .prepare("INSERT OR IGNORE INTO workflows(id,state) VALUES(?,'active')")
        .run(input.workflow);
      this.db
        .prepare(
          "INSERT INTO tasks(id,workflow_id,state,brief_revision) VALUES(?,?,'created',?)",
        )
        .run(input.task, input.workflow, input.briefRevision);
      this.db
        .prepare(
          "INSERT INTO rooms(id,task_id,lifecycle) VALUES(?,?,'created')",
        )
        .run(input.room, input.task);
    });
  }

  lifecycle(room: string, next: Lifecycle): void {
    this.transaction(() => {
      const row = this.db
        .prepare("SELECT lifecycle FROM rooms WHERE id=?")
        .get(room);
      if (!row || !transitions[row.lifecycle as Lifecycle]?.includes(next))
        throw new Error("Invalid room lifecycle transition");
      if (next === "completed") {
        if (
          this.db
            .prepare(
              `SELECT 1 FROM task_contracts c JOIN rooms r ON r.task_id=c.task_id
          JOIN tasks t ON t.id=c.task_id AND t.brief_revision=c.revision WHERE r.id=? AND NOT EXISTS
          (SELECT 1 FROM task_acceptance a JOIN policy_plans p ON p.sequence=a.plan_sequence
           WHERE a.task_id=t.id AND a.revision=t.brief_revision AND a.stage='technical_accepted'
             AND a.invalidated=0 AND p.sequence=(SELECT max(sequence) FROM policy_plans WHERE task_id=t.id)
             AND NOT EXISTS (SELECT 1 FROM policy_reviews r JOIN json_each(p.required_reviews) o
               ON r.obligation=json_extract(o.value,'$.id') WHERE r.plan_sequence=p.sequence AND r.verdict='fail'
               AND r.sequence=(SELECT max(sequence) FROM policy_reviews WHERE plan_sequence=p.sequence AND obligation=r.obligation)))`,
            )
            .get(room)
        )
          throw new Error(
            "Workflow acceptance required before room completion",
          );
        if (
          this.db
            .prepare(
              `SELECT 1 FROM commands c LEFT JOIN command_records cr ON cr.command_id=c.id
          WHERE c.room_id=? AND (c.state NOT IN ('completed','failed') OR
          (cr.command_id IS NOT NULL AND (cr.delivery='uncertain' OR cr.execution NOT IN ('completed','failed')))) LIMIT 1`,
            )
            .get(room)
        )
          throw new Error("Unresolved room commands prevent completion");
        if (
          this.db
            .prepare(
              `SELECT 1 FROM room_dependencies d JOIN rooms prerequisite ON prerequisite.id=d.depends_on_room_id
          WHERE d.room_id=? AND prerequisite.lifecycle NOT IN ('completed','archived') LIMIT 1`,
            )
            .get(room)
        )
          throw new Error("Unresolved room dependencies prevent completion");
      }
      this.db
        .prepare("UPDATE rooms SET lifecycle=? WHERE id=?")
        .run(next, room);
      this.db
        .prepare(
          "UPDATE tasks SET state=? WHERE id=(SELECT task_id FROM rooms WHERE id=?)",
        )
        .run(next, room);
    });
  }

  attach(input: {
    room: string;
    member: string;
    session: string;
    actualIdentity: string;
    role: Role;
  }): void {
    Object.values(input).forEach(identity);
    if (!["observer", "coordinator", "worker"].includes(input.role))
      throw new Error("Invalid member role");
    this.transaction(() => {
      const session = this.db
        .prepare("SELECT identity_evidence FROM provider_sessions WHERE id=?")
        .get(input.session);
      if (!session || !String(session.identity_evidence).trim())
        throw new Error("Verified provider session required");
      const room = this.db
        .prepare("SELECT lifecycle FROM rooms WHERE id=?")
        .get(input.room);
      if (!room || room.lifecycle === "archived")
        throw new Error("Room unavailable");
      if (
        this.db
          .prepare(
            "SELECT 1 FROM room_members WHERE room_id=? AND provider_session_id=? AND detached_at IS NULL",
          )
          .get(input.room, input.session)
      )
        throw new Error("Session already attached");
      this.db
        .prepare(
          `INSERT INTO room_members(id,room_id,provider_session_id,actual_identity,role,attached_at)
        VALUES(?,?,?,?,?,?)`,
        )
        .run(
          input.member,
          input.room,
          input.session,
          input.actualIdentity,
          input.role,
          new Date().toISOString(),
        );
    });
  }

  detach(member: string): void {
    this.transaction(() => {
      const row = this.db
        .prepare("SELECT detached_at FROM room_members WHERE id=?")
        .get(member);
      if (!row || row.detached_at !== null)
        throw new Error("Member not attached");
      this.db
        .prepare("UPDATE room_members SET detached_at=? WHERE id=?")
        .run(new Date().toISOString(), member);
      // Detaching does not revoke a coordinator, grant, resource or approval.
    });
  }

  /** Explicit transfer: no lease timeout, disconnect or attach is a takeover. */
  handover(
    daemon: DaemonFence,
    room: string,
    member: string,
    prior?: { generation: number; evidence: string },
  ): DispatchFence {
    return this.ownership.acquireCoordinator(daemon, room, member, prior);
  }

  dependency(
    room: string,
    dependsOn: string,
    kind: "integration" | "review" | "handoff",
  ): void {
    if (
      room === dependsOn ||
      !["integration", "review", "handoff"].includes(kind)
    )
      throw new Error("Invalid dependency");
    this.transaction(() => {
      // All dependency kinds constrain ordering; reject cycles across kinds.
      const cycle = this.db
        .prepare(
          `WITH RECURSIVE reach(id) AS (
        SELECT depends_on_room_id FROM room_dependencies WHERE room_id=?
        UNION SELECT d.depends_on_room_id FROM room_dependencies d JOIN reach ON d.room_id=reach.id
      ) SELECT 1 FROM reach WHERE id=?`,
        )
        .get(dependsOn, room);
      if (cycle) throw new Error("Cyclic room dependency");
      this.db
        .prepare(
          "INSERT INTO room_dependencies(id,room_id,depends_on_room_id,kind) VALUES(?,?,?,?)",
        )
        .run(randomUUID(), room, dependsOn, kind);
    });
  }

  communicate(input: {
    from: string;
    to: string;
    sender: string;
    message: string;
  }): string {
    Object.values(input).forEach(identity);
    if (input.from === input.to)
      throw new Error("Cross-room communication requires distinct rooms");
    const id = randomUUID();
    this.transaction(() => {
      if (
        !this.db
          .prepare(
            "SELECT 1 FROM room_members WHERE id=? AND room_id=? AND detached_at IS NULL",
          )
          .get(input.sender, input.from)
      )
        throw new Error("Attached sender required");
      this.db
        .prepare(
          `INSERT INTO room_communications(id,from_room_id,to_room_id,sender_member_id,message,created_at)
        VALUES(?,?,?,?,?,?)`,
        )
        .run(
          id,
          input.from,
          input.to,
          input.sender,
          input.message,
          new Date().toISOString(),
        );
    });
    return id;
  }

  continuation(room: string) {
    const current = this.db
      .prepare(
        `SELECT r.*,t.brief_revision,t.workflow_id FROM rooms r
      JOIN tasks t ON t.id=r.task_id WHERE r.id=?`,
      )
      .get(room);
    if (!current) throw new Error("Unknown room");
    const task = String(current.task_id);
    return {
      room: current,
      members: this.db
        .prepare(
          "SELECT * FROM room_members WHERE room_id=? ORDER BY attached_at,id",
        )
        .all(room),
      resources: this.db
        .prepare("SELECT * FROM resource_ownership WHERE room_id=? ORDER BY id")
        .all(room),
      dependencies: this.db
        .prepare("SELECT * FROM room_dependencies WHERE room_id=? ORDER BY id")
        .all(room),
      approvals: this.db
        .prepare("SELECT * FROM approvals WHERE task_id=? ORDER BY id")
        .all(task),
      grants: this.db
        .prepare(
          "SELECT * FROM policy_grants WHERE task_id=? ORDER BY sequence",
        )
        .all(task),
      policyApprovals: this.db
        .prepare(
          `SELECT a.* FROM policy_approvals a JOIN policy_grants g ON g.sequence=a.grant_sequence
        WHERE g.task_id=? ORDER BY a.grant_sequence`,
        )
        .all(task),
      stops: this.db
        .prepare(
          `SELECT s.* FROM policy_stops s JOIN policy_grants g ON g.sequence=s.grant_sequence
        WHERE g.task_id=? ORDER BY s.sequence`,
        )
        .all(task),
      workerStops: this.db
        .prepare(
          `SELECT w.* FROM policy_stop_workers w JOIN policy_grants g ON g.sequence=w.stop_sequence
        WHERE g.task_id=? ORDER BY w.stop_sequence,w.terminal`,
        )
        .all(task),
      resumptions: this.db
        .prepare(
          `SELECT p.* FROM policy_resumptions p JOIN policy_grants g ON g.sequence=p.grant_sequence
        WHERE g.task_id=? ORDER BY p.recorded_at`,
        )
        .all(task),
      checkpoints: this.db
        .prepare(
          "SELECT * FROM workflow_checkpoints WHERE task_id=? ORDER BY created_at,id",
        )
        .all(task),
      commands: this.db
        .prepare(
          `SELECT c.*,cr.delivery,cr.execution FROM commands c
        LEFT JOIN command_records cr ON cr.command_id=c.id WHERE c.room_id=? ORDER BY c.id`,
        )
        .all(room),
      communications: this.db
        .prepare(
          "SELECT * FROM room_communications WHERE from_room_id=? OR to_room_id=? ORDER BY created_at,id",
        )
        .all(room, room),
    };
  }
}

export const ROOM_COORDINATION_SCHEMA = `
CREATE UNIQUE INDEX one_attached_provider_per_room ON room_members(room_id,provider_session_id) WHERE detached_at IS NULL;
CREATE TABLE room_communications (
 id TEXT PRIMARY KEY, from_room_id TEXT NOT NULL REFERENCES rooms(id),
 to_room_id TEXT NOT NULL REFERENCES rooms(id), sender_member_id TEXT NOT NULL REFERENCES room_members(id),
 message TEXT NOT NULL, created_at TEXT NOT NULL, CHECK(from_room_id<>to_room_id)
) STRICT;
`;
