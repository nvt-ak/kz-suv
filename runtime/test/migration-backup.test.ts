import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

it("keeps a readable pre-migration backup when upgrading an existing journal", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-migrate-"));
  const file = path.join(dir, "db");
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    INSERT INTO schema_migrations VALUES(1,'historical');
    CREATE TABLE preserved(value TEXT); INSERT INTO preserved VALUES('original');`);
  old.close();
  try {
    new Journal({ file, busyTimeoutMs: 100 }).close();
    const backup = new DatabaseSync(`${file}.before-v2.db`, { readOnly: true });
    try {
      expect(backup.prepare("SELECT value FROM preserved").get()?.value).toBe(
        "original",
      );
      expect(
        backup
          .prepare("SELECT max(version) AS version FROM schema_migrations")
          .get()?.version,
      ).toBe(1);
    } finally {
      backup.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
