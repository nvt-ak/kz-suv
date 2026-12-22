import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  Gateway,
  OPERATOR_CREDENTIAL_FILE,
  readLocalToken,
} from "../src/ipc/gateway.js";
import { LocalClient } from "../src/ipc/client.js";
import { limitsSchema, type Envelope } from "../src/ipc/protocol.js";
import { Journal } from "../src/persistence/journal.js";
import { coordinator } from "./coordinator-fixture.js";
import type { DispatchFence } from "../src/persistence/ownership.js";
import type { CommandContract } from "../src/persistence/commands.js";
import type { GrantScope } from "../src/persistence/policy.js";
import {
  activate,
  command,
  expiresAt,
  recordAuthority,
  register,
  sendContract,
} from "./policy-fixture.js";

let dir: string, file: string, journal: Journal, fence: DispatchFence;
const reconcileEvidence = "prior native writer stopped and worktree verified";
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz13-"));
  file = path.join(dir, "db");
  journal = new Journal({ file, busyTimeoutMs: 10 });
  register(file);
  fence = activate(journal, file);
});
afterEach(() => {
  journal.close();
  rmSync(dir, { recursive: true, force: true });
});

function scopeOf(c: CommandContract): GrantScope {
  return {
    id: c.authorization,
    revision: c.authorityRevision,
    taskId: c.taskId,
    resource: c.resource,
    action: c.action,
    candidate: c.candidate,
    planRevision: c.planRevision,
  };
}
function admit(c: CommandContract = command) {
  const { event, snapshot, attempt } = sendContract(c);
  return journal.admitAttempt(event, snapshot, attempt, fence);
}

it("T32: requires both reserved approval and independent candidate reviews", () => {
  const c = { ...command, action: "external.publish" } as const;
  const grant = recordAuthority(journal, c, [
    { id: "peer", role: "peer", independent: true, actions: [c.action] },
    { id: "accept", role: "lead", independent: true, actions: [c.action] },
  ]);
  journal.commands.prepare(c);
  const review = (
    obligation: string,
    actor: string,
    verdict: "pass" | "fail" = "pass",
  ) =>
    journal.policy.recordReview(
      c.taskId,
      c.planRevision,
      c.candidate,
      obligation,
      actor,
      verdict,
      "verified candidate evidence",
    );
  expect(() => review("peer", "author")).toThrow(/independence/);
  expect(() => review("peer", "lead")).toThrow(/independence/);
  expect(() => review("accept", "peer")).toThrow(/role/);
  review("peer", "peer");
  review("accept", "lead");
  expect(() => admit(c)).toThrow(/Human approval/);
  expect(() =>
    journal.policy.recordApproval(
      grant,
      "lead",
      "peer pass is not approval",
      expiresAt,
    ),
  ).toThrow(/Human/);
  review("peer", "peer", "fail");
  journal.policy.recordApproval(
    grant,
    "human",
    "reserved action approved",
    expiresAt,
  );
  expect(() => admit(c)).toThrow(/Required peer review/);
  review("peer", "peer");
  const write = admit(c);
  review("accept", "lead", "fail");
  let writes = 0;
  expect(() =>
    write(() => {
      writes++;
    }),
  ).toThrow(/Required lead review/);
  expect(writes).toBe(0);
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    expect(
      reader
        .prepare(
          "SELECT boundary,allowed FROM policy_decisions ORDER BY sequence",
        )
        .all(),
    ).toEqual([
      { boundary: "admission", allowed: 0 },
      { boundary: "admission", allowed: 0 },
      { boundary: "admission", allowed: 1 },
      { boundary: "final", allowed: 0 },
    ]);
  } finally {
    reader.close();
  }
});

it("T32: binds grants to action, task revision, resource, candidate and current plan", () => {
  const grant = recordAuthority(journal);
  for (const mismatch of [
    { action: "external.merge" },
    { resource: "different" },
    { candidate: "different" },
    { planRevision: "different" },
    { revision: "different" },
    { authorityRevision: "different" },
    { runEvidence: "other run" },
  ] as const)
    expect(() => journal.commands.prepare({ ...command, ...mismatch })).toThrow(
      /grant scope/,
    );
  journal.commands.prepare(command);
  journal.policy.recordGrant({ ...grant, revision: "g2" });
  expect(() => admit()).toThrow(/not current/);
  const next = {
    ...command,
    id: "next",
    idempotencyKey: "next",
    authorityRevision: "g2",
  };
  journal.commands.prepare(next);
  const write = admit(next);
  journal.policy.recordPlan({
    taskId: command.taskId,
    revision: "plan2",
    candidate: "new candidate",
    author: "author",
    source: "project",
    reason: "candidate replaced",
    authorityEvidence: "Lead plan revision",
    obligations: [],
  });
  expect(() =>
    write(() => {
      throw new Error("write was not authorized");
    }),
  ).toThrow(/not current/);
});

it("T34: cancels queued commands and rejects new admission without affecting an independent scope", () => {
  const grant = recordAuthority(journal);
  const independent = {
    ...command,
    id: "other",
    idempotencyKey: "other",
    authorization: "other",
    resource: "independent",
  };
  journal.policy.recordGrant({
    ...grant,
    id: independent.authorization,
    resource: independent.resource,
  });
  journal.commands.prepare(command);
  journal.commands.prepare(independent);
  journal.policy.stop(grant, "human", "stop requested");
  expect(() => admit()).toThrow(/revoked/);
  expect(journal.eventsAfter(0, 10)).toEqual([]);
  let writes = 0;
  admit(independent)(() => {
    writes++;
  });
  expect(writes).toBe(1);
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    expect(
      reader
        .prepare("SELECT state FROM policy_commands WHERE command_id=?")
        .get(command.id)?.state,
    ).toBe("cancelled");
  } finally {
    reader.close();
  }
});

it("T34: marker commit → revocation → final send records known-unsent across reopen", () => {
  const grant = recordAuthority(journal);
  journal.commands.prepare(command);
  const write = admit();
  const second = new Journal({ file, busyTimeoutMs: 10 });
  try {
    second.policy.stop(grant, "human", "stop after admission");
  } finally {
    second.close();
  }
  const attemptId = sendContract().attempt.id;
  expect(
    journal.policy.stopStatus(scopeOf(command), "human")?.unresolvedAttempts,
  ).toEqual([{ id: attemptId, commandId: command.id, state: "unresolved" }]);
  let writes = 0;
  expect(() =>
    write(() => {
      writes++;
    }),
  ).toThrow(/revoked/);
  expect(() =>
    write(() => {
      writes++;
    }),
  ).toThrow(/no resend/);
  expect(writes).toBe(0);
  journal.close();
  journal = new Journal({ file, busyTimeoutMs: 10 });
  expect(journal.recoverAttempts()).toBe(0);
  expect(
    journal.policy.stopStatus(scopeOf(command), "human")?.unresolvedAttempts,
  ).toEqual([]);
  expect(() =>
    journal.commands.reconcile({
      id: "ack",
      attemptId,
      delivery: "acknowledged",
      evidence: "contradiction",
      observedAt: "now",
    }),
  ).toThrow(/Known-unsent/);
});

it("T34: final write starts first and a subsequent revocation preserves outcome evidence", () => {
  const grant = recordAuthority(journal);
  journal.commands.prepare(command);
  let writes = 0;
  admit()(() => {
    writes++;
  });
  journal.policy.stop(grant, "human", "stop after write");
  expect(writes).toBe(1);
  expect(journal.commands.state(command.id)).toEqual({
    delivery: "submitted",
    execution: "unknown",
  });
  const attemptId = sendContract().attempt.id;
  expect(
    journal.policy.stopStatus(scopeOf(command), "human")?.unresolvedAttempts[0]
      ?.id,
  ).toBe(attemptId);
  journal.commands.reconcile({
    id: "ack",
    attemptId,
    delivery: "acknowledged",
    evidence: "verified target response",
    observedAt: "now",
  });
  expect(journal.commands.state(command.id)).toEqual({
    delivery: "acknowledged",
    execution: "unknown",
  });
  expect(
    journal.policy.stopStatus(scopeOf(command), "human")?.unresolvedAttempts,
  ).toEqual([]);
});

it("T34: abandoned marker then restart and revocation stays uncertain, never known-unsent or resendable", () => {
  const grant = recordAuthority(journal);
  journal.commands.prepare(command);
  admit(); // Lose the process-local capability at the committed marker, without invoking it.
  journal.ownership.releaseDaemon(fence.daemon);
  journal.close();
  journal = new Journal({ file, busyTimeoutMs: 10 });
  expect(journal.recoverAttempts()).toBe(1);
  journal.policy.stop(grant, "human", "stop after restart");
  const daemon = journal.ownership.acquireDaemon("reopened");
  journal.ownership.enableDispatch(daemon, "unresolved attempt quarantined");
  expect(() => coordinator(journal, file, daemon, command.roomId, "new", {
    generation: fence.generation,
    evidence: "previous coordinator gone",
  })).toThrow(/Unresolved command attempts/);
  expect(journal.commands.state(command.id)).toEqual({
    delivery: "uncertain",
    execution: "unknown",
  });
  expect(
    journal.policy.stopStatus(scopeOf(command), "human")?.unresolvedAttempts[0]
      ?.state,
  ).toBe("uncertain");
});

it("T34: stop COMMIT failure fences admitted and queued writes across connections and reopen", () => {
  const grant = recordAuthority(journal);
  journal.commands.prepare(command);
  const write = admit();
  const queued = { ...command, id: "queued", idempotencyKey: "queued" };
  journal.commands.prepare(queued);
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE reject_stop(id TEXT REFERENCES commands(id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TRIGGER stop_commit_failure AFTER INSERT ON policy_stops BEGIN INSERT INTO reject_stop VALUES ('missing'); END;`);
  db.close();
  const second = new Journal({ file, busyTimeoutMs: 10 });
  try {
    expect(() =>
      second.policy.stop(grant, "human", "persisted stop fails"),
    ).toThrow(/FOREIGN KEY/);
  } finally {
    second.close();
  }
  expect(journal.policy.stopStatus(scopeOf(command), "human")).toBeNull();
  let writes = 0;
  expect(() =>
    write(() => {
      writes++;
    }),
  ).toThrow(/dispatch fenced/);
  expect(writes).toBe(0);
  journal.close();
  journal = new Journal({ file, busyTimeoutMs: 10 });
  expect(() => admit(queued)).toThrow(/dispatch fenced/);
});

it("T35: disconnected/reconnected worker stays pending; overlapping writer handoff and resume require evidence", () => {
  const grant = recordAuthority(journal);
  journal.commands.prepare(command);
  let db = new DatabaseSync(file);
  db.exec(`INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token,owner_identity)
    VALUES('prior','worktree','room','write','unknown_writer',1,'previous');`);
  db.close();
  journal.policy.stop(grant, "human", "worker currently disconnected");
  journal.close();
  journal = new Journal({ file, busyTimeoutMs: 10 });
  const scope = scopeOf(command);
  expect(journal.policy.stopStatus(scope, "human")).toMatchObject({
    stop_requested: expect.any(String),
    dispatch_fenced: expect.any(String),
    workers: [{ terminal: grant.terminal, worker_confirmed_stopped: null }],
  });
  expect(() =>
    journal.ownership.reassignResource(fence, command.resource, "replacement", {
      generation: 1,
      evidence: "reconnected",
    }),
  ).toThrow(/stop pending/);
  const fresh = {
    ...grant,
    revision: "g2",
    runEvidence: "fresh verified run",
    activationEvidence: "new operative scope acknowledged",
  };
  journal.policy.recordGrant(fresh);
  const next = {
    ...command,
    id: "next",
    idempotencyKey: "next",
    authorityRevision: "g2",
    runEvidence: fresh.runEvidence,
  };
  journal.commands.prepare(next);
  expect(() => admit(next)).toThrow(/Stop pending/);
  expect(() =>
    journal.policy.confirmWorkerStopped(
      scope,
      { ...grant, incarnation: "reconnected-other" },
      {
        kind: "verified_stopped",
        source: "test observation",
        evidence: "wrong incarnation",
      },
    ),
  ).toThrow(/No matching/);
  journal.policy.confirmWorkerStopped(scope, grant, {
    kind: "verified_stopped",
    source: "trusted runtime observation",
    evidence: "original run exited",
  });
  expect(
    journal.policy.stopStatus(scope, "human")?.workers[0]
      ?.worker_confirmed_stopped,
  ).toEqual(expect.any(String));
  expect(() =>
    journal.ownership.reconcileResume(
      fresh,
      fence,
      reconcileEvidence,
      "new run acknowledgment",
    ),
  ).toThrow(/unreconciled writer/);
  journal.ownership.reassignResource(fence, command.resource, "replacement", {
    generation: 1,
    evidence: reconcileEvidence,
  });
  expect(() => admit(next)).toThrow(/acknowledgment/);
  journal.ownership.reconcileResume(
    fresh,
    fence,
    reconcileEvidence,
    "verified new operative acknowledgment",
  );
  expect(() => admit()).toThrow(/revoked/);
  let writes = 0;
  admit(next)(() => {
    writes++;
  });
  expect(writes).toBe(1);
  journal.policy.stop(fresh, "human", "second stop applies to the new run");
  expect(
    journal.policy
      .stopStatus(scopeOf(next), "human")
      ?.workers.map((w) => w.runEvidence),
  ).toEqual([fresh.runEvidence]);
});

it("T34: IPC stop derives the Human principal from a separate credential and binds the exact grant scope", async () => {
  const socket = path.join(dir, "daemon.sock");
  const password = randomBytes(32).toString("hex");
  writeFileSync(
    path.join(dir, OPERATOR_CREDENTIAL_FILE),
    JSON.stringify({ principal: "human", token: password }),
    { mode: 0o600 },
  );
  const provisioned: string[] = [];
  const gateway = new Gateway(socket, journal, limitsSchema.parse({}), async (_payload, principal) => {
    provisioned.push(principal);
    return { status: "submitted" };
  });
  recordAuthority(journal);
  journal.commands.prepare(command);
  const finalize = admit();
  await gateway.start();
  const request = { scope: scopeOf(command), reason: "operator stopped" };
  const requestMessages: Envelope[] = [];
  const resultMessages: Envelope[] = [];
  const local = new LocalClient(socket, "human", (message) => {
    requestMessages.push(message);
  });
  const operator = new LocalClient(socket, "not-the-issuer", (message) => {
    resultMessages.push(message);
  });
  try {
    await expect(
      local.open({ operatorToken: readLocalToken(gateway.tokenFile) }),
    ).rejects.toThrow(/AUTH_FAILED/);
    await local.open();
    let correlation = local.send("policy.stop", request);
    await expect
      .poll(
        () =>
          requestMessages.find((m) => m.correlationId === correlation)?.payload,
      )
      .toEqual({ code: "FORBIDDEN_FAMILY" });
    expect(journal.policy.stopStatus(request.scope, "human")).toBeNull();
    await operator.open({ operatorToken: password });
    await local.open();
    const denied = local.send("task.provision", {});
    await expect.poll(() => requestMessages.find(m => m.correlationId === denied)?.payload).toEqual({ code: "PERMISSION_DENIED" });
    expect(provisioned).toEqual([]);
    const submitted = operator.send("task.provision", {});
    await expect.poll(() => resultMessages.find(m => m.correlationId === submitted)?.payload).toEqual({ status: "submitted" });
    expect(provisioned).toEqual(["human"]);
    correlation = operator.send("policy.stop", {
      ...request,
      scope: { ...request.scope, candidate: "wrong" },
    });
    await expect
      .poll(
        () =>
          resultMessages.find((m) => m.correlationId === correlation)?.payload,
      )
      .toEqual({ code: "POLICY_REQUEST_REFUSED" });
    operator.close();
    await operator.open({ operatorToken: password });
    correlation = operator.send("policy.stop", request);
    await expect
      .poll(
        () =>
          resultMessages.find((m) => m.correlationId === correlation)?.payload,
      )
      .toMatchObject({
        scope: request.scope,
        stop_requested: expect.any(String),
        dispatch_fenced: expect.any(String),
        workers: [{ worker_confirmed_stopped: null }],
        unresolvedAttempts: [{ commandId: command.id }],
      });
    let writes = 0;
    expect(() =>
      finalize(() => {
        writes++;
      }),
    ).toThrow(/revoked/);
    expect(writes).toBe(0);
    correlation = operator.send("policy.stop.query", { scope: request.scope });
    await expect
      .poll(
        () =>
          resultMessages.find((m) => m.correlationId === correlation)?.payload,
      )
      .toMatchObject({ scope: request.scope, unresolvedAttempts: [] });
  } finally {
    local.close();
    operator.close();
    await gateway.close();
  }
});
