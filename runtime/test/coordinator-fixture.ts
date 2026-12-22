import { DatabaseSync } from "node:sqlite";
import type { Journal } from "../src/persistence/journal.js";
import type {
  DaemonFence,
  PriorDisposition,
} from "../src/persistence/ownership.js";

/** Register verified fixture session before requesting coordinator ownership. */
export function attachCoordinator(
  file: string,
  room: string,
  member: string,
): void {
  const db = new DatabaseSync(file);
  try {
    db.prepare(
      "INSERT OR IGNORE INTO machines(id,name) VALUES('fixture-machine','fixture-machine')",
    ).run();
    db.prepare(
      `INSERT OR IGNORE INTO provider_sessions(id,provider,native_id,machine_id,identity_evidence)
      VALUES(?,'omp',?,'fixture-machine','test verified session')`,
    ).run(`fixture-${member}`, `fixture-${member}`);
    db.prepare(
      `INSERT OR IGNORE INTO room_members(id,room_id,provider_session_id,actual_identity,role,attached_at)
      VALUES(?,?,?,?,'coordinator','now')`,
    ).run(member, room, `fixture-${member}`, member);
  } finally {
    db.close();
  }
}

export function coordinator(
  journal: Journal,
  file: string,
  daemon: DaemonFence,
  room: string,
  member: string,
  prior?: PriorDisposition,
) {
  const db = new DatabaseSync(file);
  try {
    const existing = db.prepare("SELECT 1 FROM rooms WHERE id=?").get(room);
    if (!existing) {
      db.prepare(
        "INSERT INTO tasks(id,workflow_id,state) VALUES(?,(SELECT workflow_id FROM tasks LIMIT 1),'active')",
      ).run(`fixture-${room}`);
      db.prepare(
        "INSERT INTO rooms(id,task_id,lifecycle) VALUES(?,?,'active')",
      ).run(room, `fixture-${room}`);
    }
  } finally {
    db.close();
  }
  attachCoordinator(file, room, member);
  return journal.ownership.acquireCoordinator(daemon, room, member, prior);
}
