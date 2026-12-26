import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { backupDatabase } from "./backup.js";
import { TOPOLOGY_SCHEMA } from "./topology-schema.js";
import { WORKFLOW_SCHEMA } from "./workflow-schema.js";
import { PROVENANCE_SCHEMA } from "./provenance-schema.js";
import { DURABILITY_SCHEMA } from "./durability-schema.js";
import { OWNERSHIP_SCHEMA } from "./ownership.js";
import { COMMAND_SCHEMA } from "./command-schema.js";
import { POLICY_SCHEMA } from "./policy-schema.js";
import { RESOURCE_SCHEMA } from "./resource-schema.js";
import { RECOVERY_SCHEMA } from "./recovery.js";
import { ROOM_COORDINATION_SCHEMA } from "./rooms.js";
import { WORKFLOW_ENGINE_SCHEMA } from "./workflow.js";
import { USAGE_SCHEMA } from "./usage.js";
import { TIME_HEALTH_SCHEMA } from "./time-health.js";
import { QUALITY_SCHEMA } from "./quality.js";
import { EXECUTION_PROVENANCE_SCHEMA } from "./execution-provenance.js";
import { AUDIT_SCHEMA } from "./audit.js";
import { OMP_CONTINUATION_SCHEMA } from "./omp-continuation.js";

const INITIAL_SCHEMA = `
CREATE TABLE events (
  journal_sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  aggregate_id TEXT NOT NULL,
  aggregate_sequence INTEGER NOT NULL CHECK(aggregate_sequence > 0),
  source_id TEXT NOT NULL,
  source_sequence INTEGER,
  connection_epoch TEXT NOT NULL,
  lifetime TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  occurred_at TEXT,
  correlation_id TEXT,
  payload_version INTEGER NOT NULL CHECK(payload_version > 0),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  UNIQUE(aggregate_id,aggregate_sequence)
) STRICT;
CREATE TABLE state_snapshots (
  aggregate_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL CHECK(version > 0),
  state TEXT NOT NULL CHECK(json_valid(state)),
  event_id TEXT NOT NULL REFERENCES events(event_id)
) STRICT;
CREATE TABLE ingestion_cursors (
  source_id TEXT NOT NULL,
  lifetime TEXT NOT NULL,
  connection_epoch TEXT NOT NULL,
  source_sequence INTEGER NOT NULL,
  PRIMARY KEY(source_id,lifetime,connection_epoch)
) STRICT;
`;

const MIGRATIONS = [
  INITIAL_SCHEMA,
  TOPOLOGY_SCHEMA,
  WORKFLOW_SCHEMA,
  PROVENANCE_SCHEMA,
  DURABILITY_SCHEMA,
  OWNERSHIP_SCHEMA,
  `CREATE TABLE ipc_receipts (
    client_id TEXT NOT NULL, dedup_key TEXT NOT NULL, request TEXT NOT NULL,
    receipt_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
    PRIMARY KEY(client_id,dedup_key)
  ) STRICT;`,
  COMMAND_SCHEMA,
  POLICY_SCHEMA,
  RESOURCE_SCHEMA,
  RECOVERY_SCHEMA,
  ROOM_COORDINATION_SCHEMA,
  WORKFLOW_ENGINE_SCHEMA,
  `CREATE TABLE IF NOT EXISTS restore_barrier (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), snapshot_position INTEGER NOT NULL,
    disposition TEXT NOT NULL, reconciled_at TEXT
  ) STRICT;`,
  USAGE_SCHEMA,
  TIME_HEALTH_SCHEMA,
  QUALITY_SCHEMA,
  EXECUTION_PROVENANCE_SCHEMA,
  AUDIT_SCHEMA,
  OMP_CONTINUATION_SCHEMA,
];

/** Preserve existing journals before upgrading; never overwrite an older recovery copy. */
export function migrate(db: DatabaseSync, file: string): void {
  const exists = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'",
    )
    .get();
  const latest = exists
    ? Number(
        db
          .prepare(
            "SELECT coalesce(max(version),0) AS version FROM schema_migrations",
          )
          .get()!.version,
      )
    : 0;
  if (latest > MIGRATIONS.length)
    throw new Error("Database schema is newer than this runtime");
  if (exists) {
    const versions = db
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all();
    if (versions.some((row, index) => row.version !== index + 1)) {
      throw new Error("Database migration history is not contiguous");
    }
  }
  if (latest > 0 && latest < MIGRATIONS.length) {
    const baseline = `${file}.before-v${latest + 1}.db`;
    const backup = existsSync(baseline)
      ? `${baseline}.${randomUUID()}`
      : baseline;
    backupDatabase(db, backup);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
    ) STRICT`);
    for (let index = latest; index < MIGRATIONS.length; index++) {
      db.exec(MIGRATIONS[index]!);
      db.prepare(
        "INSERT INTO schema_migrations(version,applied_at) VALUES(?,?)",
      ).run(index + 1, new Date().toISOString());
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
