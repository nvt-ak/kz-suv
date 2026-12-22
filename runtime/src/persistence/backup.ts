import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface BackupManifest {
  readonly format: 1;
  readonly schemaVersion: number;
  readonly journalPosition: number;
  readonly createdAt: string;
  readonly databaseSha256: string;
  readonly artifactsCoverage: {
    readonly included: false;
    readonly reason: string;
  };
  readonly restoreRequiresRecovery: true;
}

/** Snapshot SQLite (including committed WAL transactions) into a standalone file. */
export function backupDatabase(
  db: DatabaseSync,
  destination: string,
): BackupManifest {
  if (existsSync(destination) || existsSync(`${destination}.manifest.json`))
    throw new Error("Backup destination already exists");
  const staging = `${destination}.${randomUUID()}.partial`;
  try {
    db.prepare("VACUUM INTO ?").run(staging);
    chmodSync(staging, 0o600);
    const reader = new DatabaseSync(staging, { readOnly: true });
    let schemaVersion: number;
    let journalPosition: number;
    try {
      schemaVersion = Number(
        reader
          .prepare(
            "SELECT coalesce(max(version),0) AS n FROM schema_migrations",
          )
          .get()!.n,
      );
      journalPosition = Number(
        reader
          .prepare("SELECT coalesce(max(journal_sequence),0) AS n FROM events")
          .get()!.n,
      );
    } finally {
      reader.close();
    }
    const manifest: BackupManifest = {
      format: 1,
      schemaVersion,
      journalPosition,
      createdAt: new Date().toISOString(),
      databaseSha256: createHash("sha256")
        .update(readFileSync(staging))
        .digest("hex"),
      artifactsCoverage: {
        included: false,
        reason: "External artifacts are not included in the database snapshot",
      },
      restoreRequiresRecovery: true,
    };
    renameSync(staging, destination);
    writeFileSync(
      `${destination}.manifest.json`,
      `${JSON.stringify(manifest)}\n`,
      { mode: 0o600, flag: "wx" },
    );
    return manifest;
  } finally {
    rmSync(staging, { force: true });
  }
}

/** Offline-only restore into a NEW database path; caller must fence all old dispatchers first. */
export function restoreDatabase(
  backup: string,
  destination: string,
  disposition: string,
): void {
  if (!disposition.trim())
    throw new Error("Verified prior dispatcher disposition required");
  if (
    existsSync(destination) ||
    existsSync(`${destination}-wal`) ||
    existsSync(`${destination}-shm`)
  )
    throw new Error("Restore destination must be unused and offline");
  const manifest = JSON.parse(
    readFileSync(`${backup}.manifest.json`, "utf8"),
  ) as BackupManifest;
  if (
    manifest.format !== 1 ||
    manifest.restoreRequiresRecovery !== true ||
    manifest.artifactsCoverage?.included !== false ||
    !Number.isSafeInteger(manifest.schemaVersion) ||
    !Number.isSafeInteger(manifest.journalPosition) ||
    !/^[a-f0-9]{64}$/.test(manifest.databaseSha256)
  )
    throw new Error("Invalid backup manifest");
  const staging = path.join(
    path.dirname(destination),
    `.${path.basename(destination)}.${randomUUID()}.partial`,
  );
  try {
    copyFileSync(backup, staging);
    chmodSync(staging, 0o600);
    if (
      createHash("sha256").update(readFileSync(staging)).digest("hex") !==
      manifest.databaseSha256
    )
      throw new Error("Backup checksum mismatch");
    const db = new DatabaseSync(staging);
    try {
      if (db.prepare("PRAGMA integrity_check").get()!.integrity_check !== "ok")
        throw new Error("Backup integrity check failed");
      if (
        Number(
          db
            .prepare(
              "SELECT coalesce(max(version),0) AS n FROM schema_migrations",
            )
            .get()!.n,
        ) !== manifest.schemaVersion ||
        Number(
          db
            .prepare(
              "SELECT coalesce(max(journal_sequence),0) AS n FROM events",
            )
            .get()!.n,
        ) !== manifest.journalPosition
      )
        throw new Error("Backup manifest does not match database");
      // Never inherit any snapshot's owner, dispatch authorization or coordinator bindings.
      db.exec("BEGIN IMMEDIATE");
      try {
        db.exec(`CREATE TABLE IF NOT EXISTS restore_barrier (
          singleton INTEGER PRIMARY KEY CHECK(singleton=1), snapshot_position INTEGER NOT NULL,
          disposition TEXT NOT NULL, reconciled_at TEXT
        ) STRICT`);
        db.prepare(
          "INSERT OR REPLACE INTO restore_barrier(singleton,snapshot_position,disposition,reconciled_at) VALUES(1,?,?,NULL)",
        ).run(manifest.journalPosition, disposition);
        db.exec(
          "UPDATE daemon_ownership SET owner_identity='', generation=generation+1, fence_token='', dispatch_enabled=0, lease_until=NULL WHERE singleton=1",
        );
        db.exec("UPDATE rooms SET coordinator_daemon_generation=NULL");
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.close();
    }
    // A restored image is not published until the transaction and close complete.
    if (existsSync(destination))
      throw new Error("Restore destination was occupied during restore");
    renameSync(staging, destination);
  } finally {
    rmSync(staging, { force: true });
  }
}
