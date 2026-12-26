import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const OMP_CONTINUATION_SCHEMA = `
CREATE TABLE omp_continuations (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
 source_session TEXT NOT NULL, source_epoch TEXT NOT NULL,
 target_session TEXT NOT NULL, target_epoch TEXT NOT NULL,
 revision TEXT NOT NULL, principal TEXT NOT NULL, evidence TEXT NOT NULL,
 activated_at TEXT NOT NULL, revoked_at TEXT,
 FOREIGN KEY(task_id,revision) REFERENCES task_contracts(task_id,revision)
) STRICT;
CREATE UNIQUE INDEX omp_one_active_target ON omp_continuations(target_session,target_epoch) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX omp_one_active_task ON omp_continuations(task_id) WHERE revoked_at IS NULL;
CREATE TABLE omp_execution_bindings (
 id TEXT PRIMARY KEY, link_id TEXT NOT NULL REFERENCES omp_continuations(id),
 session_id TEXT NOT NULL, epoch TEXT NOT NULL, run INTEGER NOT NULL CHECK(run > 0),
 admitted_at TEXT NOT NULL, UNIQUE(session_id,epoch,run)
) STRICT;
`;

type Link = { id: string; task_id: string; revision: string; principal: string; revoked_at: string | null };
export type OmpBinding = Link & { execution: string };
export type ContinuationRequest = {
  taskId: string; revision: string; sourceSession: string; sourceEpoch: string;
  targetSession: string; targetEpoch: string; evidence: string;
};

export class OmpContinuation {
  constructor(private readonly db: DatabaseSync) {}

  activate(request: ContinuationRequest, principal: string): string {
    const { taskId, revision, sourceSession, sourceEpoch, targetSession, targetEpoch, evidence } = request;
    const id = randomUUID();
    // Only the authority named by a registered brief may authorize a continuation. An intake
    // contract is observational; the operator credential alone does not promote it.
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare(`UPDATE omp_continuations SET revoked_at=? WHERE task_id=? AND principal=? AND revoked_at IS NULL
        AND revision<>(SELECT brief_revision FROM tasks WHERE id=?)`).run(new Date().toISOString(), taskId, principal, taskId);
      const result = this.db.prepare(`INSERT INTO omp_continuations
      SELECT ?,t.id,?,?,?,?,c.revision,?,?,?,NULL
      FROM tasks t JOIN task_contracts c ON c.task_id=t.id AND c.revision=t.brief_revision
      WHERE t.id=? AND c.revision=? AND t.state NOT IN ('intake','completed','archived')
        AND json_extract(c.contract,'$.author')=?
        AND (EXISTS (SELECT 1 FROM events WHERE source_id='omp-observed-v1'
          AND lifetime=? AND connection_epoch=? AND json_extract(payload,'$.taskId')=t.id)
          OR EXISTS (SELECT 1 FROM omp_continuations l JOIN omp_execution_bindings b ON b.link_id=l.id
            WHERE l.task_id=t.id AND b.session_id=? AND b.epoch=?))`)
      .run(id, sourceSession, sourceEpoch, targetSession, targetEpoch, principal, evidence, new Date().toISOString(),
        taskId, revision, principal, sourceSession, sourceEpoch, sourceSession, sourceEpoch);
      if (result.changes !== 1) throw new Error("Authorized brief and source session required");
      this.db.exec("COMMIT");
      return id;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  revoke(id: string, principal: string, taskId?: string): void {
    if (this.db.prepare(`UPDATE omp_continuations SET revoked_at=?
      WHERE id=? AND principal=? AND revoked_at IS NULL AND task_id=coalesce(?,task_id)`).run(new Date().toISOString(), id, principal, taskId ?? null).changes !== 1)
      throw new Error("Active continuation required");
  }

  begin(input: { sessionId: string; epoch: string; run: number; linkId: string }, principal: string): OmpBinding {
    const { sessionId, epoch, run, linkId } = input;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const active = this.db.prepare(`SELECT l.id FROM omp_continuations l JOIN tasks t ON t.id=l.task_id
        WHERE l.id=? AND l.target_session=? AND l.target_epoch=? AND l.principal=?
          AND l.revoked_at IS NULL AND t.brief_revision=l.revision
          AND t.state NOT IN ('intake','completed','archived')`).get(linkId, sessionId, epoch, principal);
      if (!active) throw new Error("Active continuation for current brief required");
      const existing = this.get(sessionId, epoch, run);
      if (existing && existing.id !== linkId) throw new Error("Execution already bound");
      if (!existing) {
        if (this.db.prepare(`SELECT 1 FROM omp_execution_bindings WHERE link_id=?`).get(linkId))
          throw new Error("Continuation already consumed");
        this.db.prepare(`INSERT INTO omp_execution_bindings VALUES(?,?,?,?,?,?)`)
          .run(randomUUID(), linkId, sessionId, epoch, run, new Date().toISOString());
      }
      const binding = this.get(sessionId, epoch, run)!;
      this.db.exec("COMMIT");
      return binding;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  get(sessionId: string, epoch: string, run: number): OmpBinding | undefined {
    return this.db.prepare(`SELECT l.id,l.task_id,l.revision,l.principal,l.revoked_at,b.id AS execution
      FROM omp_execution_bindings b JOIN omp_continuations l ON l.id=b.link_id
      WHERE b.session_id=? AND b.epoch=? AND b.run=?`).get(sessionId, epoch, run) as OmpBinding | undefined;
  }

  ownsEpoch(sessionId: string, epoch: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM omp_continuations WHERE target_session=? AND target_epoch=?`).get(sessionId, epoch);
  }

  isCurrent(taskId: string, execution: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM omp_execution_bindings b JOIN omp_continuations l ON l.id=b.link_id
      WHERE l.task_id=? AND b.id=? AND l.revoked_at IS NULL`).get(taskId, execution);
  }

  project(taskId: string) {
    return this.db.prepare(`SELECT l.id,l.revision,l.principal,l.evidence,l.activated_at,l.revoked_at,
      l.source_session,l.source_epoch,l.target_session,l.target_epoch,
      b.id AS execution,b.run,b.admitted_at FROM omp_continuations l
      LEFT JOIN omp_execution_bindings b ON b.link_id=l.id WHERE l.task_id=? ORDER BY l.rowid`).all(taskId);
  }
}
