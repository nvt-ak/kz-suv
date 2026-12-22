import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";

it.each([
  ["future", "INSERT INTO schema_migrations VALUES(99,'future')", /newer/],
  ["gap", "DELETE FROM schema_migrations WHERE version=2", /contiguous/],
] as const)(
  "refuses %s migration history without rewriting journal data",
  (_name, mutation, message) => {
    const dir = mkdtempSync(path.join(tmpdir(), "kz-migrate-reject-"));
    const file = path.join(dir, "db");
    try {
      const journal = new Journal({ file, busyTimeoutMs: 100 });
      journal.ingest(
        {
          id: "retained",
          aggregateId: "a",
          aggregateSequence: 1,
          sourceId: "s",
          lifetime: "l",
          connectionEpoch: "e",
          observedAt: "2026-12-19",
          payloadVersion: 1,
          payload: {},
        },
        { version: 1, state: {} },
      );
      journal.close();
      const db = new DatabaseSync(file);
      try {
        db.exec(
          "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;",
        );
        db.exec(mutation);
      } finally {
        db.close();
      }
      expect(() => new Journal({ file, busyTimeoutMs: 100 })).toThrow(message);
      const reader = new DatabaseSync(file, { readOnly: true });
      try {
        expect(
          reader.prepare("SELECT event_id FROM events").get()?.event_id,
        ).toBe("retained");
      } finally {
        reader.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

it("keeps a readable pre-migration backup when upgrading an existing journal", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-migrate-"));
  const file = path.join(dir, "db");
  new Journal({ file, busyTimeoutMs: 100 }).close();
  const old = new DatabaseSync(file);
  old.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    DROP INDEX audit_records_case;
    DROP INDEX audit_records_task;
    DROP TABLE audit_records;
    DROP INDEX execution_provenance_task;
    DROP INDEX execution_provenance_source;
    DROP INDEX execution_provenance_attempt;
    DROP TABLE execution_provenance;
    DROP INDEX quality_findings_task;
    DROP TABLE quality_assessments;
    DROP TABLE quality_cases;
    DROP TABLE quality_observations;
    DROP INDEX task_health_facts_task;
    DROP TABLE task_health_facts;
    DROP INDEX task_time_facts_task;
    DROP TABLE task_time_facts;
    DROP INDEX usage_samples_session;
    DROP TABLE usage_samples;
    DROP TABLE workflow_retries;
    DROP TABLE task_acceptance;
    DROP TABLE task_acknowledgments;
    DROP TABLE task_progress;
    DROP TABLE task_edges;
    DROP TABLE task_contracts;
    DROP TABLE room_communications;
    DROP INDEX one_attached_provider_per_room;
    DROP TABLE recovery_checkpoints;
    ALTER TABLE rooms DROP COLUMN coordinator_daemon_generation;
    DROP TABLE resource_handovers;
    DROP TABLE execution_workspace_resources;
    DROP TABLE execution_workspaces;
    DROP TABLE resource_bindings;
    DROP TABLE resource_definitions;
    DROP TABLE policy_unsent;
    DROP TABLE policy_resumptions;
    DROP TABLE policy_stop_workers;
    DROP TABLE policy_stops;
    DROP TABLE policy_decisions;
    DROP TABLE policy_commands;
    DROP TABLE policy_approvals;
    DROP TABLE policy_grants;
    DROP TABLE policy_reviews;
    DROP TABLE policy_plans;
    DROP TABLE trigger_records;
    DROP TABLE command_outcomes;
    DROP TABLE command_records;
    DROP TABLE ipc_receipts;
    DROP TABLE command_attempts;
    DROP INDEX terminal_incarnation_identity;
    ALTER TABLE events DROP COLUMN lifetime_evidence;
    DROP TABLE ownership_history;
    DELETE FROM schema_migrations WHERE version>=5;
    CREATE TABLE preserved(value TEXT); INSERT INTO preserved VALUES('original');`);
  old.close();
  try {
    new Journal({ file, busyTimeoutMs: 100 }).close();
    expect(
      JSON.parse(readFileSync(`${file}.before-v5.db.manifest.json`, "utf8")),
    ).toMatchObject({
      schemaVersion: 4,
      journalPosition: 0,
      artifactsCoverage: { included: false },
      format: 1,
      databaseSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      restoreRequiresRecovery: true,
    });
    const backup = new DatabaseSync(`${file}.before-v5.db`, { readOnly: true });
    try {
      expect(backup.prepare("SELECT value FROM preserved").get()?.value).toBe(
        "original",
      );
      expect(
        backup
          .prepare("SELECT max(version) AS version FROM schema_migrations")
          .get()?.version,
      ).toBe(4);
    } finally {
      backup.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
