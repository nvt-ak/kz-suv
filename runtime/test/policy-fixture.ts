import { DatabaseSync } from "node:sqlite";
import { coordinator } from "./coordinator-fixture.js";
import {
  payloadHash,
  type CommandContract,
} from "../src/persistence/commands.js";
import type { Journal, Observation } from "../src/persistence/journal.js";
import type { Grant, ReviewPlan } from "../src/persistence/policy.js";

export const expiresAt = "2099-01-01T00:00:00Z";
export const command: CommandContract = {
  id: "command",
  roomId: "room",
  idempotencyKey: "key",
  machineId: "machine",
  coreId: "core",
  terminalId: "terminal",
  incarnation: "incarnation",
  provider: "omp",
  runEvidence: "verified run",
  workflowId: "workflow",
  taskId: "task",
  revision: "r1",
  authorization: "grant",
  authorityRevision: "g1",
  resource: "worktree",
  action: "pane.adopt",
  candidate: "candidate",
  planRevision: "plan1",
  payloadHash: payloadHash(Buffer.from("hello")),
};

export function register(file: string, c = command): void {
  const db = new DatabaseSync(file);
  try {
    db.prepare("INSERT INTO machines VALUES(?,?)").run(
      c.machineId,
      c.machineId,
    );
    db.prepare(
      "INSERT INTO core_instances(id,machine_id,external_id) VALUES(?,?,?)",
    ).run(c.coreId, c.machineId, c.coreId);
    db.prepare(
      "INSERT INTO terminal_sessions(id,core_instance_id,external_id,incarnation) VALUES(?,?,?,?)",
    ).run(c.terminalId, c.coreId, c.terminalId, c.incarnation);
    db.prepare("INSERT INTO workflows(id,state) VALUES(?,'active')").run(
      c.workflowId,
    );
    db.prepare(
      "INSERT INTO tasks(id,workflow_id,state,brief_revision) VALUES(?,?,'active',?)",
    ).run(c.taskId, c.workflowId, c.revision);
    db.prepare(
      "INSERT INTO rooms(id,task_id,lifecycle) VALUES(?,?,'active')",
    ).run(c.roomId, c.taskId);
  } finally {
    db.close();
  }
}

export function recordAuthority(
  journal: Journal,
  c = command,
  obligations: ReviewPlan["obligations"] = [],
  issuer = "human",
): Grant {
  journal.policy.recordPlan({
    taskId: c.taskId,
    revision: c.planRevision,
    candidate: c.candidate,
    author: "author",
    acceptingLead: "lead",
    source: "project review requirements",
    reason: "initial plan",
    authorityEvidence: "authorized Lead plan",
    obligations,
  });
  const grant: Grant = {
    id: c.authorization,
    revision: c.authorityRevision,
    taskId: c.taskId,
    resource: c.resource,
    action: c.action,
    candidate: c.candidate,
    planRevision: c.planRevision,
    taskRevision: c.revision,
    terminal: c.terminalId,
    incarnation: c.incarnation,
    runEvidence: c.runEvidence,
    activationEvidence: "run acknowledged task r1",
    capabilityEvidence: "verified test callback capability",
    issuer,
    evidence: "test grant",
    expiresAt,
  };
  journal.policy.recordGrant(grant);
  return grant;
}

export function activate(
  journal: Journal,
  file: string,
  room = command.roomId,
) {
  const daemon = journal.ownership.acquireDaemon("daemon");
  journal.ownership.enableDispatch(daemon, "verified reconciliation");
  return coordinator(journal, file, daemon, room, "coordinator");
}

export function sendContract(c = command) {
  const event: Observation = {
    id: `${c.id}-marker`,
    aggregateId: c.id,
    aggregateSequence: 1,
    sourceId: "ledger",
    connectionEpoch: "local",
    lifetime: "daemon",
    observedAt: "2026-12-19T00:00:00Z",
    payloadVersion: 1,
    payload: {},
  };
  return {
    event,
    snapshot: { version: 1, state: {} },
    attempt: {
      id: `${c.id}-attempt`,
      commandId: c.id,
      targetSessionId: c.terminalId,
      targetIncarnation: c.incarnation,
      runEvidence: c.runEvidence,
      payloadHash: c.payloadHash,
    },
  };
}
