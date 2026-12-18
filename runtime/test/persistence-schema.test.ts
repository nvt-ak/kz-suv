import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
it("enforces instance-scoped terminal identity and foreign keys without conflating machines", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-schema-"));
  directories.push(dir);
  const file = path.join(dir, "test.db");
  new Journal({ file, busyTimeoutMs: 100 }).close();
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA foreign_keys=ON");
    db.exec(`INSERT INTO machines(id,name) VALUES('m1','one'),('m2','two');
      INSERT INTO core_instances(id,machine_id,external_id) VALUES('c1','m1','core'),('c2','m2','core');
      INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES('t1','c1','term','boot1'),('t2','c2','term','boot1')`);
    expect(() =>
      db.exec(
        "INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES('duplicate','c1','term','boot1')",
      ),
    ).toThrow();
    expect(() =>
      db.exec(
        "INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES('orphan','missing','term','boot1')",
      ),
    ).toThrow();
    expect(
      db
        .prepare("SELECT id FROM terminal_sessions ORDER BY id")
        .all()
        .map((r) => r.id),
    ).toEqual(["t1", "t2"]);
  } finally {
    db.close();
  }
});
