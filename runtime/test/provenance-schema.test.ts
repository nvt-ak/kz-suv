import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

it("preserves usage evidence identity and forbids provenance attempts without their call", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-provenance-"));
  const file = path.join(dir, "db");
  new Journal({ file, busyTimeoutMs: 100 }).close();
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA foreign_keys=ON;
      INSERT INTO usage_observations(id,provider,source_identity,observed_at,semantics,input_tokens,output_tokens)
      VALUES('u','omp','request1','2026-12-18','delta',20,10)`);
    expect(() =>
      db.exec(`INSERT INTO usage_observations(id,provider,source_identity,observed_at,semantics,input_tokens,output_tokens)
      VALUES('duplicate','omp','request1','2026-12-18','delta',20,10)`),
    ).toThrow();
    expect(() =>
      db.exec(`INSERT INTO tool_attempts(id,tool_call_id,attempt_number,state)
      VALUES('a','missing',1,'started')`),
    ).toThrow();
    db.exec(`INSERT INTO tool_calls(id,tool_name,source_identity) VALUES('call','read','trace1');
      INSERT INTO tool_attempts(id,tool_call_id,attempt_number,state) VALUES('a','call',1,'started')`);
    expect(
      db.prepare("SELECT state FROM tool_attempts WHERE id=?").get("a")?.state,
    ).toBe("started");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
