import { spawn } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { APP_SCHEMA } from "../src/observation/herdr.js";
import * as processObservation from "../src/observation/process.js";
import type { ProcessIdentity } from "../src/lifecycle/identity.js";
import { Journal } from "../src/persistence/journal.js";
import { coordinator } from "./coordinator-fixture.js";
import {
  activate,
  command,
  recordAuthority,
  register,
  sendContract,
} from "./policy-fixture.js";

let dir: string, file: string, j: Journal;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz-recovery-"));
  file = path.join(dir, "journal.db");
  j = new Journal({ file, busyTimeoutMs: 100 });
  register(file);
  recordAuthority(j);
});
afterEach(() => {
  j.close();
  rmSync(dir, { recursive: true, force: true });
});

const checkpoint = {
  id: "checkpoint",
  taskRevision: command.revision,
  workflowRevision: null,
  candidate: command.candidate,
  planRevision: command.planRevision,
  context: { reference: "brief/r1", nextStep: "wait for acceptance" },
};

it("T03: observes an explicit local process exit without inferring completion or replacement", async () => {
  const child = spawn(process.execPath, ["-e", "process.stdin.resume()"], {
    stdio: ["pipe", "ignore", "ignore"],
  });
  const exited = once(child, "exit");
  let before: ProcessIdentity;
  try {
    await once(child, "spawn");
    const observed = processObservation.readLocalProcess(child.pid!);
    if (observed.kind !== "observed")
      throw new Error("Expected local process observation");
    before = observed.identity;
    expect(processObservation.verifyLocalProcess(before)).toMatchObject({
      state: "healthy",
      continuity: "matching-pid-start",
      confidence: "limited",
    });
    expect(
      processObservation.verifyLocalProcess({
        ...before,
        startedAt: "different start",
      }),
    ).toMatchObject({ continuity: "different-process" });
  } finally {
    child.stdin?.end();
    await exited;
  }
  expect(processObservation.verifyLocalProcess(before)).toMatchObject({
    state: "degraded",
    continuity: "not-found",
  });
  const f = activate(j, file);
  j.recovery.save(f, checkpoint);
  expect(j.recovery.restore(f.room)).toMatchObject({
    taskState: "active",
    createReplacement: false,
  });
});

it("T07/T16: restores checkpoint and uncertainty across reopen; replay cannot send a second command", () => {
  const f = activate(j, file);
  const trigger = {
    taskId: command.taskId,
    revision: command.revision,
    kind: "start",
    cause: "run-42",
  };
  const { event, snapshot, attempt } = sendContract();
  let writes = 0;
  j.commands.trigger(trigger, command);
  j.commitAttempt(event, snapshot, attempt, f, () => {
    writes++;
  });
  j.recovery.save(f, checkpoint);
  const db = new DatabaseSync(file);
  try {
    db.exec(`INSERT INTO provider_sessions (id,terminal_session_id,provider,native_id,machine_id,identity_evidence)
      VALUES('session','terminal','omp','native-session','machine','recorded run provenance');
      INSERT INTO room_members VALUES('member','room','session','worker','writer','2026-12-19',NULL);
      INSERT INTO agent_executions VALUES('active-execution','session','native-execution','2026-12-19',NULL,'working');
      INSERT INTO agent_executions VALUES('historical-execution','session','ended','2026-12-19','2026-12-19','finished');`);
  } finally {
    db.close();
  }
  j.close();
  j = new Journal({ file, busyTimeoutMs: 100 });
  const daemon = j.ownership.acquireDaemon("reopened", {
    generation: f.daemon.generation,
    evidence: "prior test owner closed",
  });
  j.recoverAttempts();
  j.ownership.enableDispatch(daemon, "test journal reconciled");
  expect(() => j.ownership.assertDispatch({ ...f, daemon })).toThrow(
    /stale.*coordinator/i,
  );
  expect(() => coordinator(j, file, daemon, f.room, "next", {
    generation: f.generation,
    evidence: "prior coordinator disconnected",
  })).toThrow(/Unresolved command attempts/);
  expect(j.recovery.restore(f.room)).toMatchObject({
    checkpoint,
    checkpointCurrent: true,
    taskState: "active",
    coordinator: { id: f.coordinator, generation: f.generation },
    executions: [
      {
        id: "active-execution",
        nativeExecution: "native-execution",
        state: "working",
      },
    ],
    transport: null,
    uncertain: [
      { commandId: command.id, attemptId: attempt.id, delivery: "uncertain" },
    ],
    state: "manual_required",
  });
  expect(j.commands.trigger(trigger, { ...command, id: "replayed" })).toBe(
    command.id,
  );
  expect(() =>
    j.commitAttempt(event, snapshot, attempt, { ...f, daemon }, () => {
      writes++;
    }),
  ).toThrow(/stale.*coordinator/i);
  const next = { ...command, id: "replacement", idempotencyKey: "new-key" };
  j.commands.prepare(next);
  const send = sendContract(next);
  expect(() =>
    j.commitAttempt(send.event, send.snapshot, send.attempt, { ...f, daemon }, () => {
      writes++;
    }),
  ).toThrow(/stale.*coordinator/i);
  j.commands.reconcile({
    id: "execution-observed",
    attemptId: attempt.id,
    execution: "execution_observed",
    evidence: "nonterminal outcome",
    observedAt: "2026-12-19",
  });
  expect(() =>
    j.commitAttempt(send.event, send.snapshot, send.attempt, { ...f, daemon }, () => {
      writes++;
    }),
  ).toThrow(/stale.*coordinator/i);
  expect(writes).toBe(1);
});

it("restoration rejects stale coordinator, preserves old writer, and rechecks the final attempt boundary", () => {
  const f = activate(j, file);
  const worker = {
    writer: "writer",
    terminal: command.terminalId,
    incarnation: command.incarnation,
    runEvidence: command.runEvidence,
  };
  const resource = {
    kind: "cache" as const,
    path: path.join(dir, "writer-cache"),
  };
  const lease = j.resources.acquire(f, resource, "write", worker);
  const { event, snapshot, attempt } = sendContract();
  j.commands.prepare(command);
  const final = j.admitAttempt(event, snapshot, attempt, f);
  j.recovery.save(f, checkpoint);
  let writes = 0;
  expect(() =>
    final(() => {
      writes++;
    }),
  ).toThrow(/reconcil|recovery/i);
  expect(writes).toBe(0);
  expect(() => coordinator(j, file, f.daemon, f.room, "other", {
    generation: f.generation,
    evidence: "prior dispatch gateway fenced",
  })).toThrow(/Unresolved command attempts/);
  j.recovery.save(f, { ...checkpoint, id: "stale" });
  expect(j.recovery.restore(f.room)).toMatchObject({
    writers: [
      {
        id: lease.id,
        coordinatorGeneration: f.generation,
        state: "held",
        currentCoordinator: true,
      },
    ],
  });
  expect(() =>
    j.resources.acquire(f, resource, "write", { ...worker, writer: "next" }),
  ).toThrow(/conflict|held|overlap/i);
});

it("restoration cannot make a superseded grant or checkpoint current", () => {
  const f = activate(j, file);
  j.recovery.save(f, checkpoint);
  j.commands.prepare(command);
  const next = {
    ...command,
    id: "next",
    idempotencyKey: "next",
    authorityRevision: "g2",
    planRevision: "plan2",
  };
  recordAuthority(j, next);
  expect(j.recovery.restore(f.room)).toMatchObject({
    checkpointCurrent: false,
    state: "manual_required",
  });
  const current = sendContract(next);
  j.commands.prepare(next);
  expect(() =>
    j.admitAttempt(current.event, current.snapshot, current.attempt, f),
  ).toThrow(/checkpoint context is stale/);
  const stale = sendContract(command);
  expect(() =>
    j.admitAttempt(stale.event, stale.snapshot, stale.attempt, f),
  ).toThrow(/authority is not current/);
});

async function contractServer(endpoint: string) {
  const clients = new Set<Socket>();
  const calls: string[] = [];
  let seq = 8,
    documentAvailable = true,
    coreId = command.coreId;
  let docVersion: unknown = 7;
  const topology = {
    spaces: [
      {
        id: "space",
        tabs: [
          {
            id: "tab",
            root: {
              id: "pane",
              type: "block",
              content: { terminal: command.terminalId },
            },
          },
        ],
      },
    ],
  };
  let docValue: unknown = topology;
  const server = createServer((socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const { id, method } = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        calls.push(method);
        const result =
          method === "hello"
            ? {
                generation: 1,
                version: "fixture",
                core: { id: coreId },
                methods: ["events.subscribe", "doc.get"],
                features: [],
              }
            : method === "events.subscribe"
              ? {
                  seq,
                  terminals: [
                    {
                      address: command.terminalId,
                      state: "live",
                      incarnation: "unverified-extra-field",
                    },
                  ],
                }
              : method === "doc.get" && documentAvailable
                ? { version: docVersion, value: docValue }
                : undefined;
        socket.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            ...(result ? { result } : { error: { code: -32000 } }),
          }) + "\n",
        );
      }
    });
  });
  server.listen(endpoint);
  await once(server, "listening");
  return {
    calls,
    rotate(nextCore = coreId) {
      seq = 1;
      docVersion = 1;
      coreId = nextCore;
      for (const client of clients) client.end();
    },
    document(version: unknown, value: unknown = topology) {
      docVersion = version;
      docValue = value;
    },
    noDocument() {
      documentAvailable = false;
    },
    async close() {
      for (const client of clients) client.end();
      server.close();
      await once(server, "close");
    },
  };
}

it.each([
  { failure: "malformed topology", version: 11, value: { spaces: "invalid" } },
  { failure: "malformed envelope", version: "11", value: null },
])(
  "T17: retains the accepted-version watermark after $failure within an epoch",
  async ({ version, value }) => {
    const endpoint = path.join(dir, "fixture.sock");
    const server = await contractServer(endpoint);
    const recovery = j.transportRecovery(endpoint, {
      machineId: command.machineId,
      appSchema: APP_SCHEMA,
      evidence: ["isolated contract fixture"],
    });
    try {
      server.document(10);
      await recovery.reconcile();
      const initial = recovery.snapshot();
      expect(initial).toMatchObject({
        state: "healthy",
        observation: {
          documentVersion: 10,
          topologyHealth: "healthy",
          reconciliation: "reconciled",
        },
      });
      const epoch = initial.observation!.epoch;
      const coreId = initial.observation!.coreId!;
      expect(
        recovery.targetDenial(
          command.machineId,
          command.coreId,
          command.terminalId,
        ),
      ).toBeUndefined();

      server.document(version, value);
      await recovery.reconcile();
      expect(recovery.snapshot()).toMatchObject({
        state: "degraded",
        observation: {
          epoch,
          terminalHealth: "healthy",
          topologyHealth: "unavailable",
          reconciliation: "pending",
          documentVersion: null,
          documentGeneration: null,
          panes: [],
        },
      });
      expect(
        recovery.targetDenial(
          command.machineId,
          command.coreId,
          command.terminalId,
        ),
      ).toMatch(/topology\/document/);

      server.document(9);
      await recovery.reconcile();
      expect(recovery.snapshot()).toMatchObject({
        state: "degraded",
        observation: {
          epoch,
          terminalHealth: "healthy",
          topologyHealth: "stale",
          reconciliation: "pending",
          documentVersion: null,
          documentGeneration: null,
          panes: [],
        },
      });
      expect(
        recovery.targetDenial(
          command.machineId,
          command.coreId,
          command.terminalId,
        ),
      ).toMatch(/topology\/document/);

      // The failed v11 projection must not raise the watermark beyond accepted v10.
      server.document(10);
      await recovery.reconcile();
      expect(recovery.snapshot()).toMatchObject({
        state: "healthy",
        observation: {
          epoch,
          documentVersion: 10,
          topologyHealth: "healthy",
          reconciliation: "reconciled",
        },
      });
      expect(
        recovery.targetDenial(
          command.machineId,
          command.coreId,
          command.terminalId,
        ),
      ).toBeUndefined();

      server.document(12);
      await recovery.reconcile();
      expect(recovery.snapshot()).toMatchObject({
        state: "healthy",
        observation: { epoch, documentVersion: 12 },
      });

      server.rotate();
      server.document(9);
      await expect
        .poll(() => recovery.snapshot())
        .toMatchObject({
          state: "healthy",
          observation: {
            coreId,
            terminalSequence: 1,
            documentVersion: 9,
            topologyHealth: "healthy",
            reconciliation: "reconciled",
          },
        });
      expect(recovery.snapshot().observation?.epoch).not.toBe(epoch);
      expect(
        recovery.targetDenial(
          command.machineId,
          command.coreId,
          command.terminalId,
        ),
      ).toBeUndefined();
    } finally {
      recovery.close();
      await server.close();
    }
  },
);

it("T06/T17: renegotiates after stream loss, resets seq, refetches docs separately, and gates dependent dispatch", async () => {
  const endpoint = path.join(dir, "fixture.sock");
  const server = await contractServer(endpoint);
  const recovery = j.transportRecovery(endpoint, {
    machineId: command.machineId,
    appSchema: APP_SCHEMA,
    evidence: ["isolated contract fixture"],
  });
  try {
    await recovery.reconcile();
    const initial = recovery.snapshot();
    expect(initial).toMatchObject({
      state: "healthy",
      observation: { terminalSequence: 8, documentVersion: 7 },
    });
    expect(server.calls).toEqual([
      "hello",
      "hello",
      "events.subscribe",
      "doc.get",
    ]);
    expect(
      recovery.session(command.terminalId, "planned-core-restart"),
    ).toMatchObject({
      route: "planned-core-restart",
      terminal: { record: "live", identity: "unknown" },
      provider: { state: "manual_required" },
      createReplacement: false,
    });
    for (const route of [
      "keep-new-shell",
      "osc-7577",
      "provider-native",
    ] as const)
      expect(recovery.session(command.terminalId, route)).toMatchObject({
        route,
        provider: { state: "manual_required" },
        createReplacement: false,
      });
    server.rotate();
    await expect
      .poll(() => recovery.snapshot())
      .toMatchObject({
        state: "healthy",
        observation: { terminalSequence: 1, documentVersion: 1 },
      });
    const rotated = recovery.snapshot();
    expect(rotated.observation?.epoch).not.toBe(initial.observation?.epoch);
    expect(
      recovery.session(command.terminalId, "planned-core-restart").terminal,
    ).toMatchObject({
      recordContinuity: "same-core-address-observed",
      identity: "unknown",
    });
    expect(j.canonical.connections().map((c) => c.lifetime)).toEqual([
      null,
      null,
    ]);
    expect(server.calls).toEqual([
      "hello",
      "hello",
      "events.subscribe",
      "doc.get",
      "hello",
      "hello",
      "events.subscribe",
      "doc.get",
    ]);

    server.document(0);
    await recovery.reconcile();
    expect(recovery.snapshot()).toMatchObject({
      observation: {
        terminalHealth: "healthy",
        topologyHealth: "stale",
        documentVersion: 1,
      },
    });
    server.document(1);
    await recovery.reconcile();
    expect(recovery.snapshot().state).toBe("healthy");
    const f = activate(j, file);
    j.recovery.save(f, checkpoint);
    j.recovery.attach(f, recovery);
    j.commands.prepare(command);
    const { event, snapshot, attempt } = sendContract();
    expect(() => j.admitAttempt(event, snapshot, attempt, f)).toThrow(
      /terminal incarnation and provider run/,
    );
    server.noDocument();
    await recovery.reconcile();
    expect(recovery.snapshot()).toMatchObject({
      state: "degraded",
      observation: {
        terminalHealth: "healthy",
        topologyHealth: "stale",
        reconciliation: "pending",
      },
    });
    let writes = 0;
    expect(() =>
      j.commitAttempt(event, snapshot, attempt, f, () => {
        writes++;
      }),
    ).toThrow(/topology|document/i);
    expect(writes).toBe(0);
    server.rotate("different-core");
    await expect
      .poll(() => recovery.snapshot(), { timeout: 2000 })
      .toMatchObject({
        state: "manual_required",
        issue: expect.stringMatching(/identity changed/),
      });
    expect(j.canonical.connections()).toHaveLength(2);
  } finally {
    recovery.close();
    await server.close();
  }
});
