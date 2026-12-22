import {
  closeSync,
  fsyncSync,
  lstatSync,
  openSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { CommandContract } from "./commands.js";
import type { DispatchFence } from "./ownership.js";
import { invalidateWorkflow } from "./workflow.js";

export const ACTIONS = [
  "task.dispatch",
  "task.dispatch.read",
  "task.dispatch.docs",
  "pane.adopt",
  "resource.destroy",
  "resource.overwrite",
  "config.change",
  "external.publish",
  "external.merge",
  "worker.interrupt",
] as const;
export type Action = (typeof ACTIONS)[number];
const reserved: Record<Action, boolean> = {
  "task.dispatch": false,
  "task.dispatch.read": false,
  "task.dispatch.docs": false,
  "pane.adopt": false,
  "resource.destroy": true,
  "resource.overwrite": true,
  "config.change": true,
  "external.publish": true,
  "external.merge": true,
  "worker.interrupt": true,
};

export interface GrantScope {
  id: string;
  revision: string;
  taskId: string;
  resource: string;
  action: Action;
  candidate: string;
  planRevision: string;
}
export interface Grant extends GrantScope {
  taskRevision: string;
  terminal: string;
  incarnation: string;
  runEvidence: string;
  activationEvidence: string;
  capabilityEvidence: string;
  issuer: string;
  evidence: string;
  expiresAt: string;
}
export interface ReviewPlan {
  taskId: string;
  revision: string;
  candidate: string;
  author: string;
  acceptingLead?: string;
  source: string;
  reason: string;
  authorityEvidence: string;
  obligations: readonly {
    id: string;
    role: "peer" | "lead";
    independent: boolean;
    actions: readonly Action[];
  }[];
}
export interface WorkerIdentity {
  terminal: string;
  incarnation: string;
  runEvidence: string;
}
export type Decision =
  | { allowed: true; reason: string }
  | { allowed: false; reason: string };
type Row = Record<string, SQLOutputValue>;
const now = () => new Date().toISOString();
const failedInProcess = new Set<string>();
const volatileFences = new Set<string>();

function text(...values: unknown[]): void {
  if (values.some((value) => typeof value !== "string" || !value.trim()))
    throw new Error("Incomplete policy evidence");
}
function expiry(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now())
    throw new Error("Invalid policy validity");
  return new Date(timestamp).toISOString();
}

/** Trusted runtime entry points. The gateway exposes stop/inspection only, not evidence issuance. */
export class Policy {
  private readonly failureFile: string;
  constructor(
    private readonly db: DatabaseSync,
    file: string,
  ) {
    this.failureFile = `${file}.policy-fenced`;
  }

  private transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private plan(taskId: string): Row | undefined {
    return this.db
      .prepare(
        "SELECT * FROM policy_plans WHERE task_id=? ORDER BY sequence DESC LIMIT 1",
      )
      .get(taskId);
  }

  currentPlanSequence(
    taskId: string,
    revision: string,
    candidate: string,
  ): number | undefined {
    const row = this.plan(taskId);
    return row?.revision === revision && row.candidate === candidate
      ? Number(row.sequence)
      : undefined;
  }

  currentPlan(taskId: string, revision: string): ReviewPlan | undefined {
    const row = this.plan(taskId);
    if (!row || row.revision !== revision) return;
    return {
      taskId,
      revision,
      candidate: String(row.candidate),
      author: String(row.author),
      ...(row.accepting_lead
        ? { acceptingLead: String(row.accepting_lead) }
        : {}),
      source: String(row.source),
      reason: String(row.reason),
      authorityEvidence: String(row.authority_evidence),
      obligations: JSON.parse(
        String(row.required_reviews),
      ) as ReviewPlan["obligations"],
    };
  }

  reviewsPassed(taskId: string, revision: string, candidate: string): boolean {
    const row = this.plan(taskId);
    if (!row || row.revision !== revision || row.candidate !== candidate)
      return false;
    return (
      JSON.parse(String(row.required_reviews)) as ReviewPlan["obligations"]
    ).every(
      (o) =>
        this.db
          .prepare(
            "SELECT verdict FROM policy_reviews WHERE plan_sequence=? AND obligation=? ORDER BY sequence DESC LIMIT 1",
          )
          .get(row.sequence!, o.id)?.verdict === "pass",
    );
  }

  recordPlan(plan: ReviewPlan): void {
    text(
      plan.taskId,
      plan.revision,
      plan.candidate,
      plan.author,
      plan.source,
      plan.reason,
      plan.authorityEvidence,
    );
    if (plan.acceptingLead !== undefined) text(plan.acceptingLead);
    const taskAuthor = this.db
      .prepare(
        "SELECT json_extract(contract,'$.author') AS author FROM task_contracts WHERE task_id=? AND revision=?",
      )
      .get(plan.taskId, plan.revision);
    if (
      this.db
        .prepare("SELECT 1 FROM task_contracts WHERE task_id=?")
        .get(plan.taskId) &&
      (!taskAuthor ||
        this.db
          .prepare("SELECT brief_revision FROM tasks WHERE id=?")
          .get(plan.taskId)?.brief_revision !== plan.revision)
    )
      throw new Error("Review plan requires operative contract revision");
    if (taskAuthor && taskAuthor.author !== plan.author)
      throw new Error("Review plan author mismatch");
    const prior = this.plan(plan.taskId);
    if (prior && prior.revision === plan.revision)
      throw new Error("Review plan changes require a new revision");
    if (prior && taskAuthor) {
      const approval = this.db
        .prepare(
          `SELECT 1 FROM approvals WHERE task_id=? AND action='review.plan.change'
        AND scope=? AND revision=? AND revoked_at IS NULL AND actor_identity=?`,
        )
        .get(
          plan.taskId,
          plan.candidate,
          plan.revision,
          plan.authorityEvidence,
        );
      if (!approval)
        throw new Error("Review plan change requires recorded authority");
    }
    const ids = new Set<string>();
    for (const obligation of plan.obligations) {
      text(obligation.id);
      if (
        ids.has(obligation.id) ||
        !obligation.actions.length ||
        obligation.actions.some((a) => !ACTIONS.includes(a)) ||
        !["peer", "lead"].includes(obligation.role) ||
        typeof obligation.independent !== "boolean" ||
        (obligation.role === "peer" && !obligation.independent) ||
        (obligation.role === "lead" &&
          (!plan.acceptingLead ||
            (obligation.independent && plan.author === plan.acceptingLead)))
      )
        throw new Error("Unresolved review obligation");
      ids.add(obligation.id);
    }
    this.db
      .prepare(
        `INSERT INTO policy_plans(task_id,revision,candidate,author,accepting_lead,source,reason,authority_evidence,required_reviews)
      VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        plan.taskId,
        plan.revision,
        plan.candidate,
        plan.author,
        plan.acceptingLead ?? null,
        plan.source,
        plan.reason,
        plan.authorityEvidence,
        JSON.stringify(plan.obligations),
      );
  }

  recordReview(
    taskId: string,
    revision: string,
    candidate: string,
    obligationId: string,
    actor: string,
    verdict: "pass" | "fail",
    evidence: string,
  ): void {
    text(actor, evidence);
    this.transaction(() => {
      const plan = this.plan(taskId);
      if (!plan || plan.revision !== revision || plan.candidate !== candidate)
        throw new Error("Stale review plan/candidate");
      const obligation = (
        JSON.parse(String(plan.required_reviews)) as ReviewPlan["obligations"]
      ).find((o) => o.id === obligationId);
      if (
        !obligation ||
        (obligation.independent && actor === plan.author) ||
        (obligation.role === "peer" && actor === plan.accepting_lead) ||
        (obligation.role === "lead" && actor !== plan.accepting_lead)
      )
        throw new Error("Reviewer independence or role mismatch");
      this.db
        .prepare(
          `INSERT INTO policy_reviews(plan_sequence,obligation,reviewer,verdict,evidence,recorded_at)
        VALUES(?,?,?,?,?,?)`,
        )
        .run(plan.sequence!, obligationId, actor, verdict, evidence, now());
      if (verdict === "fail") {
        invalidateWorkflow(this.db, taskId);
      }
    });
  }

  private matchingGrant(scope: GrantScope): Row | undefined {
    return this.db
      .prepare(
        `SELECT * FROM policy_grants WHERE id=? AND revision=? AND task_id=? AND resource=?
      AND action=? AND candidate=? AND plan_revision=?`,
      )
      .get(
        scope.id,
        scope.revision,
        scope.taskId,
        scope.resource,
        scope.action,
        scope.candidate,
        scope.planRevision,
      );
  }

  /** Read-only activation boundary; never admits a command or resumes a stopped scope. */
  assertOmpActivation(
    scope: GrantScope,
    revision: string,
    terminal: string,
    incarnation: string,
    runEvidence: string,
  ): void {
    this.assertHealthy();
    const grant = this.matchingGrant(scope);
    const plan = this.plan(scope.taskId);
    if (
      scope.action !== "pane.adopt" ||
      !grant ||
      grant.revoked_at !== null ||
      grant.task_revision !== revision ||
      grant.terminal !== terminal ||
      grant.incarnation !== incarnation ||
      grant.run_evidence !== runEvidence ||
      String(grant.expires_at) <= now() ||
      plan?.revision !== scope.planRevision ||
      plan.candidate !== scope.candidate ||
      this.latestStop(scope.taskId, scope.resource) ||
      this.hasPendingStop(scope.resource) ||
      this.db
        .prepare(
          "SELECT max(sequence) AS sequence FROM policy_grants WHERE id=?",
        )
        .get(scope.id)?.sequence !== grant.sequence ||
      !this.db
        .prepare("SELECT 1 FROM tasks WHERE id=? AND brief_revision=?")
        .get(scope.taskId, revision)
    ) {
      throw new Error("OMP activation grant is not current for this target");
    }
  }

  recordGrant(grant: Grant): void {
    text(
      grant.id,
      grant.revision,
      grant.taskId,
      grant.resource,
      grant.candidate,
      grant.planRevision,
      grant.taskRevision,
      grant.terminal,
      grant.incarnation,
      grant.runEvidence,
      grant.activationEvidence,
      grant.capabilityEvidence,
      grant.issuer,
      grant.evidence,
    );
    if (!ACTIONS.includes(grant.action))
      throw new Error("Unknown policy action");
    const until = expiry(grant.expiresAt);
    this.transaction(() => {
      const plan = this.plan(grant.taskId);
      if (
        !plan ||
        plan.revision !== grant.planRevision ||
        plan.candidate !== grant.candidate
      )
        throw new Error("Current review plan required");
      if (
        !this.db
          .prepare("SELECT 1 FROM tasks WHERE id=? AND brief_revision=?")
          .get(grant.taskId, grant.taskRevision) ||
        !this.db
          .prepare(
            "SELECT 1 FROM terminal_sessions WHERE id=? AND incarnation=?",
          )
          .get(grant.terminal, grant.incarnation)
      )
        throw new Error("Grant target/task revision mismatch");
      const prior = this.db
        .prepare(
          "SELECT task_id,resource,action FROM policy_grants WHERE id=? LIMIT 1",
        )
        .get(grant.id);
      if (
        prior &&
        (prior.task_id !== grant.taskId ||
          prior.resource !== grant.resource ||
          prior.action !== grant.action)
      )
        throw new Error("Grant identity scope mismatch");
      this.db
        .prepare(
          `INSERT INTO policy_grants(id,revision,task_id,resource,action,candidate,plan_revision,
        task_revision,activation_evidence,capability_evidence,terminal,incarnation,run_evidence,issuer,evidence,expires_at,recorded_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          grant.id,
          grant.revision,
          grant.taskId,
          grant.resource,
          grant.action,
          grant.candidate,
          grant.planRevision,
          grant.taskRevision,
          grant.activationEvidence,
          grant.capabilityEvidence,
          grant.terminal,
          grant.incarnation,
          grant.runEvidence,
          grant.issuer,
          grant.evidence,
          until,
          now(),
        );
    });
  }

  recordApproval(
    scope: GrantScope,
    actor: string,
    evidence: string,
    expiresAt: string,
  ): void {
    text(actor, evidence);
    const until = expiry(expiresAt);
    this.transaction(() => {
      const grant = this.matchingGrant(scope);
      if (!grant || grant.revoked_at !== null || actor !== grant.issuer)
        throw new Error("Approval requires the issuing Human's authority");
      this.db
        .prepare("INSERT INTO policy_approvals VALUES(?,?,?,?,?)")
        .run(grant.sequence!, actor, evidence, until, now());
    });
  }

  /** Called in the command preparation transaction. Queuing is not admission or approval. */
  queue(command: CommandContract): void {
    const grant = this.matchingGrant({
      id: command.authorization,
      revision: command.authorityRevision,
      taskId: command.taskId,
      resource: command.resource,
      action: command.action,
      candidate: command.candidate,
      planRevision: command.planRevision,
    });
    if (
      !grant ||
      grant.task_revision !== command.revision ||
      grant.terminal !== command.terminalId ||
      grant.incarnation !== command.incarnation ||
      grant.run_evidence !== command.runEvidence
    )
      throw new Error("Command grant scope mismatch");
    const stop = this.latestStop(command.taskId, command.resource);
    this.db
      .prepare("INSERT INTO policy_commands VALUES(?,?,?)")
      .run(
        command.id,
        grant.sequence!,
        grant.revoked_at !== null ||
          (stop && Number(grant.sequence) <= Number(stop.cutoff))
          ? "cancelled"
          : "queued",
      );
  }

  private latestStop(taskId: string, resource: string): Row | undefined {
    return this.db
      .prepare(
        `SELECT s.* FROM policy_stops s JOIN policy_grants g ON g.sequence=s.grant_sequence
      WHERE g.task_id=? AND g.resource=? ORDER BY s.sequence DESC LIMIT 1`,
      )
      .get(taskId, resource);
  }

  private assertHealthy(): void {
    const message =
      "Stop persistence failed; dispatch fenced pending reconciliation";
    if (failedInProcess.has(this.failureFile)) throw new Error(message);
    try {
      lstatSync(this.failureFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw new Error(message, { cause: error });
    }
    throw new Error(message);
  }

  private denial(
    commandId: string,
    fence: DispatchFence,
    expected: "queued" | "admitted",
    at: string,
  ): string | undefined {
    try {
      this.assertHealthy();
    } catch (error) {
      return (error as Error).message;
    }
    const row = this.db
      .prepare(
        `SELECT g.*,p.state,t.brief_revision FROM policy_commands p
      JOIN policy_grants g ON g.sequence=p.grant_sequence JOIN tasks t ON t.id=g.task_id WHERE p.command_id=?`,
      )
      .get(commandId);
    if (!row) return "Missing policy command authority";
    const latest = this.db
      .prepare("SELECT max(sequence) AS sequence FROM policy_grants WHERE id=?")
      .get(row.id!);
    if (row.revoked_at !== null || row.state === "cancelled")
      return "Command authority revoked";
    if (
      row.state !== expected ||
      latest?.sequence !== row.sequence ||
      row.brief_revision !== row.task_revision ||
      String(row.expires_at) <= at
    )
      return "Command authority is not current";
    const stop = this.latestStop(String(row.task_id), String(row.resource));
    if (
      (!stop || Number(row.sequence) > Number(stop.cutoff)) &&
      this.hasPendingStop(String(row.resource))
    )
      return "Stop pending: worker disposition unknown";
    if (stop) {
      if (Number(row.sequence) <= Number(stop.cutoff))
        return "Command authority revoked by scope stop";
      if (
        !this.db
          .prepare(
            `SELECT 1 FROM policy_resumptions WHERE stop_sequence=? AND grant_sequence=? AND room=?
          AND coordinator_generation=? AND daemon_generation=?`,
          )
          .get(
            stop.grant_sequence!,
            row.sequence!,
            fence.room,
            fence.generation,
            fence.daemon.generation,
          )
      )
        return "Fresh authority requires ownership reconciliation and acknowledgment";
    }
    if (
      this.db
        .prepare(
          `SELECT 1 FROM resource_ownership WHERE resource_key=? AND mode='write'
        AND (state IN('unknown_writer','quarantined') OR (state='held' AND (room_id<>? OR
          (owner_identity IS NOT ? AND NOT EXISTS (SELECT 1 FROM resource_bindings b WHERE b.ownership_id=resource_ownership.id
            AND b.coordinator_generation=?)))))`,
        )
        .get(row.resource!, fence.room, fence.coordinator, fence.generation)
    )
      return "Resource has an unreconciled writer";
    const plan = this.plan(String(row.task_id));
    if (
      !plan ||
      plan.revision !== row.plan_revision ||
      plan.candidate !== row.candidate
    )
      return "Command review plan/candidate is not current";
    if (reserved[row.action as Action]) {
      const approval = this.db
        .prepare("SELECT * FROM policy_approvals WHERE grant_sequence=?")
        .get(row.sequence!);
      if (
        !approval ||
        approval.actor !== row.issuer ||
        String(approval.expires_at) <= at
      )
        return "Reserved action requires current Human approval";
    }
    for (const obligation of JSON.parse(
      String(plan.required_reviews),
    ) as ReviewPlan["obligations"]) {
      if (!obligation.actions.includes(row.action as Action)) continue;
      const review = this.db
        .prepare(
          `SELECT verdict FROM policy_reviews WHERE plan_sequence=? AND obligation=? ORDER BY sequence DESC LIMIT 1`,
        )
        .get(plan.sequence!, obligation.id);
      if (review?.verdict !== "pass")
        return `Required ${obligation.role} review not passed: ${obligation.id}`;
    }
  }

  decision(
    commandId: string,
    fence: DispatchFence,
    expected: "queued" | "admitted",
  ): Decision {
    const at = now();
    const denied = this.denial(commandId, fence, expected, at);
    this.db
      .prepare(
        "INSERT INTO policy_decisions(command_id,boundary,allowed,reason,recorded_at) VALUES(?,?,?,?,?)",
      )
      .run(
        commandId,
        expected === "queued" ? "admission" : "final",
        denied ? 0 : 1,
        denied ?? "policy checks passed",
        at,
      );
    return denied
      ? { allowed: false, reason: denied }
      : { allowed: true, reason: "policy checks passed" };
  }

  admit(commandId: string): void {
    this.db
      .prepare("UPDATE policy_commands SET state='admitted' WHERE command_id=?")
      .run(commandId);
  }

  writeStarted(commandId: string): void {
    this.db
      .prepare(
        "UPDATE policy_commands SET state='write_started' WHERE command_id=?",
      )
      .run(commandId);
  }

  knownUnsent(attemptId: string, commandId: string, reason: string): void {
    this.db
      .prepare("INSERT INTO policy_unsent VALUES(?,?,?)")
      .run(attemptId, reason, now());
    this.db
      .prepare("UPDATE command_attempts SET state='resolved' WHERE id=?")
      .run(attemptId);
    this.db
      .prepare(
        "UPDATE policy_commands SET state='cancelled' WHERE command_id=?",
      )
      .run(commandId);
  }

  /** A storage error must not silently restore authority. Preserve a separate fail-closed latch. */
  private latchFailure(): void {
    failedInProcess.add(this.failureFile);
    try {
      const fd = openSync(this.failureFile, "wx", 0o600);
      try {
        writeFileSync(
          fd,
          "Stop persistence failed; reconcile authority before enabling dispatch.\n",
        );
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      const dir = openSync(dirname(this.failureFile), "r");
      try {
        fsyncSync(dir);
      } finally {
        closeSync(dir);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        volatileFences.add(this.failureFile);
        throw error;
      }
    }
  }

  /** If neither store recorded the stop, leave the daemon ownership recovery barrier in place. */
  assertSafeOwnerRelease(): void {
    if (volatileFences.has(this.failureFile))
      throw new Error(
        "Stop fence not durable; prior daemon ownership requires reconciliation",
      );
  }

  /** Called only with the server-authenticated operator principal. Revokes the exact current grant
   * and invalidates earlier authority over that task/resource, without issuing an interrupt. */
  stop(scope: GrantScope, actor: string, evidence: string): void {
    text(actor, evidence);
    let transaction = false;
    let authorized = true;
    try {
      // The gateway already authenticated the operator; only explicit scope denial bypasses the failure latch.
      const grant = this.matchingGrant(scope);
      if (!grant || grant.issuer !== actor) {
        authorized = false;
        throw new Error("Stop authority or scope mismatch");
      }
      this.db.exec("BEGIN IMMEDIATE");
      transaction = true;
      if (
        !this.db
          .prepare("SELECT 1 FROM policy_stops WHERE grant_sequence=?")
          .get(grant.sequence!)
      ) {
        if (
          this.db
            .prepare(
              `SELECT 1 FROM policy_grants WHERE task_id=? AND resource=? AND revoked_at IS NULL AND issuer<>? LIMIT 1`,
            )
            .get(scope.taskId, scope.resource, actor)
        ) {
          authorized = false;
          throw new Error("Stop does not authorize another issuer's scope");
        }
        const latest = this.db
          .prepare(
            "SELECT max(sequence) AS sequence FROM policy_grants WHERE id=?",
          )
          .get(scope.id);
        if (latest?.sequence !== grant.sequence) {
          authorized = false;
          throw new Error("Stop requires the current grant revision");
        }
        const cutoff = this.db
          .prepare(
            "SELECT max(sequence) AS sequence FROM policy_grants WHERE task_id=? AND resource=?",
          )
          .get(scope.taskId, scope.resource)!.sequence!;
        const at = now();
        this.db
          .prepare(
            `INSERT INTO policy_stops(grant_sequence,cutoff,actor,evidence,stop_requested,dispatch_fenced)
          VALUES(?,?,?,?,?,?)`,
          )
          .run(grant.sequence!, cutoff, actor, evidence, at, at);
        this.db
          .prepare(
            `INSERT INTO policy_stop_workers(stop_sequence,terminal,incarnation,run_evidence)
          SELECT DISTINCT ?,terminal,incarnation,run_evidence FROM policy_grants
          WHERE task_id=? AND resource=? AND sequence<=? AND revoked_at IS NULL`,
          )
          .run(grant.sequence!, scope.taskId, scope.resource, cutoff);
        this.db
          .prepare(
            `UPDATE policy_grants SET revoked_at=? WHERE task_id=? AND resource=? AND sequence<=? AND revoked_at IS NULL`,
          )
          .run(at, scope.taskId, scope.resource, cutoff);
        this.db
          .prepare(
            `UPDATE policy_commands SET state='cancelled' WHERE state='queued' AND grant_sequence IN
          (SELECT sequence FROM policy_grants WHERE task_id=? AND resource=? AND sequence<=?)`,
          )
          .run(scope.taskId, scope.resource, cutoff);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      try {
        if (authorized) this.latchFailure();
      } finally {
        if (transaction) this.db.exec("ROLLBACK");
      }
      throw error;
    }
  }

  stopStatus(scope: GrantScope, actor: string) {
    const grant = this.matchingGrant(scope);
    if (!grant || grant.issuer !== actor)
      throw new Error("Stop authority or scope mismatch");
    const stop = this.db
      .prepare("SELECT * FROM policy_stops WHERE grant_sequence=?")
      .get(grant.sequence!);
    if (!stop) return null;
    const workers = this.db
      .prepare(
        `SELECT terminal,incarnation,run_evidence AS runEvidence,
      confirmed_at AS worker_confirmed_stopped,evidence AS stopEvidence
      FROM policy_stop_workers WHERE stop_sequence=? ORDER BY terminal,incarnation,run_evidence`,
      )
      .all(grant.sequence!);
    const unresolvedAttempts = this.db
      .prepare(
        `SELECT a.id,a.command_id AS commandId,a.state FROM command_attempts a
      JOIN policy_commands p ON p.command_id=a.command_id JOIN policy_grants g ON g.sequence=p.grant_sequence
      WHERE g.task_id=? AND g.resource=? AND g.sequence<=? AND a.state IN('unresolved','uncertain') ORDER BY a.id`,
      )
      .all(scope.taskId, scope.resource, stop.cutoff!);
    return {
      scope,
      stop_requested: stop.stop_requested,
      dispatch_fenced: stop.dispatch_fenced,
      workers,
      unresolvedAttempts,
    };
  }

  /** Only verified provider/run disposition, not a receipt, disconnect or reconnect, is evidence. */
  confirmWorkerStopped(
    scope: GrantScope,
    worker: WorkerIdentity,
    observation: { kind: "verified_stopped"; source: string; evidence: string },
  ): void {
    text(observation.source, observation.evidence);
    if (observation.kind !== "verified_stopped")
      throw new Error("Verified worker stop evidence required");
    const grant = this.matchingGrant(scope);
    const result =
      grant &&
      this.db
        .prepare(
          `UPDATE policy_stop_workers SET confirmed_at=?,evidence=? WHERE stop_sequence=?
      AND terminal=? AND incarnation=? AND run_evidence=? AND confirmed_at IS NULL`,
        )
        .run(
          now(),
          JSON.stringify(observation),
          grant.sequence!,
          worker.terminal,
          worker.incarnation,
          worker.runEvidence,
        );
    if (!result?.changes) throw new Error("No matching pending worker stop");
  }

  private hasPendingStop(resource: string): boolean {
    return !!this.db
      .prepare(
        `SELECT 1 FROM policy_stop_workers w JOIN policy_grants g ON g.sequence=w.stop_sequence
        WHERE g.resource=? AND w.confirmed_at IS NULL LIMIT 1`,
      )
      .get(resource);
  }

  assertResourceReassignable(resource: string, priorRoom: string): void {
    this.assertHealthy();
    if (this.hasPendingStop(resource))
      throw new Error("Resource stop pending; prior writer unknown");
    if (
      this.db
        .prepare(
          `SELECT 1 FROM command_attempts a JOIN commands c ON c.id=a.command_id
        LEFT JOIN policy_commands p ON p.command_id=c.id LEFT JOIN policy_grants g ON g.sequence=p.grant_sequence
        LEFT JOIN command_records cr ON cr.command_id=c.id
        WHERE (a.state IN('unresolved','uncertain') OR (cr.delivery='uncertain' AND cr.execution NOT IN('completed','failed')))
          AND (g.resource=? OR (g.sequence IS NULL AND c.room_id=?)) LIMIT 1`,
        )
        .get(resource, priorRoom)
    )
      throw new Error("Resource has unresolved writer attempts");
  }

  /** Called under the journal writer reservation after verifying the current ownership fence. */
  reconcileResume(
    scope: GrantScope,
    fence: DispatchFence,
    reconciliation: string,
    acknowledgment: string,
  ): void {
    text(reconciliation, acknowledgment);
    const grant = this.matchingGrant(scope);
    const stop = this.latestStop(scope.taskId, scope.resource);
    const latest = this.db
      .prepare("SELECT max(sequence) AS sequence FROM policy_grants WHERE id=?")
      .get(scope.id);
    if (
      !grant ||
      !stop ||
      grant.revoked_at !== null ||
      latest?.sequence !== grant.sequence ||
      String(grant.expires_at) <= now() ||
      Number(grant.sequence) <= Number(stop.cutoff) ||
      !this.db
        .prepare("SELECT 1 FROM rooms WHERE id=? AND task_id=?")
        .get(fence.room, scope.taskId)
    )
      throw new Error("Fresh scoped grant required");
    this.assertResourceReassignable(scope.resource, fence.room);
    if (
      this.db
        .prepare(
          `SELECT 1 FROM resource_ownership WHERE resource_key=? AND mode='write'
        AND (state IN('unknown_writer','quarantined') OR (state='held' AND (room_id<>? OR
          (owner_identity IS NOT ? AND NOT EXISTS (SELECT 1 FROM resource_bindings b WHERE b.ownership_id=resource_ownership.id
            AND b.coordinator_generation=?)))))`,
        )
        .get(scope.resource, fence.room, fence.coordinator, fence.generation)
    )
      throw new Error("Resource has an unreconciled writer");
    this.db
      .prepare("INSERT INTO policy_resumptions VALUES(?,?,?,?,?,?,?,?)")
      .run(
        stop.grant_sequence!,
        grant.sequence!,
        fence.room,
        fence.generation,
        fence.daemon.generation,
        reconciliation,
        acknowledgment,
        now(),
      );
  }
}
