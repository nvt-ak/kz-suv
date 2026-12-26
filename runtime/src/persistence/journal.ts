import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { OmpContinuation } from "./omp-continuation.js";
import { taskEvidenceDossier } from "./task-evidence.js";
import { runAuditQuery, taskEvidenceAccessSql } from "./audit-query.js";
import { checkoutCandidate } from "./workspaces.js";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { realpathSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { types } from "node:util";
import { Policy, type GrantScope } from "./policy.js";
import type { ToolAudit } from "./execution-audit.js";
import { redactText, redactValue } from "../logging/redact.js";
import { migrate } from "./migrations.js";
import { backupDatabase, type BackupManifest } from "./backup.js";
import { Ownership, type DispatchFence } from "./ownership.js";
import { CanonicalRegistry } from "./canonical.js";
import { CommandLedger } from "./commands.js";
import { ResourceRegistry } from "./resources.js";
import { RoomRegistry } from "./rooms.js";
import { WorkflowEngine, type TaskContract } from "./workflow.js";
import { UsageLedger, type UsageSample } from "./usage.js";
import { TimeHealthLedger, type TimeFact } from "./time-health.js";
import { QualityLedger } from "./quality.js";
import { ExecutionProvenance } from "./execution-provenance.js";
import { AuditLedger } from "./audit.js";
import { WorkflowRecovery } from "./recovery.js";
import {
  observationCoverage,
  TransportRecovery,
} from "../observation/recovery.js";
import type { MachineTarget } from "../observation/herdr.js";
import type { NativeIdentity } from "../provider/omp-native.js";

/** Newest tasks first; every per-task web projection must share this window. */
const VISIBLE_TASKS =
  "SELECT id,brief_revision,rowid AS position FROM tasks ORDER BY rowid DESC LIMIT 256";
const USAGE_SAMPLE_LIMIT = 256;
const USAGE_FACET_LIMIT = 256;

function canonicalInstant(value: string): string {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error("Invalid observed timestamp");
  return new Date(ms).toISOString();
}
function laterInstant(left: string, right: string): string {
  return Date.parse(left) >= Date.parse(right) ? left : right;
}

export interface Observation {
  readonly id: string;
  readonly aggregateId: string;
  readonly aggregateSequence: number;
  readonly sourceId: string;
  readonly sourceSequence?: number;
  readonly connectionEpoch: string;
  readonly lifetime: string;
  readonly lifetimeEvidence?: string;
  readonly observedAt: string;
  readonly occurredAt?: string;
  readonly correlationId?: string;
  readonly payloadVersion: number;
  readonly payload: unknown;
}
export interface Snapshot {
  readonly version: number;
  readonly state: unknown;
}
export interface JournalOptions {
  readonly file: string;
  readonly busyTimeoutMs: number;
}
export interface StoredEvent extends Observation {
  readonly journalSequence: number;
}

export interface CommandAttempt {
  readonly id: string;
  readonly commandId: string;
  readonly targetSessionId: string;
  readonly targetIncarnation: string;
  readonly runEvidence: string;
  readonly payloadHash: string;
}

export type ObservedOmpEvent =
  | {
      kind: "session";
      sessionId: string;
      epoch: string;
      sequence: number;
      observedAt: string;
      cwd: string;
      terminalId?: string;
      pid?: number;
      run?: number;
      instructions?: { path: string; hash: string; scope?: string }[];
    }
  | {
      kind: "tool";
      sessionId: string;
      epoch: string;
      sequence: number;
      observedAt: string;
      toolCallId: string;
      toolName: string;
      startedAt: string;
      endedAt: string;
      outcome: "success" | "failure" | "uncertain";
      run?: number;
      audit?: ToolAudit;
      candidate?: string;
      instruction?: {
        path: string;
        scope: string;
        hash: string;
        coverage: "observed" | "partial";
      };
    }
  | {
      kind: "usage";
      sessionId: string;
      epoch: string;
      sequence: number;
      observedAt: string;
      sampleId: string;
      usageSequence: number;
      run?: number;
      provider?: string;
      model?: string;
      timestamp?: number;
      responseId?: string;
      costTotal?: number;
      usage: {
        input?: number;
        output?: number;
        cacheRead?: number;
        cacheWrite?: number;
        totalTokens?: number;
        reasoningTokens?: number;
        tokensMissing?: boolean;
      };
    }
  | {
      kind: "turn_end";
      sessionId: string;
      epoch: string;
      sequence: number;
      observedAt: string;
      run: number;
    };

/** Owns its SQLite connection; all durable ingestion writes use one transaction. */
export class Journal {
  private readonly db: DatabaseSync;
  readonly ownership: Ownership;
  readonly commands: CommandLedger;
  readonly policy: Policy;
  readonly resources: ResourceRegistry;
  readonly rooms: RoomRegistry;
  readonly workflow: WorkflowEngine;
  readonly usage: UsageLedger;
  readonly timeHealth: TimeHealthLedger;
  readonly quality: QualityLedger;
  readonly executionProvenance: ExecutionProvenance;
  readonly audit: AuditLedger;
  readonly ompContinuation: OmpContinuation;
  readonly canonical = new CanonicalRegistry(this);
  readonly recovery: WorkflowRecovery;
  private readonly transports = new Set<TransportRecovery>();

  constructor(options: JournalOptions) {
    if (
      !Number.isSafeInteger(options.busyTimeoutMs) ||
      options.busyTimeoutMs < 0
    ) {
      throw new RangeError("busyTimeoutMs must be a nonnegative safe integer");
    }
    this.db = new DatabaseSync(options.file);
    try {
      this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
        PRAGMA foreign_keys=ON; PRAGMA busy_timeout=${options.busyTimeoutMs};`);
      this.assertDurability();
      migrate(this.db, options.file);
      this.usage = new UsageLedger(this.db);
      this.timeHealth = new TimeHealthLedger(this.db);
      this.quality = new QualityLedger(this.db);
      this.executionProvenance = new ExecutionProvenance(this.db);
      this.audit = new AuditLedger(this.db);
      this.ompContinuation = new OmpContinuation(this.db);
      this.policy = new Policy(this.db, realpathSync(options.file));
      this.ownership = new Ownership(this.db, this.policy);
      this.commands = new CommandLedger(this.db, this.policy);
      this.resources = new ResourceRegistry(
        this.db,
        this.ownership,
        this.policy,
      );
      this.recovery = new WorkflowRecovery(this.db, this.ownership);
      this.rooms = new RoomRegistry(this.db, this.ownership);
      this.workflow = new WorkflowEngine(this.db, this.policy);
      this.backfillObservedTimeFacts();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  transportRecovery(
    endpoint: string,
    target: MachineTarget,
  ): TransportRecovery {
    const transport = new TransportRecovery(
      endpoint,
      target,
      this.canonical,
      () => this.transports.delete(transport),
    );
    this.transports.add(transport);
    return transport;
  }

  settings() {
    const value = (name: string) =>
      Object.values(this.db.prepare(`PRAGMA ${name}`).get()!)[0];
    return {
      journalMode: value("journal_mode"),
      synchronous: value("synchronous"),
      foreignKeys: value("foreign_keys"),
      busyTimeoutMs: value("busy_timeout"),
    };
  }

  private assertDurability(): void {
    const settings = this.settings();
    if (
      settings.journalMode !== "wal" ||
      settings.synchronous !== 2 ||
      settings.foreignKeys !== 1
    ) {
      throw new Error(
        "Required SQLite durability settings could not be verified",
      );
    }
  }

  ingest(
    event: Observation,
    snapshot: Snapshot,
    acknowledge?: () => void,
    publish?: (event: StoredEvent) => void,
    onInsert?: () => void,
    verifyReplay = false,
  ): { inserted: boolean } {
    this.assertDurability();
    this.db.exec("BEGIN IMMEDIATE");
    let inserted = false;
    try {
      const existing = this.db
        .prepare(
          verifyReplay
            ? "SELECT payload,observed_at FROM events WHERE event_id = ?"
            : "SELECT event_id FROM events WHERE event_id = ?",
        )
        .get(event.id);
      if (
        existing &&
        verifyReplay &&
        (existing.observed_at !== event.observedAt ||
          !isDeepStrictEqual(
            JSON.parse(String(existing.payload)),
            JSON.parse(JSON.stringify(event.payload)),
          ))
      )
        throw new Error("Conflicting OMP event replay");
      if (!existing) {
        this.persist(event, snapshot);
        onInsert?.();
        inserted = true;
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (inserted && publish) {
      const row = this.db
        .prepare("SELECT * FROM events WHERE event_id=?")
        .get(event.id)!;
      publish(this.readEvent(row));
    }
    acknowledge?.();
    return { inserted };
  }

  /** Commits admission and the marker. Only this process can consume the one-shot send capability. */
  admitAttempt(
    event: Observation,
    snapshot: Snapshot,
    attempt: CommandAttempt,
    fence: DispatchFence,
  ): (write: () => undefined) => void {
    // Capture immutable inputs across the admitted/final boundary, including caller-owned fence objects.
    attempt = { ...attempt };
    fence = { ...fence, daemon: { ...fence.daemon } };
    this.assertDurability();
    this.db.exec("BEGIN IMMEDIATE");
    let denied: string | undefined;
    try {
      this.ownership.assertDispatch(fence, attempt.commandId);
      this.commands.assertAttempt(attempt, fence, true);
      const decision = this.policy.decision(attempt.commandId, fence, "queued");
      if (!decision.allowed) denied = decision.reason;
      else {
        this.resources.assertCommand(attempt.commandId, fence);
        denied = this.recovery.denial(attempt.commandId, fence);
      }
      if (!denied) {
        this.policy.admit(attempt.commandId);
        this.persist(event, snapshot);
        this.db
          .prepare(
            `INSERT INTO command_attempts(
          id,command_id,marker_event_id,target_session_id,target_incarnation,run_evidence,payload_hash,state,created_at)
          VALUES(?,?,?,?,?,?,?,'unresolved',?)`,
          )
          .run(
            attempt.id,
            attempt.commandId,
            event.id,
            attempt.targetSessionId,
            attempt.targetIncarnation,
            attempt.runEvidence,
            attempt.payloadHash,
            event.observedAt,
          );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (denied) throw new Error(denied);
    let consumed = false;
    return (write) => {
      if (consumed) throw new Error("Attempt already consumed; no resend");
      consumed = true;
      this.finalizeAttempt(attempt, fence, write);
    };
  }

  commitAttempt(
    event: Observation,
    snapshot: Snapshot,
    attempt: CommandAttempt,
    fence: DispatchFence,
    write: () => undefined,
  ): void {
    this.admitAttempt(event, snapshot, attempt, fence)(write);
  }

  private finalizeAttempt(
    attempt: CommandAttempt,
    fence: DispatchFence,
    write: () => undefined,
  ): void {
    this.assertDurability();
    this.db.exec("BEGIN IMMEDIATE");
    let denied: string | undefined;
    try {
      const marker = this.db
        .prepare("SELECT state FROM command_attempts WHERE id=?")
        .get(attempt.id);
      if (marker?.state !== "unresolved")
        throw new Error("Attempt no longer eligible; no resend");
      const decision = this.policy.decision(
        attempt.commandId,
        fence,
        "admitted",
      );
      if (!decision.allowed) {
        denied = decision.reason;
        this.policy.knownUnsent(attempt.id, attempt.commandId, denied);
      } else {
        this.ownership.assertDispatch(fence, attempt.commandId);
        this.commands.assertAttempt(attempt, fence, false);
        this.resources.assertCommand(attempt.commandId, fence);
        denied = this.recovery.denial(attempt.commandId, fence, attempt.id);
        if (denied)
          this.policy.knownUnsent(attempt.id, attempt.commandId, denied);
      }
      if (!denied) {
        if (types.isAsyncFunction(write))
          throw new Error("Dispatch callback must be synchronous");
        this.policy.writeStarted(attempt.commandId);
        const result: unknown = write();
        if (result !== undefined)
          throw new Error(
            "Dispatch callback must synchronously initiate the write and return undefined",
          );
        this.commands.markSubmitted(attempt.commandId);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (denied) throw new Error(denied);
  }

  /** Recovery never interprets an unresolved marker as evidence that no write occurred. */
  recoverAttempts(): number {
    this.assertDurability();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `UPDATE command_records SET delivery='uncertain',updated_at=?
        WHERE command_id IN (SELECT command_id FROM command_attempts WHERE state='unresolved')`,
        )
        .run(new Date().toISOString());
      const count = Number(
        this.db
          .prepare(
            "UPDATE command_attempts SET state='uncertain' WHERE state='unresolved'",
          )
          .run().changes,
      );
      const interrupted = this.db
        .prepare(
          "SELECT aggregate_id,version,state FROM state_snapshots WHERE aggregate_id LIKE 'omp-provision:%'",
        )
        .all();
      for (const row of interrupted) {
        const state = JSON.parse(String(row.state)) as Record<string, unknown>;
        if (state.status !== "provisioning") continue;
        const version = Number(row.version) + 1;
        const aggregateId = String(row.aggregate_id);
        const recovered = {
          ...state,
          status: "uncertain",
          error:
            "Daemon restarted during provisioning; reconciliation required",
        };
        this.persist(
          {
            id: randomUUID(),
            aggregateId,
            aggregateSequence: version,
            sourceId: "daemon-recovery",
            connectionEpoch: "startup",
            lifetime: "unknown",
            observedAt: new Date().toISOString(),
            payloadVersion: 1,
            payload: recovered,
          },
          { version, state: recovered },
        );
      }
      this.db.exec("COMMIT");
      return count;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private persist(event: Observation, snapshot: Snapshot): void {
    this.db
      .prepare(
        `INSERT INTO events(event_id,aggregate_id,aggregate_sequence,source_id,
      source_sequence,connection_epoch,lifetime,observed_at,occurred_at,correlation_id,payload_version,payload,lifetime_evidence)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        event.id,
        event.aggregateId,
        event.aggregateSequence,
        event.sourceId,
        event.sourceSequence ?? null,
        event.connectionEpoch,
        event.lifetime,
        event.observedAt,
        event.occurredAt ?? null,
        event.correlationId ?? null,
        event.payloadVersion,
        JSON.stringify(event.payload),
        event.lifetimeEvidence ?? null,
      );
    this.db
      .prepare(
        `INSERT INTO state_snapshots(aggregate_id,version,state,event_id) VALUES(?,?,?,?)
      ON CONFLICT(aggregate_id) DO UPDATE SET version=excluded.version,state=excluded.state,event_id=excluded.event_id
      WHERE excluded.version > state_snapshots.version`,
      )
      .run(
        event.aggregateId,
        snapshot.version,
        JSON.stringify(snapshot.state),
        event.id,
      );
    if (event.sourceSequence !== undefined)
      this.db
        .prepare(
          `INSERT INTO ingestion_cursors
      (source_id,lifetime,connection_epoch,source_sequence) VALUES(?,?,?,?)
      ON CONFLICT(source_id,lifetime,connection_epoch) DO UPDATE SET
      source_sequence=max(source_sequence,excluded.source_sequence)`,
        )
        .run(
          event.sourceId,
          event.lifetime,
          event.connectionEpoch,
          event.sourceSequence,
        );
  }

  snapshot(aggregateId: string): Snapshot | undefined {
    const row = this.db
      .prepare("SELECT version,state FROM state_snapshots WHERE aggregate_id=?")
      .get(aggregateId);
    return row
      ? { version: Number(row.version), state: JSON.parse(String(row.state)) }
      : undefined;
  }

  cursor(
    sourceId: string,
    lifetime: string,
    connectionEpoch: string,
  ): number | undefined {
    const row = this.db
      .prepare(
        `SELECT source_sequence FROM ingestion_cursors
      WHERE source_id=? AND lifetime=? AND connection_epoch=?`,
      )
      .get(sourceId, lifetime, connectionEpoch);
    return row ? Number(row.source_sequence) : undefined;
  }

  /** Local acceptance only: this receipt never authorizes or dispatches Core input. */
  acceptIpc(
    clientId: string,
    key: string,
    request: string,
    receiptId: string,
  ): string {
    this.assertDurability();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const old = this.db
        .prepare(
          "SELECT request,receipt_id FROM ipc_receipts WHERE client_id=? AND dedup_key=?",
        )
        .get(clientId, key);
      if (old && old.request !== request) throw new Error("DEDUP_CONFLICT");
      if (!old)
        this.db
          .prepare("INSERT INTO ipc_receipts VALUES(?,?,?,?,?)")
          .run(clientId, key, request, receiptId, new Date().toISOString());
      this.db.exec("COMMIT");
      return old ? String(old.receipt_id) : receiptId;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  ipcSnapshot(aggregateId: string): {
    watermark: number;
    snapshot: Snapshot | null;
  } {
    this.db.exec("BEGIN");
    try {
      const watermark = this.highWatermark();
      const snapshot = this.snapshot(aggregateId) ?? null;
      this.db.exec("COMMIT");
      return { watermark, snapshot };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  registerDispatchTerminal(
    machine: string,
    machineName: string,
    core: string,
    coreExternal: string,
    terminal: string,
    external: string,
    incarnation: string,
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "INSERT INTO machines(id,name) VALUES(?,?) ON CONFLICT(id) DO NOTHING",
        )
        .run(machine, machineName);
      this.db
        .prepare(
          "INSERT INTO core_instances(id,machine_id,external_id) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
        )
        .run(core, machine, coreExternal);
      this.db
        .prepare(
          "INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES(?,?,?,?)",
        )
        .run(terminal, core, external, incarnation);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Persist only the native identity already verified against the owned App/Core terminal. */
  registerDispatchCoordinator(input: {
    room: string;
    member: string;
    session: string;
    terminal: string;
    machine: string;
    identity: NativeIdentity;
  }): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const room = this.db
        .prepare("SELECT lifecycle FROM rooms WHERE id=?")
        .get(input.room);
      const terminal = this.db
        .prepare("SELECT external_id FROM terminal_sessions WHERE id=?")
        .get(input.terminal);
      if (
        room?.lifecycle !== "active" ||
        terminal?.external_id !== input.identity.terminal ||
        !input.identity.sessionId.trim() ||
        !Number.isInteger(input.identity.pid) ||
        input.identity.pid <= 0 ||
        !input.identity.cwd.trim() ||
        !input.member.trim()
      )
        throw new Error("Verified active OMP room and terminal required");
      const evidence = JSON.stringify(input.identity);
      this.db
        .prepare(
          `INSERT INTO provider_sessions(id,terminal_session_id,provider,native_id,machine_id,identity_evidence)
        VALUES(?,?,'omp',?,?,?)`,
        )
        .run(
          input.session,
          input.terminal,
          input.identity.sessionId,
          input.machine,
          evidence,
        );
      this.db
        .prepare(
          `INSERT INTO room_members(id,room_id,provider_session_id,actual_identity,role,attached_at)
        VALUES(?,?,?,?, 'coordinator',?)`,
        )
        .run(
          input.member,
          input.room,
          input.session,
          input.identity.sessionId,
          new Date().toISOString(),
        );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** A provider turn is evidence of execution, not candidate acceptance or task completion. */
  recordDispatchTurnEnd(
    task: string,
    revision: string,
    attemptId: string,
    evidence: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO task_progress(task_id,revision,state,evidence,created_at)
      SELECT id,brief_revision,'turn_ended',?,? FROM tasks
      WHERE id=? AND brief_revision=? AND NOT EXISTS (
        SELECT 1 FROM task_progress WHERE task_id=? AND revision=? AND state='turn_ended' AND evidence=?
      )`,
      )
      .run(
        `${attemptId}: ${evidence}`,
        new Date().toISOString(),
        task,
        revision,
        task,
        revision,
        `${attemptId}: ${evidence}`,
      );
  }

  blockDispatchTask(task: string): void {
    this.db.prepare("UPDATE tasks SET state='blocked' WHERE id=?").run(task);
    this.db
      .prepare("UPDATE rooms SET lifecycle='blocked' WHERE task_id=?")
      .run(task);
  }

  /** First OMP input creates an unassigned task, never a dispatch grant or owned session. */
  intakeOmpTask(
    sessionId: string,
    prompt: string,
    terminalId?: string,
  ): { taskId: string } {
    const key = createHash("sha256").update(sessionId).digest("hex");
    const revision = "r1";
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db
        .prepare(
          "SELECT task_id AS taskId FROM task_contracts WHERE json_extract(contract,'$.source') LIKE ? ESCAPE '\\'",
        )
        .get(`omp-input:${key}%`) as { taskId: string } | undefined;
      let taskId = existing?.taskId;
      if (!taskId) {
        let candidate = Date.now();
        while (
          this.db
            .prepare("SELECT 1 FROM tasks WHERE id=?")
            .get(`KZ-OMP-${candidate}`)
        )
          candidate++;
        taskId = `KZ-OMP-${candidate}`;
      }
      const workflow = `workflow:${taskId}`;
      const room = `room:${taskId}`;
      if (!existing) {
        const contract: TaskContract = {
          task: taskId,
          workflow,
          room,
          revision,
          objective: redactText(prompt),
          scope: "Unverified OMP user input; scope not reviewed",
          constraints:
            "No coordinator, ownership, dispatch grant or Human approval inferred",
          dependencies: [],
          artifacts: [],
          acceptance: "Not specified",
          completion: "Not specified",
          capabilities: [],
          retryLimit: 0,
          author: "unverified OMP input",
          source: `omp-input:${key}${terminalId ? ";terminal observed" : ""}`,
        };
        this.db
          .prepare("INSERT INTO workflows VALUES(?,?,?)")
          .run(workflow, "intake", revision);
        this.db
          .prepare("INSERT INTO tasks VALUES(?,?,?,?,?)")
          .run(taskId, workflow, "intake", revision, null);
        this.db
          .prepare("INSERT INTO rooms(id,task_id,lifecycle) VALUES(?,?,?)")
          .run(room, taskId, "created");
        this.db
          .prepare(
            "INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)",
          )
          .run(
            taskId,
            revision,
            JSON.stringify(contract),
            new Date().toISOString(),
          );
        this.db
          .prepare(
            "INSERT INTO task_progress(task_id,revision,state,evidence,created_at) VALUES(?,?,?,?,?)",
          )
          .run(
            taskId,
            revision,
            "intake",
            "First OMP input; identity and authority unverified",
            new Date().toISOString(),
          );
      }
      this.db.exec("COMMIT");
      return { taskId };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private usageFacet(path: string): string[] {
    return (
      this.db
        .prepare(
          `SELECT DISTINCT json_extract(record,?) AS value
           FROM usage_samples s
           WHERE NOT EXISTS (SELECT 1 FROM usage_samples next WHERE next.supersedes=s.id)
             AND json_extract(record,?) IS NOT NULL
           ORDER BY value LIMIT ?`,
        )
        .all(path, path, USAGE_FACET_LIMIT) as { value: unknown }[]
    ).map((row) => String(row.value));
  }

  private recordObservedTimeFact(fact: TimeFact): void {
    const existing = this.db
      .prepare(
        "SELECT 1 FROM task_time_facts WHERE task_id=? AND dimension=? AND evidence=? LIMIT 1",
      )
      .get(fact.task, fact.dimension, fact.evidence);
    if (existing) return;
    this.timeHealth.recordTime(fact);
  }

  /**
   * Re-derives closed interval facts from retained OMP observation events so existing
   * journal evidence becomes projectable after an upgrade without inventing new facts.
   */
  private backfillObservedTimeFacts(): void {
    const rows = this.db
      .prepare(
        `SELECT event_id,observed_at,payload FROM events
         WHERE source_id='omp-observed-v1' ORDER BY journal_sequence`,
      )
      .all() as { event_id: string; observed_at: string; payload: string }[];
    if (!rows.length) return;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const row of rows) {
        let payload: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(String(row.payload));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            continue;
          payload = parsed as Record<string, unknown>;
        } catch {
          continue;
        }
        const kind = payload.kind;
        if (kind !== "observed_session" && kind !== "observed_tool") continue;
        const taskId = payload.taskId;
        const revision = payload.revision;
        const sessionId = payload.sessionId;
        const epoch = payload.epoch;
        if (
          typeof taskId !== "string" ||
          typeof revision !== "string" ||
          typeof sessionId !== "string" ||
          typeof epoch !== "string" ||
          !this.db.prepare("SELECT 1 FROM tasks WHERE id=?").get(taskId)
        )
          continue;
        const evidence = String(row.event_id);
        const observedAt = canonicalInstant(String(row.observed_at));
        if (kind === "observed_session") {
          this.recordObservedTimeFact({
            task: taskId,
            revision,
            dimension: "elapsed",
            startAt: observedAt,
            source: "omp-observed-v1",
            evidence,
            observedAt,
            coverage: "partial",
          });
          continue;
        }
        const startedAt = payload.startedAt;
        const endedAt = payload.endedAt;
        const outcome = payload.outcome;
        if (
          typeof startedAt !== "string" ||
          typeof endedAt !== "string" ||
          (outcome !== "success" &&
            outcome !== "failure" &&
            outcome !== "uncertain")
        )
          continue;
        const start = canonicalInstant(startedAt);
        const end = canonicalInstant(endedAt);
        const factObservedAt = laterInstant(observedAt, end);
        const key = createHash("sha256").update(sessionId).digest("hex");
        const assignment = `observed-session:${key}`;
        const run = typeof payload.run === "number" ? payload.run : undefined;
        const execution =
          run !== undefined
            ? `observed:${sessionId}:${epoch}:run:${run}`
            : `observed:${sessionId}:${epoch}`;
        const executionCoverage =
          outcome === "uncertain" ? "partial" : "observed";
        this.recordObservedTimeFact({
          task: taskId,
          revision,
          assignment,
          execution,
          dimension: "execution",
          startAt: start,
          endAt: end,
          source: "omp-observed-v1",
          evidence,
          observedAt: factObservedAt,
          coverage: executionCoverage,
        });
        if (executionCoverage === "observed")
          this.recordObservedTimeFact({
            task: taskId,
            revision,
            assignment,
            execution,
            dimension: "effort",
            startAt: start,
            endAt: end,
            source: "omp-observed-v1",
            evidence,
            observedAt: factObservedAt,
            coverage: "observed",
          });
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Records partial execution evidence from an interactive OMP session attached to its
   * unverified intake task. Never creates coordinator, ownership, grant or acceptance.
   */
  observeOmpSession(
    input: ObservedOmpEvent,
    principal?: string,
  ): { recorded: boolean; taskId: string } {
    const key = createHash("sha256").update(input.sessionId).digest("hex");
    const run = "run" in input ? input.run : undefined;
    const binding =
      run === undefined
        ? undefined
        : this.ompContinuation.get(input.sessionId, input.epoch, run);
    if (
      binding
        ? binding.principal !== principal
        : this.ompContinuation.ownsEpoch(input.sessionId, input.epoch)
    )
      throw new Error("OMP execution binding required");
    const task = binding
      ? { id: binding.task_id, brief_revision: binding.revision }
      : (this.db
          .prepare(
            `SELECT t.id,c.revision AS brief_revision FROM task_contracts c JOIN tasks t ON t.id=c.task_id
        WHERE json_extract(c.contract,'$.source') LIKE ? ESCAPE '\\' ORDER BY c.created_at DESC LIMIT 1`,
          )
          .get(`omp-input:${key}%`) as
          | { id: string; brief_revision: string | null }
          | undefined);
    if (!task) throw new Error("Observed OMP intake task required");
    const taskId = task.id;
    const revision = task.brief_revision ?? "r1";
    const assignment = binding?.id ?? `observed-session:${key}`;
    const sessionExecution = `observed:${input.sessionId}:${input.epoch}`;
    const execution =
      binding?.execution ??
      (run !== undefined ? `${sessionExecution}:run:${run}` : sessionExecution);
    const eventIdentity = `omp-observed:${input.sessionId}:${input.epoch}:${input.sequence}`;
    const aggregateId = `omp-observed:${input.sessionId}:${input.epoch}`;
    const payload = {
      kind: `observed_${input.kind}`,
      coverage: "partial",
      sessionId: input.sessionId,
      epoch: input.epoch,
      taskId,
      revision,
      ...(binding ? { execution } : {}),
      ...(input.kind === "session"
        ? {
            cwd: input.cwd,
            terminalId: input.terminalId,
            pid: input.pid,
            instructions: input.instructions?.map(
              ({ path: file, hash, scope }) => ({ path: file, hash, scope }),
            ),
          }
        : input.kind === "tool"
          ? {
              toolCallId: input.toolCallId,
              toolName: input.toolName,
              startedAt: input.startedAt,
              endedAt: input.endedAt,
              outcome: input.outcome,
              run,
              audit: input.audit,
              ...(binding && input.candidate
                ? { candidate: input.candidate }
                : {}),
              instruction: input.instruction
                ? {
                    path: input.instruction.path,
                    scope: input.instruction.scope,
                    hash: input.instruction.hash,
                    coverage: input.instruction.coverage,
                  }
                : undefined,
            }
          : input.kind === "usage"
            ? {
                sampleId: input.sampleId,
                usageSequence: input.usageSequence,
                run,
                provider: input.provider,
                model: input.model,
                timestamp: input.timestamp,
                responseId: input.responseId,
                costTotal: input.costTotal,
                usage: input.usage,
              }
            : { run: input.run }),
    };
    const event: Observation = {
      id: `${aggregateId}:${input.sequence}`,
      aggregateId,
      aggregateSequence: input.sequence,
      sourceId: "omp-observed-v1",
      sourceSequence: input.sequence,
      connectionEpoch: input.epoch,
      lifetime: input.sessionId,
      observedAt: input.observedAt,
      payloadVersion: 1,
      payload,
    };
    const result = this.ingest(
      event,
      { version: input.sequence, state: payload },
      undefined,
      undefined,
      () => {
        if (input.kind === "session") {
          this.db
            .prepare(
              `INSERT INTO task_progress(task_id,revision,state,evidence,created_at)
          SELECT ?,?,?,?,? WHERE NOT EXISTS (
            SELECT 1 FROM task_progress WHERE task_id=? AND revision=? AND state='observed_session'
          )`,
            )
            .run(
              taskId,
              revision,
              "observed_session",
              `Interactive OMP session observed in ${input.cwd}; coverage partial; no coordinator, grant or Human approval inferred`,
              input.observedAt,
              taskId,
              revision,
            );
          for (const pin of input.instructions ?? [])
            this.recordObservedInstructionSource(
              {
                task: taskId,
                briefRevision: revision,
                assignment,
                execution,
                evidence: eventIdentity,
                observedAt: input.observedAt,
              },
              pin.path,
              pin.scope ?? input.cwd,
              pin.hash,
            );
          const observedAt = canonicalInstant(input.observedAt);
          this.recordObservedTimeFact({
            task: taskId,
            revision,
            dimension: "elapsed",
            startAt: observedAt,
            source: "omp-observed-v1",
            evidence: eventIdentity,
            observedAt,
            coverage: "partial",
          });
          return;
        }
        if (input.kind === "tool") {
          const subject = `${eventIdentity}:${input.toolCallId}`;
          const identity = {
            task: taskId,
            briefRevision: revision,
            assignment,
            execution,
            source: "omp-observed-v1",
            sourceIdentity: subject,
            evidence: eventIdentity,
            observedAt: input.observedAt,
            occurredAt: input.startedAt,
            coverage: "observed" as const,
          };
          this.executionProvenance.record({
            ...identity,
            kind: "call",
            subject,
            tool: input.toolName,
            operation: "tool_execution",
            ...(input.audit ? { audit: input.audit } : {}),
          });
          this.executionProvenance.record({
            ...identity,
            kind: "attempt",
            subject: `${subject}:1`,
            call: subject,
            attempt: 1,
            startedAt: input.startedAt,
            endedAt: input.endedAt,
            outcome: input.outcome,
            attribution: "unknown",
            nativeCorrelation: input.toolCallId,
          });
          if (input.instruction) {
            const source = this.recordObservedInstructionSource(
              identity,
              input.instruction.path,
              input.instruction.scope,
              input.instruction.hash,
            );
            const exposureSubject = `${subject}:loaded`;
            if (
              !this.executionProvenance.currentRecord(
                "exposure",
                exposureSubject,
              )
            )
              this.executionProvenance.record({
                ...identity,
                kind: "exposure",
                subject: exposureSubject,
                instruction: source.subject,
                sourceVersionId: source.id,
                level: "loaded",
                coverage: input.instruction.coverage,
              });
          }
          const startAt = canonicalInstant(input.startedAt);
          const endAt = canonicalInstant(input.endedAt);
          const observedAt = laterInstant(
            canonicalInstant(input.observedAt),
            endAt,
          );
          const executionCoverage =
            input.outcome === "uncertain" ? "partial" : "observed";
          this.recordObservedTimeFact({
            task: taskId,
            revision,
            assignment,
            execution,
            dimension: "execution",
            startAt,
            endAt,
            source: "omp-observed-v1",
            evidence: eventIdentity,
            observedAt,
            coverage: executionCoverage,
          });
          if (executionCoverage === "observed")
            this.recordObservedTimeFact({
              task: taskId,
              revision,
              assignment,
              execution,
              dimension: "effort",
              startAt,
              endAt,
              source: "omp-observed-v1",
              evidence: eventIdentity,
              observedAt,
              coverage: "observed",
            });
          return;
        }
        if (input.kind === "usage") {
          const missing = input.usage.tokensMissing === true;
          const evidence = `${eventIdentity}:usage`;
          const occurredAt =
            input.timestamp !== undefined
              ? new Date(input.timestamp).toISOString()
              : undefined;
          const cost =
            input.costTotal !== undefined &&
            input.provider &&
            input.model &&
            input.timestamp !== undefined &&
            !missing &&
            input.usage.input !== undefined &&
            input.usage.output !== undefined
              ? {
                  kind: "estimate" as const,
                  amountMicros: Math.round(input.costTotal * 1e6),
                  currency: "USD",
                  model: `${input.provider}/${input.model}`,
                  priceRevision: "not reported by OMP",
                  effectiveAt: new Date(input.timestamp).toISOString(),
                  method:
                    "OMP usage.cost.total: server-reported when available, otherwise OMP model pricing",
                  evidence,
                }
              : undefined;
          const sample: UsageSample = {
            schemaVersion: 1,
            provider: "omp",
            nativeSession: input.sessionId,
            sourceSample: `observed:${input.epoch}:${input.sampleId}`,
            epoch: input.epoch,
            sequence: input.usageSequence,
            observedAt: input.observedAt,
            ...(occurredAt ? { occurredAt } : {}),
            semantics: "delta",
            counters: {
              input: missing ? null : (input.usage.input ?? null),
              output: missing ? null : (input.usage.output ?? null),
              reasoning: missing ? null : (input.usage.reasoningTokens ?? null),
              cacheRead: missing ? null : (input.usage.cacheRead ?? null),
              cacheWrite: missing ? null : (input.usage.cacheWrite ?? null),
            },
            tokenContract: {
              cache: "disjoint",
              reasoning: "included-in-output",
              evidence:
                "OMP 19.8.6 Usage contract: input excludes cache; reasoningTokens included in output",
            },
            ...(cost ? { cost } : {}),
            attribution: {
              taskId,
              assignmentId: assignment,
              executionId: execution,
              briefRevision: revision,
              evidence,
            },
            evidence,
            coverage: "partial",
          };
          this.usage.record(sample);
          return;
        }
        this.recordDispatchTurnEnd(
          taskId,
          revision,
          execution,
          "OMP interactive turn ended; coverage partial; not acceptance",
        );
      },
      true,
    );
    return { recorded: result.inserted, taskId };
  }

  private recordObservedInstructionSource(
    identity: {
      task: string;
      briefRevision: string;
      assignment: string;
      execution: string;
      evidence: string;
      observedAt: string;
    },
    file: string,
    scope: string,
    hash: string,
  ): { subject: string; id: string } {
    const subject = `instruction:${createHash("sha256")
      .update(JSON.stringify([identity.task, file, scope]))
      .digest("hex")}`;
    const sourceIdentity = `${subject}:${hash}`;
    const existing = this.db
      .prepare(
        "SELECT id FROM execution_provenance WHERE kind='source' AND source='omp-observed-v1' AND source_identity=?",
      )
      .get(sourceIdentity) as { id: string } | undefined;
    const { task, briefRevision, assignment, execution, evidence, observedAt } =
      identity;
    const id =
      existing?.id ??
      this.executionProvenance.record({
        kind: "source",
        subject,
        sourceIdentity,
        instructionKind: "rule",
        reference: file,
        hash,
        scope,
        task,
        briefRevision,
        assignment,
        execution,
        source: "omp-observed-v1",
        evidence,
        observedAt,
        coverage: "partial",
      });
    return { subject, id };
  }

  /** Authenticated provisioner intake; duplicate task IDs fail atomically. */
  createDispatchTask(
    workflow: string,
    task: string,
    room: string,
    revision: string,
    lead: string,
    contract?: TaskContract,
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("INSERT INTO workflows VALUES(?,?,?)")
        .run(workflow, "active", revision);
      this.db
        .prepare("INSERT INTO tasks VALUES(?,?,?,?,?)")
        .run(task, workflow, "active", revision, lead);
      this.db
        .prepare("INSERT INTO rooms(id,task_id,lifecycle) VALUES(?,?,?)")
        .run(room, task, "active");
      if (contract) {
        if (
          contract.task !== task ||
          contract.workflow !== workflow ||
          contract.room !== room ||
          contract.revision !== revision
        )
          throw new Error("Provision contract does not match task");
        this.db
          .prepare(
            "INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)",
          )
          .run(
            task,
            revision,
            JSON.stringify(contract),
            new Date().toISOString(),
          );
        this.db
          .prepare(
            "INSERT INTO task_progress(task_id,revision,state,evidence,created_at) VALUES(?,?,?,?,?)",
          )
          .run(
            task,
            revision,
            "registered",
            contract.source,
            new Date().toISOString(),
          );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  backup(destination: string): BackupManifest {
    return backupDatabase(this.db, destination);
  }

  confirmOmpBrief(
    task: string,
    expectedRevision: string,
    brief: Pick<
      TaskContract,
      "revision" | "objective" | "scope" | "acceptance" | "completion"
    >,
    actor: string,
    ref: string,
    reason: string,
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.workflow.current(task);
      const state = this.db
        .prepare("SELECT state FROM tasks WHERE id=?")
        .get(task);
      if (
        state?.state !== "intake" ||
        current.revision !== expectedRevision ||
        !current.source.startsWith("omp-input:") ||
        brief.revision === expectedRevision
      )
        throw new Error("Unverified OMP intake and fresh revision required");
      this.db
        .prepare(
          "INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)",
        )
        .run(
          task,
          brief.revision,
          JSON.stringify({
            ...current,
            ...brief,
            author: actor,
            constraints:
              "Confirmed for audited interactive continuation only; no dispatch grant",
            source: ref,
          }),
          new Date().toISOString(),
        );
      this.db
        .prepare("UPDATE tasks SET state='active',brief_revision=? WHERE id=?")
        .run(brief.revision, task);
      this.db
        .prepare(
          "INSERT INTO task_progress(task_id,revision,state,evidence,created_at) VALUES(?,?,?,?,?)",
        )
        .run(
          task,
          brief.revision,
          "brief_confirmed",
          JSON.stringify({ reason, authority: actor, evidenceRef: ref }),
          new Date().toISOString(),
        );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private resolveOmpCandidate(
    input: {
      task: string;
      revision: string;
      candidate: string;
      execution: string;
      checkRef: string;
    },
    actor: string,
  ) {
    const current = this.workflow.current(input.task);
    if (current.author !== actor || current.revision !== input.revision)
      throw new Error("Current brief authority required");
    const check = this.db
      .prepare(
        `SELECT journal_sequence, json_extract(payload,'$.audit.checkScope.path') AS scope
      FROM events WHERE event_id=? AND source_id='omp-observed-v1'
      AND json_extract(payload,'$.execution')=? AND json_extract(payload,'$.taskId')=?
      AND json_extract(payload,'$.revision')=? AND json_extract(payload,'$.kind')='observed_tool'
      AND json_extract(payload,'$.outcome')='success' AND json_extract(payload,'$.audit.conclusive')=1
      AND json_extract(payload,'$.audit.action')='shell' AND json_extract(payload,'$.audit.effect')='none'
      AND json_extract(payload,'$.audit.exitCode')=0 AND json_array_length(payload,'$.audit.checks')>0
      AND coalesce(json_extract(payload,'$.audit.background'),0)=0
      AND json_extract(payload,'$.audit.checkScope.location') IN ('cwd','repo')
      AND json_extract(payload,'$.candidate')=?`,
      )
      .get(
        input.checkRef,
        input.execution,
        input.task,
        input.revision,
        input.candidate,
      );
    const turn = this.db
      .prepare(
        `SELECT event_id FROM events WHERE source_id='omp-observed-v1'
      AND json_extract(payload,'$.execution')=? AND json_extract(payload,'$.taskId')=?
      AND json_extract(payload,'$.revision')=? AND json_extract(payload,'$.kind')='observed_turn_end'
      AND journal_sequence>? ORDER BY journal_sequence LIMIT 1`,
      )
      .get(
        input.execution,
        input.task,
        input.revision,
        check?.journal_sequence ?? 0,
      );
    const session = this.db
      .prepare(
        `SELECT json_extract(payload,'$.cwd') AS cwd FROM events
      WHERE source_id='omp-observed-v1' AND json_extract(payload,'$.execution')=?
      AND json_extract(payload,'$.kind')='observed_session' ORDER BY journal_sequence LIMIT 1`,
      )
      .get(input.execution);
    if (
      typeof check?.scope !== "string" ||
      typeof session?.cwd !== "string" ||
      !turn ||
      !this.ompContinuation.isCurrent(input.task, input.execution) ||
      checkoutCandidate(resolve(session.cwd, check.scope)) !== input.candidate
    )
      throw new Error(
        "Current checked candidate, completed turn and unchanged checkout required",
      );
    return String(turn.event_id);
  }

  approveOmpCandidate(
    input: {
      task: string;
      revision: string;
      candidate: string;
      execution: string;
      checkRef: string;
      evidenceRef: string;
    },
    actor: string,
  ): void {
    this.resolveOmpCandidate(input, actor);
    this.workflow.recordCandidateHumanApproval({ ...input, actor, omp: input });
  }

  acceptOmpCandidate(
    input: {
      task: string;
      revision: string;
      candidate: string;
      execution: string;
      checkRef: string;
      evidenceRef: string;
    },
    actor: string,
  ): void {
    const turn = this.resolveOmpCandidate(input, actor);
    this.workflow.acceptCandidateEvidence({
      task: input.task,
      revision: input.revision,
      candidate: input.candidate,
      actor,
      artifactIdentity: input.candidate,
      execution: input.execution,
      checks: [
        { stage: "turn_ended", evidenceRef: turn },
        { stage: "result_received", evidenceRef: input.evidenceRef },
        {
          stage: "artifact_verified",
          evidenceRef: `artifact:${input.candidate}`,
        },
        { stage: "technical_accepted", evidenceRef: input.checkRef },
        { stage: "human_accepted", evidenceRef: input.evidenceRef },
      ],
    });
  }

  auditQuery(actor: string, input: unknown): unknown {
    return runAuditQuery(this.db, actor, input, (task, revision) => {
      const selected = revision ?? this.workflow.current(task).revision;
      if (
        !this.db
          .prepare(
            "SELECT 1 FROM task_contracts WHERE task_id=? AND revision=?",
          )
          .get(task, selected)
      )
        throw new Error("Task evidence unavailable");
      return {
        ...taskEvidenceDossier(this.db, task, selected, revision !== undefined),
        ...(revision === undefined
          ? { normalizedTaskUsage: this.usage.rebuild().tasks[task] ?? null }
          : {}),
      };
    });
  }

  ompTaskEvidence(task: string, actor: string) {
    const contract = this.workflow.current(task);
    if (!this.db.prepare(taskEvidenceAccessSql).get(task, actor, actor))
      throw new Error("Task evidence authority required");
    const executions = this.ompContinuation.project(task);
    return {
      task,
      revision: contract.revision,
      brief: contract,
      executions,
      dossier: taskEvidenceDossier(this.db, task, contract.revision),
      sources: this.db
        .prepare(
          `SELECT DISTINCT lifetime AS session, connection_epoch AS epoch
        FROM events WHERE source_id='omp-observed-v1' AND json_extract(payload,'$.taskId')=?
        AND json_extract(payload,'$.kind')='observed_session'`,
        )
        .all(task),
      checks: this.db
        .prepare(
          `SELECT event_id AS evidenceRef, json_extract(payload,'$.revision') AS revision,
        json_extract(payload,'$.candidate') AS candidate, json_extract(payload,'$.execution') AS execution
        FROM events WHERE source_id='omp-observed-v1' AND json_extract(payload,'$.taskId')=?
        AND json_extract(payload,'$.candidate') IS NOT NULL ORDER BY journal_sequence`,
        )
        .all(task),
      coverage: executions.some((row) => row.execution) ? "partial" : "unknown",
      usage: this.usage.rebuild().tasks[task] ?? null,
      provenance: this.executionProvenance.project(task),
      decisions: this.db
        .prepare(
          `SELECT revision,state,evidence,created_at FROM task_progress
        WHERE task_id=? AND state IN ('brief_confirmed','revised','human_approval_recorded') ORDER BY sequence`,
        )
        .all(task),
      acceptance: this.db
        .prepare(
          `SELECT revision,candidate,stage,actor,evidence,created_at,invalidated
        FROM task_acceptance WHERE task_id=? ORDER BY sequence`,
        )
        .all(task),
    };
  }

  /** Atomic browser projection; never expose credentials, raw event payloads or provider channels. */
  webSnapshot(): {
    version: number;
    cursor: number;
    tasks: unknown;
    rooms: unknown;
    observations: unknown;
    decisions: unknown;
    details: unknown;
    usage: unknown;
    accountability: unknown;
    coverage: object;
  } {
    this.db.exec("BEGIN");
    try {
      const cursor = this.highWatermark();
      const usage = this.usage.rebuild();
      const tasks = this.db
        .prepare(
          "SELECT id,workflow_id,state,brief_revision,accepting_lead FROM tasks ORDER BY rowid DESC LIMIT 256",
        )
        .all();
      const rooms = this.db
        .prepare(
          `WITH visible_tasks AS (${VISIBLE_TASKS})
          SELECT r.id,r.task_id,r.lifecycle,r.coordinator_id,r.coordinator_generation
          FROM visible_tasks t JOIN rooms r ON r.task_id=t.id ORDER BY t.position DESC`,
        )
        .all();
      const decisions = this.db
        .prepare(
          `SELECT g.id,g.revision,g.task_id,g.resource,g.action,g.candidate,g.plan_revision,g.task_revision,g.issuer,g.expires_at,g.revoked_at,a.actor AS approval_actor,a.expires_at AS approval_expires_at FROM policy_grants g LEFT JOIN policy_approvals a ON a.grant_sequence=g.sequence ORDER BY g.sequence DESC LIMIT 256`,
        )
        .all();
      const contractHistoryOmitted = Boolean(
        this.db
          .prepare(
            `SELECT 1 FROM (
          SELECT ROW_NUMBER() OVER (PARTITION BY t.id ORDER BY
            CASE WHEN c.revision=t.brief_revision THEN 0 ELSE 1 END,
            c.created_at DESC,c.revision DESC) AS position
          FROM (${VISIBLE_TASKS}) t
          JOIN task_contracts c ON c.task_id=t.id
        ) WHERE position>2 LIMIT 1`,
          )
          .get(),
      );
      const details = this.db
        .prepare(
          `WITH visible_tasks AS (${VISIBLE_TASKS}), ranked AS (
          SELECT t.id AS task_id,c.revision,c.contract,c.created_at,
            ROW_NUMBER() OVER (PARTITION BY t.id ORDER BY
              CASE WHEN c.revision=t.brief_revision THEN 0 ELSE 1 END,
              c.created_at DESC,c.revision DESC) AS position
          FROM visible_tasks t JOIN task_contracts c ON c.task_id=t.id
        )
        SELECT task_id,revision,contract,created_at FROM ranked
        WHERE position<=2 ORDER BY task_id,position`,
        )
        .all();
      const progress = this.db
        .prepare(
          `SELECT task_id,revision,state,evidence,created_at
        FROM task_progress ORDER BY sequence DESC LIMIT 256`,
        )
        .all();
      const acknowledgments = this.db
        .prepare(
          `WITH visible_tasks AS (${VISIBLE_TASKS})
          SELECT a.task_id,a.revision,a.actor,a.evidence,a.created_at
          FROM visible_tasks t JOIN task_acknowledgments a ON a.task_id=t.id
          ORDER BY t.position DESC,a.created_at DESC LIMIT 256`,
        )
        .all();
      const acceptance = this.db
        .prepare(
          `SELECT task_id,revision,candidate,stage,actor,evidence,created_at,invalidated
        FROM task_acceptance ORDER BY sequence DESC LIMIT 256`,
        )
        .all();
      const dependencies = this.db
        .prepare(
          `WITH visible_tasks AS (${VISIBLE_TASKS})
          SELECT e.task_id,e.depends_on FROM visible_tasks t JOIN task_edges e ON e.task_id=t.id
          ORDER BY t.position DESC,e.depends_on LIMIT 256`,
        )
        .all();
      const members = this.db
        .prepare(
          `WITH visible_tasks AS (${VISIBLE_TASKS})
          SELECT m.room_id,m.actual_identity,m.role,m.provider_session_id,m.attached_at,m.detached_at
          FROM visible_tasks t JOIN rooms r ON r.task_id=t.id JOIN room_members m ON m.room_id=r.id
          ORDER BY t.position DESC,m.rowid DESC LIMIT 256`,
        )
        .all();
      const gaps = this.canonical.observationGaps().slice(0, 128);
      // Dispatches pin Core and incarnation; observed sessions only report an address and PID.
      const dispatched = this.db
        .prepare(
          `SELECT 'dispatch' AS source,r.task_id,m.role,s.provider,c.external_id AS core,
          t.external_id AS terminal,t.incarnation,NULL AS pid,m.attached_at AS recorded_at,m.detached_at,
          (SELECT a.state FROM command_attempts a JOIN commands x ON x.id=a.command_id
            WHERE a.target_session_id=t.id AND x.room_id=m.room_id ORDER BY a.rowid DESC LIMIT 1) AS attempt_state
          FROM room_members m JOIN rooms r ON r.id=m.room_id
          JOIN provider_sessions s ON s.id=m.provider_session_id
          JOIN terminal_sessions t ON t.id=s.terminal_session_id
          JOIN core_instances c ON c.id=t.core_instance_id
          ORDER BY m.rowid DESC LIMIT 128`,
        )
        .all();
      const observedSessions = this.db
        .prepare(
          `SELECT 'observed session' AS source,json_extract(payload,'$.taskId') AS task_id,NULL AS role,
          'omp' AS provider,NULL AS core,json_extract(payload,'$.terminalId') AS terminal,NULL AS incarnation,
          json_extract(payload,'$.pid') AS pid,observed_at AS recorded_at,NULL AS detached_at,NULL AS attempt_state
          FROM events WHERE aggregate_id>='omp-observed:' AND aggregate_id<'omp-observed;' AND aggregate_sequence=1
          AND json_extract(payload,'$.kind')='observed_session' AND json_extract(payload,'$.terminalId') IS NOT NULL
          ORDER BY journal_sequence DESC LIMIT 128`,
        )
        .all();
      const links = [...dispatched, ...observedSessions];
      const taskIds = (tasks as { id: string }[])
        .slice(0, 64)
        .map((task) => task.id);
      const asOf = new Date().toISOString();
      const accountability = {
        asOf,
        tasks: Object.fromEntries(
          taskIds.map((id) => [
            id,
            {
              time: this.timeHealth.project(id, asOf),
              quality: this.quality.rebuild(id),
              provenance: this.executionProvenance.project(id),
            },
          ]),
        ),
        audits: (
          this.db
            .prepare(
              "SELECT a.case_id,a.task_id FROM audit_records a WHERE a.kind='case' AND NOT EXISTS (SELECT 1 FROM audit_records next WHERE next.supersedes=a.id) ORDER BY a.observed_at DESC LIMIT 128",
            )
            .all() as { case_id: string; task_id: string }[]
        )
          .filter((row) => taskIds.includes(row.task_id))
          .map((row) => ({
            caseId: row.case_id,
            taskId: row.task_id,
            ...this.audit.project(row.case_id),
          })),
        usageFacets: {
          task: this.usageFacet("$.attribution.taskId"),
          execution: this.usageFacet("$.attribution.executionId"),
          provider: this.usageFacet("$.provider"),
          model: this.usageFacet("$.cost.model"),
        },
        usageSamples: (
          this.db
            .prepare(
              `WITH current AS (
            SELECT id,record,recorded_at,
              COALESCE(json_extract(record,'$.attribution.taskId'),'') || char(31) ||
              COALESCE(json_extract(record,'$.attribution.executionId'),'') || char(31) ||
              COALESCE(json_extract(record,'$.cost.model'),'') AS bucket
            FROM usage_samples s WHERE NOT EXISTS
              (SELECT 1 FROM usage_samples next WHERE next.supersedes=s.id)
          ), ranked AS (
            SELECT id,record,recorded_at,
              ROW_NUMBER() OVER (PARTITION BY bucket ORDER BY recorded_at DESC,id DESC) AS turn
            FROM current
          )
          SELECT record FROM ranked ORDER BY turn,recorded_at DESC,id DESC LIMIT ?`,
            )
            .all(USAGE_SAMPLE_LIMIT) as { record: string }[]
        ).map(({ record }) => {
          const sample = JSON.parse(record) as {
            provider: string;
            nativeSession: string;
            sourceSample: string;
            occurredAt?: string;
            observedAt: string;
            coverage: string;
            evidence: string;
            attribution?: { taskId: string; executionId: string };
            cost?: {
              model: string;
              kind: string;
              currency: string;
              amountMicros: number;
            };
          };
          return {
            provider: sample.provider,
            nativeSession: sample.nativeSession,
            sourceSample: sample.sourceSample,
            at: sample.occurredAt ?? sample.observedAt,
            coverage: sample.coverage,
            evidence: sample.evidence,
            task: sample.attribution?.taskId ?? null,
            execution: sample.attribution?.executionId ?? null,
            model: sample.cost?.model ?? null,
            cost: sample.cost ?? null,
          };
        }),
        limits: {
          tasks: (tasks as unknown[]).length > 64,
          audits:
            (
              this.db
                .prepare(
                  "SELECT COUNT(DISTINCT case_id) AS n FROM audit_records WHERE kind='case'",
                )
                .get() as { n: number }
            ).n > 128,
          usageSamples:
            (
              this.db
                .prepare(
                  "SELECT COUNT(*) AS n FROM usage_samples s WHERE NOT EXISTS (SELECT 1 FROM usage_samples next WHERE next.supersedes=s.id)",
                )
                .get() as { n: number }
            ).n > USAGE_SAMPLE_LIMIT,
        },
      };
      const observations = [...this.transports].map((transport) =>
        transport.snapshot(),
      );
      return {
        version: 1,
        cursor,
        tasks: redactValue(tasks),
        rooms: redactValue(rooms),
        observations: redactValue(observations),
        decisions: redactValue(decisions),
        usage,
        accountability: redactValue(accountability),
        details: redactValue({
          contracts: details.map((row) => ({
            ...row,
            contract: row.contract ? JSON.parse(String(row.contract)) : null,
          })),
          progress,
          acknowledgments,
          acceptance,
          dependencies,
          members,
          gaps,
          links,
        }),
        coverage: {
          ...observationCoverage(observations, Date.now()),
          usage: usage.total.samples ? "partial" : "unavailable",
          qualityAudit:
            accountability.audits.length ||
            Object.values(accountability.tasks).some((item) => {
              const { quality, provenance } = item as {
                quality: {
                  observations?: unknown[];
                  findings: unknown[];
                  decisions: unknown[];
                };
                provenance: Record<string, unknown>;
              };
              return Boolean(
                quality.observations?.length ||
                quality.findings.length ||
                quality.decisions.length ||
                [
                  "calls",
                  "attempts",
                  "sources",
                  "exposures",
                  "claims",
                  "compliance",
                  "effectiveness",
                  "interpretations",
                ].some((key) => {
                  const records = provenance[key];
                  return Array.isArray(records) && records.length > 0;
                }),
              );
            })
              ? "partial"
              : "unknown",
          attentionTruncated: tasks.length === 256 || decisions.length === 256,
          truncated:
            [
              tasks,
              rooms,
              decisions,
              progress,
              acknowledgments,
              acceptance,
              dependencies,
              members,
            ].some((rows) => rows.length === 256) ||
            dispatched.length === 128 ||
            observedSessions.length === 128 ||
            contractHistoryOmitted ||
            gaps.length === 128 ||
            accountability.limits.tasks ||
            accountability.limits.audits ||
            accountability.limits.usageSamples,
        },
      };
    } finally {
      this.db.exec("COMMIT");
    }
  }

  /** Deliberately narrow: web approvals must use the durable policy gate. */
  webApprove(
    scope: GrantScope,
    actor: string,
    evidence: string,
    expiresAt: string,
  ): void {
    this.policy.recordApproval(scope, actor, evidence, expiresAt);
  }
  highWatermark(): number {
    return Number(
      this.db
        .prepare("SELECT COALESCE(MAX(journal_sequence),0) AS n FROM events")
        .get()!.n,
    );
  }

  eventsAfter(sequence: number, limit: number): StoredEvent[] {
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      !Number.isSafeInteger(sequence) ||
      sequence < 0
    ) {
      throw new RangeError(
        "Journal pagination requires a nonnegative sequence and positive limit",
      );
    }
    return this.db
      .prepare(
        `SELECT * FROM events WHERE journal_sequence>?
      ORDER BY journal_sequence LIMIT ?`,
      )
      .all(sequence, limit)
      .map((row) => this.readEvent(row));
  }

  private readEvent(r: Record<string, SQLOutputValue>): StoredEvent {
    return {
      journalSequence: Number(r.journal_sequence),
      id: String(r.event_id),
      aggregateId: String(r.aggregate_id),
      aggregateSequence: Number(r.aggregate_sequence),
      sourceId: String(r.source_id),
      sourceSequence:
        r.source_sequence === null ? undefined : Number(r.source_sequence),
      connectionEpoch: String(r.connection_epoch),
      lifetime: String(r.lifetime),
      lifetimeEvidence:
        r.lifetime_evidence === null ? undefined : String(r.lifetime_evidence),
      observedAt: String(r.observed_at),
      occurredAt: r.occurred_at === null ? undefined : String(r.occurred_at),
      correlationId:
        r.correlation_id === null ? undefined : String(r.correlation_id),
      payloadVersion: Number(r.payload_version),
      payload: JSON.parse(String(r.payload)),
    };
  }

  close(): void {
    for (const transport of this.transports) transport.close();
    this.db.close();
  }
}
