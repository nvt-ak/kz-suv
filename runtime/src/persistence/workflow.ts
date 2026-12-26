import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { Policy } from "./policy.js";

const required = (value: string): string => {
  if (!value?.trim()) throw new Error("Nonempty workflow field required");
  return value;
};
const stamp = () => new Date().toISOString();

export function invalidateWorkflow(db: DatabaseSync, task: string): void {
  const affected = db
    .prepare(
      `WITH RECURSIVE edges(task_id,depends_on) AS (
    SELECT task_id,depends_on FROM task_edges UNION
    SELECT child.task_id,parent.task_id FROM room_dependencies d
      JOIN rooms child ON child.id=d.room_id JOIN rooms parent ON parent.id=d.depends_on_room_id
  ), affected(id) AS (SELECT ? UNION
    SELECT e.task_id FROM edges e JOIN affected a ON e.depends_on=a.id) SELECT id FROM affected`,
    )
    .all(task);
  for (const row of affected) {
    db.prepare(
      "UPDATE task_acceptance SET invalidated=1 WHERE task_id=? AND stage IN ('technical_accepted','human_accepted')",
    ).run(row.id!);
    db.prepare(
      "UPDATE rooms SET lifecycle='blocked' WHERE task_id=? AND lifecycle IN ('completed','archived')",
    ).run(row.id!);
    db.prepare(
      "UPDATE tasks SET state='blocked' WHERE id=? AND state IN ('completed','archived')",
    ).run(row.id!);
  }
}

export interface TaskContract {
  task: string;
  workflow: string;
  room: string;
  revision: string;
  objective: string;
  scope: string;
  constraints: string;
  dependencies: readonly string[];
  artifacts: readonly string[];
  acceptance: string;
  completion: string;
  capabilities: readonly string[];
  retryLimit: number;
  author: string;
  source: string;
}
export type Stage =
  | "turn_ended"
  | "result_received"
  | "artifact_verified"
  | "technical_accepted"
  | "human_accepted";
export interface ContextFact {
  source:
    | "intent"
    | "inventory"
    | "execution"
    | "ownership"
    | "capability"
    | "result"
    | "policy";
  key: string;
  value: string;
  task?: string;
  repository?: string;
  observedAt: string;
}

/** Select explicitly scoped facts, newest first; budgets apply to serialized payload. */
export function buildContext(input: {
  task: string;
  repository: string;
  intent: string;
  facts: readonly ContextFact[];
  maxBytes: number;
  maxFacts: number;
}): { intent: string; facts: ContextFact[]; omitted: number } {
  required(input.task);
  required(input.repository);
  required(input.intent);
  if (
    !Number.isSafeInteger(input.maxBytes) ||
    input.maxBytes < 128 ||
    !Number.isSafeInteger(input.maxFacts) ||
    input.maxFacts < 0
  )
    throw new Error("Invalid context bounds");
  const selected: ContextFact[] = [];
  const eligible = input.facts.filter(
    (f) =>
      (f.task === input.task || f.repository === input.repository) &&
      (!f.task || f.task === input.task) &&
      (!f.repository || f.repository === input.repository) &&
      Object.values(f).every((v) => typeof v === "string" && v.length > 0),
  );
  const priority: Record<ContextFact["source"], number> = {
    intent: 0,
    policy: 1,
    ownership: 2,
    capability: 3,
    result: 4,
    execution: 5,
    inventory: 6,
  };
  eligible.sort(
    (a, b) =>
      priority[a.source] - priority[b.source] ||
      b.observedAt.localeCompare(a.observedAt) ||
      a.key.localeCompare(b.key),
  );
  const baseline = JSON.stringify({
    intent: input.intent,
    facts: [],
    omitted: input.facts.length,
  });
  if (Buffer.byteLength(baseline) > input.maxBytes)
    throw new Error("Intent exceeds context budget");
  for (const fact of eligible) {
    if (selected.length === input.maxFacts) break;
    const candidate = [...selected, fact];
    if (
      Buffer.byteLength(
        JSON.stringify({
          intent: input.intent,
          facts: candidate,
          omitted: input.facts.length,
        }),
      ) <= input.maxBytes
    )
      selected.push(fact);
  }
  return {
    intent: input.intent,
    facts: selected,
    omitted: input.facts.length - selected.length,
  };
}

export class WorkflowEngine {
  constructor(
    private readonly db: DatabaseSync,
    private readonly policy: Policy,
  ) {}

  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private validate(contract: TaskContract): void {
    for (const key of [
      "task",
      "workflow",
      "room",
      "revision",
      "objective",
      "scope",
      "constraints",
      "acceptance",
      "completion",
      "author",
      "source",
    ] as const)
      required(contract[key]);
    for (const value of [
      ...contract.dependencies,
      ...contract.artifacts,
      ...contract.capabilities,
    ])
      required(value);
    if (!Number.isSafeInteger(contract.retryLimit) || contract.retryLimit < 0)
      throw new Error("Invalid retry limit");
    if (
      new Set(contract.dependencies).size !== contract.dependencies.length ||
      contract.dependencies.includes(contract.task)
    )
      throw new Error("Invalid dependencies");
  }

  register(contract: TaskContract): void {
    this.validate(contract);
    this.transaction(() => {
      this.db
        .prepare("INSERT OR IGNORE INTO workflows(id,state) VALUES(?,'active')")
        .run(contract.workflow);
      for (const id of contract.dependencies) {
        const row = this.db
          .prepare("SELECT workflow_id FROM tasks WHERE id=?")
          .get(id);
        if (!row || row.workflow_id !== contract.workflow)
          throw new Error(
            "Dependency must be a registered task in the workflow",
          );
      }
      this.db
        .prepare(
          "INSERT INTO tasks(id,workflow_id,state,brief_revision) VALUES(?,?,'created',?)",
        )
        .run(contract.task, contract.workflow, contract.revision);
      this.db
        .prepare(
          "INSERT INTO rooms(id,task_id,lifecycle) VALUES(?,?,'created')",
        )
        .run(contract.room, contract.task);
      this.db
        .prepare(
          "INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)",
        )
        .run(
          contract.task,
          contract.revision,
          JSON.stringify(contract),
          stamp(),
        );
      for (const id of contract.dependencies)
        this.db
          .prepare("INSERT INTO task_edges(task_id,depends_on) VALUES(?,?)")
          .run(contract.task, id);
      this.checkpoint(
        contract.task,
        contract.revision,
        "registered",
        contract.source,
      );
    });
  }

  private checkpoint(
    task: string,
    revision: string,
    state: string,
    evidence: string,
  ): void {
    this.db
      .prepare(
        "INSERT INTO task_progress(task_id,revision,state,evidence,created_at) VALUES(?,?,?,?,?)",
      )
      .run(task, revision, state, evidence, stamp());
  }

  revise(
    task: string,
    revision: string,
    contract: TaskContract,
    reason: string,
    authority: string,
    evidenceRef?: string,
  ): void {
    required(reason);
    required(authority);
    if (evidenceRef !== undefined) required(evidenceRef);
    if (contract.task !== task || contract.revision !== revision)
      throw new Error("Revision identity mismatch");
    this.validate(contract);
    this.transaction(() => {
      const current = this.current(task);
      if (current.revision === revision)
        throw new Error("Revision must change");
      if (
        contract.workflow !== current.workflow ||
        contract.room !== current.room ||
        contract.author !== current.author
      )
        throw new Error("Revision cannot change task identity or author");
      if (contract.dependencies.join("\0") !== current.dependencies.join("\0"))
        throw new Error("Dependencies require new DAG registration");
      invalidateWorkflow(this.db, task);
      this.db
        .prepare("UPDATE tasks SET brief_revision=? WHERE id=?")
        .run(revision, task);
      this.db
        .prepare(
          "INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)",
        )
        .run(task, revision, JSON.stringify(contract), stamp());
      this.checkpoint(
        task,
        revision,
        "revised",
        JSON.stringify({ reason, authority, ...(evidenceRef ? { evidenceRef } : {}) }),
      );
    });
  }

  current(task: string): TaskContract {
    const row = this.db
      .prepare(
        `SELECT c.contract FROM task_contracts c JOIN tasks t ON t.id=c.task_id
      AND t.brief_revision=c.revision WHERE c.task_id=?`,
      )
      .get(task);
    if (!row) throw new Error("Unknown workflow task");
    return JSON.parse(String(row.contract)) as TaskContract;
  }

  /** Record an authenticated web Human approval scoped to the current review plan. */
  recordCandidateHumanApproval(input: {
    task: string;
    revision: string;
    candidate: string;
    actor: string;
    evidenceRef: string;
    omp?: { execution: string; checkRef: string };
  }): void {
    required(input.task);
    required(input.revision);
    required(input.candidate);
    required(input.actor);
    required(input.evidenceRef);
    this.transaction(() => {
      const current = this.current(input.task);
      if (current.revision !== input.revision) throw new Error("Stale approval revision");
      if (input.omp && !this.policy.currentPlan(input.task, input.revision)) {
        if (current.author !== input.actor || !/^human-(confirm|correction):/.test(current.source))
          throw new Error("Confirmed standalone OMP brief required");
        const prior = this.db.prepare("SELECT source FROM policy_plans WHERE task_id=? ORDER BY sequence DESC LIMIT 1").get(input.task);
        if (prior && prior.source !== "standalone OMP") throw new Error("Explicit review plan required");
        if (prior) this.db.prepare(`INSERT INTO approvals VALUES(?,?,?,?,?,?,?,NULL)`).run(
          randomUUID(), input.task, input.actor, "review.plan.change", input.candidate, input.revision, stamp());
        this.policy.recordPlan({ taskId: input.task, revision: input.revision, candidate: input.candidate,
          author: current.author, source: "standalone OMP", reason: "Operator review of standalone OMP result",
          authorityEvidence: input.actor, obligations: [] });
      }
      const planSequence = this.policy.currentPlanSequence(input.task, input.revision, input.candidate);
      if (planSequence === undefined) throw new Error("Current candidate review plan required for Human approval");
      const scope = JSON.stringify([input.candidate, planSequence, input.omp?.execution, input.omp?.checkRef]);
      this.db.prepare("INSERT INTO approvals(id,task_id,actor_identity,action,scope,revision,granted_at,revoked_at) VALUES(?,?,?,?,?,?,?,NULL)").run(
        input.evidenceRef, input.task, input.actor, "task.accept", input.omp ? scope : `${input.candidate}:${planSequence}`, input.revision, stamp(),
      );
      this.checkpoint(input.task, input.revision, "human_approval_recorded", JSON.stringify({ candidate: input.candidate, planSequence, evidenceRef: input.evidenceRef }));
    });
  }

  /** Record the audited OMP verification chain against an immutable candidate artifact. */
  acceptCandidateEvidence(input: {
    task: string;
    revision: string;
    candidate: string;
    artifactIdentity: string;
    actor: string;
    checks: ReadonlyArray<{ stage: Stage; evidenceRef: string }>;
    execution?: string;
  }): void {
    required(input.task);
    required(input.revision);
    required(input.candidate);
    required(input.artifactIdentity);
    required(input.actor);
    const stages: Stage[] = ["turn_ended", "result_received", "artifact_verified", "technical_accepted", "human_accepted"];
    if (input.checks.length !== stages.length || input.checks.some((check, index) => check.stage !== stages[index]))
      throw new Error("Complete ordered candidate verification chain required");
    for (const check of input.checks) required(check.evidenceRef);
    const artifactCheck = input.checks.find((check) => check.stage === "artifact_verified");
    if (!artifactCheck || !/^artifact:(?:sha256:)?[a-f0-9]{64}$/i.test(artifactCheck.evidenceRef))
      throw new Error("Artifact verification requires immutable SHA-256 evidence reference");
    if (input.artifactIdentity.toLowerCase() !== `sha256:${artifactCheck.evidenceRef.replace(/^artifact:(?:sha256:)?/i, "").toLowerCase()}`)
      throw new Error("Artifact identity does not match verification evidence");

    this.transaction(() => {
      const current = this.current(input.task);
      if (current.revision !== input.revision) throw new Error("Stale acceptance revision");
      const plan = this.policy.currentPlan(input.task, input.revision);
      if (plan?.candidate !== input.candidate) throw new Error("Candidate/review plan mismatch");
      if (!plan || (plan.acceptingLead ? plan.acceptingLead !== input.actor : input.actor !== current.author) || !this.policy.reviewsPassed(input.task, input.revision, input.candidate))
        throw new Error("Required review or accepting Lead missing");
      const planSequence = this.policy.currentPlanSequence(input.task, input.revision, input.candidate);
      const scope = input.execution ? JSON.stringify([input.candidate, planSequence, input.execution, input.checks[3]!.evidenceRef]) : `${input.candidate}:${planSequence}`;
      const approval = this.db.prepare(`SELECT id FROM approvals WHERE task_id=? AND actor_identity=? AND action='task.accept' AND scope=? AND revision=? AND revoked_at IS NULL ORDER BY granted_at DESC LIMIT 1`).get(input.task, input.actor, scope, input.revision);
      if (!approval) throw new Error("Authenticated Human acceptance approval required");
      for (const check of input.checks) {
        const evidenceRef = input.execution && check.stage === "human_accepted" ? approval.id : check.evidenceRef;
        const evidence = JSON.stringify({ artifactIdentity: input.artifactIdentity, evidenceRef });
        this.db.prepare("INSERT INTO task_acceptance(task_id,revision,candidate,stage,actor,evidence,created_at,plan_sequence) VALUES(?,?,?,?,?,?,?,?)").run(input.task, input.revision, input.candidate, check.stage, input.actor, evidence, stamp(), planSequence ?? null);
        this.checkpoint(input.task, input.revision, check.stage, evidence);
      }
    });
  }

  hasAcknowledgment(task: string, revision: string, actor: string): boolean {
    return !!this.db
      .prepare("SELECT 1 FROM task_acknowledgments WHERE task_id=? AND revision=? AND actor=?")
      .get(task, revision, actor);
  }

  acknowledge(
    task: string,
    revision: string,
    actor: string,
    evidence: string,
  ): void {
    required(actor);
    required(evidence);
    if (this.current(task).revision !== revision)
      throw new Error("Stale acknowledgment");
    this.db
      .prepare(
        "INSERT INTO task_acknowledgments(task_id,revision,actor,evidence,created_at) VALUES(?,?,?,?,?)",
      )
      .run(task, revision, actor, evidence, stamp());
  }

  ready(task: string, actor: string, capabilities: readonly string[]): boolean {
    const c = this.current(task);
    const ack = this.db
      .prepare(
        "SELECT 1 FROM task_acknowledgments WHERE task_id=? AND revision=? AND actor=?",
      )
      .get(task, c.revision, actor);
    const deps = this.db
      .prepare(
        `SELECT 1 FROM task_edges e WHERE e.task_id=? AND NOT EXISTS
      (SELECT 1 FROM task_acceptance a JOIN tasks t ON t.id=a.task_id AND t.brief_revision=a.revision
       JOIN policy_plans p ON p.task_id=t.id AND p.revision=t.brief_revision AND p.candidate=a.candidate
       AND p.sequence=(SELECT max(sequence) FROM policy_plans WHERE task_id=t.id)
       WHERE a.task_id=e.depends_on AND a.stage='technical_accepted' AND a.plan_sequence=p.sequence AND a.invalidated=0) LIMIT 1`,
      )
      .get(task);
    return (
      !!ack &&
      !deps &&
      c.capabilities.every((cap) => capabilities.includes(cap)) &&
      !!this.policy.currentPlan(c.task, c.revision)
    );
  }

  record(
    task: string,
    revision: string,
    stage: Stage,
    actor: string,
    evidence: string,
    candidate: string,
  ): void {
    required(actor);
    required(evidence);
    required(candidate);
    const c = this.current(task);
    if (c.revision !== revision) throw new Error("Stale acceptance revision");
    const plan = this.policy.currentPlan(task, revision);
    if (plan?.candidate !== candidate)
      throw new Error("Candidate/review plan mismatch");
    const planSequence = this.policy.currentPlanSequence(
      task,
      revision,
      candidate,
    );
    if (stage === "technical_accepted") {
      if (
        !plan ||
        (plan.acceptingLead
          ? plan.acceptingLead !== actor
          : actor !== c.author) ||
        !this.policy.reviewsPassed(task, revision, candidate)
      )
        throw new Error("Required review or accepting Lead missing");
    }
    if (stage === "human_accepted") {
      const approval = this.db
        .prepare(
          `SELECT 1 FROM approvals WHERE task_id=? AND actor_identity=?
        AND action='task.accept' AND scope=? AND revision=? AND revoked_at IS NULL`,
        )
        .get(task, actor, candidate, revision);
      if (!approval)
        throw new Error("Authenticated Human acceptance approval required");
    }
    const prior: Partial<Record<Stage, Stage>> = {
      result_received: "turn_ended",
      artifact_verified: "result_received",
      technical_accepted: "artifact_verified",
      human_accepted: "technical_accepted",
    };
    this.transaction(() => {
      const currentPlan = this.policy.currentPlan(task, revision);
      if (
        currentPlan?.candidate !== candidate ||
        this.policy.currentPlanSequence(task, revision, candidate) !==
          planSequence
      )
        throw new Error("Review plan changed during acceptance");
      if (
        stage === "technical_accepted" &&
        !this.policy.reviewsPassed(task, revision, candidate)
      )
        throw new Error("Review verdict changed during acceptance");
      const previous = prior[stage];
      if (
        stage === "technical_accepted" &&
        this.db
          .prepare(
            `SELECT 1 FROM task_edges e WHERE e.task_id=? AND NOT EXISTS
        (SELECT 1 FROM task_acceptance a JOIN tasks t ON t.id=a.task_id AND t.brief_revision=a.revision
         JOIN policy_plans p ON p.task_id=t.id AND p.revision=t.brief_revision AND p.candidate=a.candidate
         AND p.sequence=(SELECT max(sequence) FROM policy_plans WHERE task_id=t.id)
         WHERE a.task_id=e.depends_on AND a.stage='technical_accepted' AND a.plan_sequence=p.sequence AND a.invalidated=0) LIMIT 1`,
          )
          .get(task)
      )
        throw new Error("Dependencies unaccepted");
      if (
        previous &&
        !this.db
          .prepare(
            "SELECT 1 FROM task_acceptance WHERE task_id=? AND revision=? AND candidate=? AND stage=? AND plan_sequence IS ? AND invalidated=0",
          )
          .get(task, revision, candidate, previous, planSequence ?? null)
      )
        throw new Error(`Missing ${previous} evidence`);
      this.db
        .prepare(
          "INSERT INTO task_acceptance(task_id,revision,candidate,stage,actor,evidence,created_at,plan_sequence) VALUES(?,?,?,?,?,?,?,?)",
        )
        .run(
          task,
          revision,
          candidate,
          stage,
          actor,
          evidence,
          stamp(),
          planSequence ?? null,
        );
      this.checkpoint(task, revision, stage, evidence);
    });
  }

  retry(
    task: string,
    revision: string,
    commandId: string,
    evidence: string,
  ): number {
    required(evidence);
    return this.transaction(() => {
      const c = this.current(task);
      if (c.revision !== revision)
        throw new Error("Stale work cannot be retried");
      const command = this.db
        .prepare(
          `SELECT c.state,r.delivery,r.execution FROM commands c
        JOIN command_records r ON r.command_id=c.id WHERE c.id=? AND c.room_id=?
        AND json_extract(r.contract,'$[11]')=? AND json_extract(r.contract,'$[10]')=?`,
        )
        .get(commandId, c.room, revision, task);
      if (
        !command ||
        command.state !== "failed" ||
        command.delivery === "uncertain" ||
        command.execution !== "failed"
      )
        throw new Error("Only verified failed commands may be retried");
      if (
        this.db
          .prepare("SELECT 1 FROM workflow_retries WHERE command_id=?")
          .get(commandId)
      )
        throw new Error("Failed command retry already consumed");
      const count = Number(
        this.db
          .prepare(
            "SELECT count(*) AS count FROM task_progress WHERE task_id=? AND revision=? AND state='retry_authorized'",
          )
          .get(task, revision)!.count,
      );
      if (count >= c.retryLimit) throw new Error("Retry budget exhausted");
      if (
        this.db
          .prepare(
            `SELECT 1 FROM commands c LEFT JOIN command_records r ON r.command_id=c.id
        WHERE c.room_id=? AND (c.state NOT IN ('completed','failed') OR r.delivery='uncertain') LIMIT 1`,
          )
          .get(c.room)
      )
        throw new Error("Unresolved execution prevents retry");
      this.db
        .prepare(
          "INSERT INTO workflow_retries(command_id,task_id,revision) VALUES(?,?,?)",
        )
        .run(commandId, task, revision);
      this.checkpoint(
        task,
        revision,
        "retry_authorized",
        `${commandId}: ${evidence}`,
      );
      return count + 1;
    });
  }

  adjudicate(
    task: string,
    revision: string,
    actor: string,
    decision: string,
    evidence: string,
  ): void {
    required(actor);
    required(decision);
    required(evidence);
    this.transaction(() => {
      const c = this.current(task);
      const plan = this.policy.currentPlan(task, revision);
      if (
        c.revision !== revision ||
        !plan?.acceptingLead ||
        plan.acceptingLead !== actor
      )
        throw new Error("Named accepting Lead required for adjudication");
      // Audit the decision without manufacturing a Peer pass or erasing dissent.
      this.checkpoint(
        task,
        revision,
        "adjudication",
        JSON.stringify({ actor, decision, evidence }),
      );
    });
  }

  status(task: string): {
    revision: string;
    stages: Stage[];
    blockers: string[];
  } {
    const c = this.current(task);
    const plan = this.policy.currentPlan(task, c.revision);
    const planSequence = plan
      ? this.policy.currentPlanSequence(task, c.revision, plan.candidate)
      : undefined;
    const rows = this.db
      .prepare(
        "SELECT stage FROM task_acceptance WHERE task_id=? AND revision=? AND plan_sequence IS ? AND invalidated=0 ORDER BY sequence",
      )
      .all(task, c.revision, planSequence ?? null);
    const blockers: string[] = [];
    if (!plan) blockers.push("review plan missing");
    if (
      this.db
        .prepare(
          `SELECT 1 FROM task_edges e WHERE e.task_id=? AND NOT EXISTS
      (SELECT 1 FROM task_acceptance a JOIN tasks t ON t.id=a.task_id AND t.brief_revision=a.revision
       JOIN policy_plans p ON p.task_id=t.id AND p.revision=t.brief_revision AND p.candidate=a.candidate
       AND p.sequence=(SELECT max(sequence) FROM policy_plans WHERE task_id=t.id)
       WHERE a.task_id=e.depends_on AND a.stage='technical_accepted' AND a.plan_sequence=p.sequence AND a.invalidated=0) LIMIT 1`,
        )
        .get(task)
    )
      blockers.push("dependencies unaccepted");
    return {
      revision: c.revision,
      stages: rows.map((r) => String(r.stage) as Stage),
      blockers,
    };
  }
}

export const WORKFLOW_ENGINE_SCHEMA = `
CREATE TABLE workflow_retries (command_id TEXT PRIMARY KEY REFERENCES commands(id), task_id TEXT NOT NULL REFERENCES tasks(id), revision TEXT NOT NULL) STRICT;
CREATE TABLE task_contracts (task_id TEXT NOT NULL REFERENCES tasks(id), revision TEXT NOT NULL,
 contract TEXT NOT NULL CHECK(json_valid(contract)), created_at TEXT NOT NULL, PRIMARY KEY(task_id,revision)) STRICT;
CREATE TABLE task_edges (task_id TEXT NOT NULL REFERENCES tasks(id), depends_on TEXT NOT NULL REFERENCES tasks(id),
 PRIMARY KEY(task_id,depends_on), CHECK(task_id<>depends_on)) STRICT;
CREATE TABLE task_progress (sequence INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES tasks(id),
 revision TEXT NOT NULL, state TEXT NOT NULL, evidence TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE TABLE task_acknowledgments (task_id TEXT NOT NULL, revision TEXT NOT NULL, actor TEXT NOT NULL,
 evidence TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(task_id,revision,actor),
 FOREIGN KEY(task_id,revision) REFERENCES task_contracts(task_id,revision)) STRICT;
CREATE TABLE task_acceptance (sequence INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL,
 revision TEXT NOT NULL, candidate TEXT NOT NULL, stage TEXT NOT NULL CHECK(stage IN
 ('turn_ended','result_received','artifact_verified','technical_accepted','human_accepted')),
 actor TEXT NOT NULL, evidence TEXT NOT NULL, created_at TEXT NOT NULL,
 plan_sequence INTEGER REFERENCES policy_plans(sequence),
 invalidated INTEGER NOT NULL DEFAULT 0 CHECK(invalidated IN(0,1)),
 FOREIGN KEY(task_id,revision) REFERENCES task_contracts(task_id,revision)) STRICT;
CREATE UNIQUE INDEX one_active_task_stage ON task_acceptance(task_id,revision,candidate,stage) WHERE invalidated=0;
`;
