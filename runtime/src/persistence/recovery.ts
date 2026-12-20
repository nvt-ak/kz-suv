import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { TransportRecovery } from "../observation/recovery.js";
import type { DispatchFence, Ownership } from "./ownership.js";

export const RECOVERY_SCHEMA = `
ALTER TABLE rooms ADD COLUMN coordinator_daemon_generation INTEGER;
-- Existing snapshots may have a coordinator but no persisted daemon binding.
-- Leave that binding unknown so a pre-upgrade fence cannot authorize dispatch.
CREATE TABLE recovery_checkpoints (
 sequence INTEGER PRIMARY KEY,
 checkpoint_id TEXT NOT NULL UNIQUE REFERENCES workflow_checkpoints(id),
 room_id TEXT NOT NULL REFERENCES rooms(id),
 workflow_revision TEXT,
 candidate TEXT NOT NULL,
 plan_revision TEXT NOT NULL,
 journal_position INTEGER NOT NULL CHECK(journal_position >= 0)
) STRICT;
CREATE INDEX recovery_checkpoint_room ON recovery_checkpoints(room_id, sequence);
`;

const checkpointSchema = z.strictObject({
  id: z.string().trim().min(1),
  taskRevision: z.string().trim().min(1),
  workflowRevision: z.string().trim().min(1).nullable(),
  candidate: z.string().trim().min(1),
  planRevision: z.string().trim().min(1),
  context: z.strictObject({
    reference: z.string().trim().min(1),
    nextStep: z.string().trim().min(1),
  }),
});
export type RecoveryCheckpoint = z.input<typeof checkpointSchema>;

/** Trusted local recovery API. Restoration is observation, not grant issuance or activation. */
export class WorkflowRecovery {
  private readonly attachments = new Map<
    string,
    { fence: DispatchFence; transport: TransportRecovery }
  >();

  constructor(
    private readonly db: DatabaseSync,
    private readonly ownership: Ownership,
  ) {}

  private scope(room: string) {
    const row = this.db
      .prepare(
        `SELECT r.lifecycle AS room_state,r.coordinator_id,r.coordinator_generation,r.coordinator_daemon_generation,
      t.id AS task_id,t.state AS task_state,t.brief_revision,t.workflow_id,w.state AS workflow_state,w.revision AS workflow_revision,
      p.candidate,p.revision AS plan_revision,p.required_reviews,p.accepting_lead
      FROM rooms r JOIN tasks t ON t.id=r.task_id JOIN workflows w ON w.id=t.workflow_id
      LEFT JOIN policy_plans p ON p.sequence=(SELECT max(sequence) FROM policy_plans WHERE task_id=t.id)
      WHERE r.id=?`,
      )
      .get(room);
    if (!row) throw new Error("Unknown recovery room");
    return row;
  }

  private checkpoint(room: string) {
    return this.db
      .prepare(
        `SELECT cp.id,cp.revision,cp.state,cp.created_at,r.*
      FROM recovery_checkpoints r JOIN workflow_checkpoints cp ON cp.id=r.checkpoint_id
      WHERE r.room_id=? ORDER BY r.sequence DESC LIMIT 1`,
      )
      .get(room);
  }

  save(fence: DispatchFence, input: RecoveryCheckpoint): void {
    const checkpoint = checkpointSchema.parse(input);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.ownership.assertDispatch(fence);
      const scope = this.scope(fence.room);
      if (
        scope.brief_revision !== checkpoint.taskRevision ||
        scope.workflow_revision !== checkpoint.workflowRevision ||
        scope.candidate !== checkpoint.candidate ||
        scope.plan_revision !== checkpoint.planRevision
      )
        throw new Error("Stale recovery checkpoint context or candidate");
      this.db
        .prepare(
          "INSERT INTO workflow_checkpoints(id,task_id,revision,state,created_at) VALUES(?,?,?,?,?)",
        )
        .run(
          checkpoint.id,
          scope.task_id!,
          checkpoint.taskRevision,
          JSON.stringify(checkpoint.context),
          new Date().toISOString(),
        );
      this.db
        .prepare(
          `INSERT INTO recovery_checkpoints(checkpoint_id,room_id,workflow_revision,candidate,plan_revision,journal_position)
        SELECT ?,?,?,?,?,coalesce(max(journal_sequence),0) FROM events`,
        )
        .run(
          checkpoint.id,
          fence.room,
          checkpoint.workflowRevision,
          checkpoint.candidate,
          checkpoint.planRevision,
        );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** The attach is process-local and never inherited across an owner generation. */
  attach(fence: DispatchFence, transport: TransportRecovery): void {
    this.ownership.assertDispatch(fence);
    if (!this.checkpoint(fence.room))
      throw new Error(
        "A durable recovery checkpoint is required before attach",
      );
    this.attachments.set(fence.room, {
      fence: { ...fence, daemon: { ...fence.daemon } },
      transport,
    });
  }

  restore(room: string) {
    this.db.exec("BEGIN");
    try {
      const scope = this.scope(room);
      const saved = this.checkpoint(room);
      const checkpoint = saved
        ? checkpointSchema.parse({
            id: saved.id,
            taskRevision: saved.revision,
            workflowRevision: saved.workflow_revision,
            candidate: saved.candidate,
            planRevision: saved.plan_revision,
            context: JSON.parse(String(saved.state)),
          })
        : null;
      const checkpointCurrent =
        !!checkpoint &&
        checkpoint.taskRevision === scope.brief_revision &&
        checkpoint.workflowRevision === scope.workflow_revision &&
        checkpoint.candidate === scope.candidate &&
        checkpoint.planRevision === scope.plan_revision;
      const uncertain = this.db
        .prepare(
          `SELECT c.id AS commandId,a.id AS attemptId,a.state,
        coalesce(cr.delivery,'unknown') AS delivery,coalesce(cr.execution,'unknown') AS execution
        FROM commands c JOIN command_attempts a ON a.command_id=c.id
        LEFT JOIN command_records cr ON cr.command_id=c.id
        WHERE c.room_id=? AND (a.state IN('unresolved','uncertain') OR
          (cr.delivery='uncertain' AND cr.execution NOT IN('completed','failed'))) ORDER BY a.rowid`,
        )
        .all(room);
      const writers = this.db
        .prepare(
          `SELECT o.id,o.resource_key AS resource,o.fence_token AS generation,o.state,
        o.owner_identity AS writer,b.coordinator_generation AS coordinatorGeneration,b.terminal,b.incarnation,b.run_evidence AS runEvidence
        FROM resource_ownership o LEFT JOIN resource_bindings b ON b.ownership_id=o.id
        WHERE o.room_id=? AND o.mode='write' AND o.state IN('held','unknown_writer','quarantined') ORDER BY o.rowid`,
        )
        .all(room)
        .map((row) => ({
          ...row,
          state: row.state,
          currentCoordinator:
            row.coordinatorGeneration === scope.coordinator_generation,
        }));
      const executions = this.db
        .prepare(
          `SELECT DISTINCT a.id,a.execution_id AS nativeExecution,p.provider,p.native_id AS session,
        p.terminal_session_id AS terminal,a.state
        FROM room_members m JOIN provider_sessions p ON p.id=m.provider_session_id
        JOIN agent_executions a ON a.provider_session_id=p.id
        WHERE m.room_id=? AND m.detached_at IS NULL AND a.ended_at IS NULL ORDER BY a.id`,
        )
        .all(room);
      const daemon = this.db
        .prepare(
          "SELECT generation,owner_identity AS owner,dispatch_enabled AS dispatchEnabled FROM daemon_ownership WHERE singleton=1",
        )
        .get();
      const attached = this.attachments.get(room);
      const transportCurrent =
        !!attached &&
        attached.fence.generation === scope.coordinator_generation &&
        attached.fence.coordinator === scope.coordinator_id &&
        attached.fence.daemon.generation === daemon?.generation;
      const blockers: string[] = [];
      if (!checkpointCurrent)
        blockers.push("Current checkpoint, context, and candidate required");
      if (uncertain.length)
        blockers.push("Unresolved or uncertain command outcome");
      if (writers.some((w) => !w.currentCoordinator || w.state !== "held"))
        blockers.push("Prior writer disposition required");
      if (
        scope.room_state !== "active" ||
        !scope.coordinator_id ||
        daemon?.dispatchEnabled !== 1 ||
        scope.coordinator_daemon_generation !== daemon.generation
      )
        blockers.push("No operative room/daemon dispatch fence");
      const value = {
        state: blockers.length ? "manual_required" : "workflow_recovery",
        confidence: "durable-local-records-only",
        evidence: [
          "SQLite checkpoint, command attempts, ownership and active execution records",
        ],
        room,
        roomState: scope.room_state,
        taskId: scope.task_id,
        taskState: scope.task_state,
        workflowId: scope.workflow_id,
        workflowState: scope.workflow_state,
        checkpoint,
        checkpointCurrent,
        checkpointJournalPosition: saved?.journal_position ?? null,
        coordinator: {
          id: scope.coordinator_id,
          generation: scope.coordinator_generation,
        },
        daemon: daemon ?? null,
        uncertain,
        writers,
        executions,
        review: {
          planRevision: scope.plan_revision,
          acceptingLead: scope.accepting_lead,
          obligations:
            scope.required_reviews === null
              ? []
              : (JSON.parse(String(scope.required_reviews)) as unknown),
        },
        transport: transportCurrent ? attached.transport.snapshot() : null,
        blockers,
        createReplacement: false,
      } as const;
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Checked under the journal writer reservation at admission and immediately before write. */
  denial(
    commandId: string,
    fence: DispatchFence,
    ownAttempt?: string,
  ): string | undefined {
    const target = this.db
      .prepare(
        `SELECT c.target_session_id,c.target_incarnation,g.resource,g.task_revision,g.candidate,
      g.plan_revision,m.name AS machine,core.external_id AS core,s.external_id AS terminal
      FROM commands c JOIN policy_commands pc ON pc.command_id=c.id JOIN policy_grants g ON g.sequence=pc.grant_sequence
      JOIN terminal_sessions s ON s.id=c.target_session_id JOIN core_instances core ON core.id=s.core_instance_id
      JOIN machines m ON m.id=core.machine_id WHERE c.id=?`,
      )
      .get(commandId);
    if (!target) return "Missing recovery command target";
    if (
      this.db
        .prepare(
          `SELECT 1 FROM command_attempts a JOIN commands c ON c.id=a.command_id
      LEFT JOIN policy_commands pc ON pc.command_id=c.id LEFT JOIN policy_grants g ON g.sequence=pc.grant_sequence
      LEFT JOIN command_records cr ON cr.command_id=c.id
      WHERE (a.state IN('unresolved','uncertain') OR (cr.delivery='uncertain' AND cr.execution NOT IN('completed','failed')))
        AND a.id IS NOT ? AND (c.room_id=? OR (a.target_session_id=? AND a.target_incarnation=?) OR g.resource=?) LIMIT 1`,
        )
        .get(
          ownAttempt ?? null,
          fence.room,
          target.target_session_id!,
          target.target_incarnation!,
          target.resource!,
        )
    )
      return "Unresolved or uncertain command outcome; recovery does not retry";

    const saved = this.checkpoint(fence.room);
    if (!saved) return; // Existing non-recovery commands retain their ordinary policy path.
    const scope = this.scope(fence.room);
    if (
      saved.revision !== target.task_revision ||
      saved.revision !== scope.brief_revision ||
      saved.workflow_revision !== scope.workflow_revision ||
      saved.candidate !== target.candidate ||
      saved.plan_revision !== target.plan_revision ||
      saved.candidate !== scope.candidate ||
      saved.plan_revision !== scope.plan_revision
    )
      return "Recovery checkpoint context is stale";
    if (
      this.db
        .prepare(
          `SELECT 1 FROM resource_ownership o LEFT JOIN resource_bindings b ON b.ownership_id=o.id
      WHERE o.room_id=? AND o.resource_key=? AND o.mode='write' AND o.state IN('held','unknown_writer','quarantined')
        AND (o.state!='held' OR b.coordinator_generation IS NOT ?) LIMIT 1`,
        )
        .get(fence.room, target.resource!, fence.generation)
    )
      return "Recovery writer disposition is not current";
    const attached = this.attachments.get(fence.room);
    if (
      !attached ||
      attached.fence.generation !== fence.generation ||
      attached.fence.coordinator !== fence.coordinator ||
      attached.fence.daemon.generation !== fence.daemon.generation ||
      attached.fence.daemon.token !== fence.daemon.token
    )
      return "Recovery requires observation reconciliation by the current owner";
    return (
      attached.transport.targetDenial(
        String(target.machine),
        String(target.core),
        String(target.terminal),
      ) ??
      "Recovery requires verified terminal incarnation and provider run continuity; neither is available from the read contract"
    );
  }
}
