import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

it("rejects overlapping active writers and duplicate local command submission keys", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-workflow-"));
  const file = path.join(dir, "db");
  new Journal({ file, busyTimeoutMs: 100 }).close();
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA foreign_keys=ON;
      INSERT INTO workflows(id,state) VALUES('w','active');
      INSERT INTO tasks(id,workflow_id,state) VALUES('t','w','active');
      INSERT INTO rooms(id,task_id,lifecycle) VALUES('r','t','active');
      INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token)
        VALUES('o','repo/worktree','r','write','held',1);
      INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision)
        VALUES('c','r','submission','queued','brief1')`);
    expect(() =>
      db.exec(`INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token)
      VALUES('other','repo/worktree','r','write','held',2)`),
    ).toThrow();
    expect(() =>
      db.exec(`INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision)
      VALUES('other','r','submission','queued','brief1')`),
    ).toThrow();
    expect(
      db.prepare("SELECT state FROM commands WHERE id=?").get("c")?.state,
    ).toBe("queued");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
