import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createConnection } from "node:net";
import type { Envelope } from "../src/ipc/protocol.js";
import { envelope, Frames } from "../src/ipc/protocol.js";
import { LocalClient } from "../src/ipc/client.js";
import { WebGateway } from "../src/web/gateway.js";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { Gateway, OPERATOR_CREDENTIAL_FILE } from "../src/ipc/gateway.js";
import activate from "../src/provider/omp-intake-extension.js";
import { limitsSchema } from "../src/ipc/protocol.js";

let dir: string, journal: Journal, gateway: Gateway;
let socket: string;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "omp-intake-"));
  socket = path.join(dir, "daemon.sock");
  journal = new Journal({ file: path.join(dir, "db"), busyTimeoutMs: 100 });
  writeFileSync(path.join(dir, OPERATOR_CREDENTIAL_FILE), JSON.stringify({ principal: "operator", token: "b".repeat(64) }), { mode: 0o600 });
  gateway = new Gateway(socket, journal, limitsSchema.parse({ heartbeatMs: 20, timeoutMs: 200 }));
  await gateway.start();
  vi.stubEnv("KZ_SUV_SOCKET", socket);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await gateway.close();
  journal.close();
  rmSync(dir, { recursive: true, force: true });
});

function startExtension(options: { cwd?: string } = {}) {
  const handlers = new Map<string, (event: unknown, context: unknown) => void>();
  const notifications: string[] = [];
  let session = "session-one";
  const cwd = options.cwd ?? dir;
  const context = { sessionManager: { getSessionId: () => session, getCwd: () => cwd }, ui: { notify: (message: string) => { notifications.push(message); } }, isIdle: () => true, hasPendingMessages: () => false };
  let command: ((args: string) => Promise<void>) | undefined;
  const sent: string[] = [];
  activate({ on: (event, handler) => handlers.set(event, handler),
    registerCommand: (_name, { handler }) => { command = args => handler(args, context); },
    sendUserMessage: prompt => { sent.push(prompt); },
  });
  const input = (text: string, source: string = "interactive") => handlers.get("input")!({ text, source }, context);
  const emit = (event: string, payload: unknown = {}) => handlers.get(event)?.(payload, context);
  const shutdown = () => handlers.get("session_shutdown")?.({}, context);
  return { input, notifications, emit, shutdown, sent, resume: (args: object) => command!(JSON.stringify(args)),
    setSession: (id: string) => { session = id; } };
}

it("audits two OMP sessions across correction, lost receipt and candidate replacement", async () => {
  const repo = path.join(realpathSync(dir), "checkout");
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: repo });
  git("init", "-q");
  writeFileSync(path.join(repo, "output.txt"), "initial");
  writeFileSync(path.join(repo, "package.json"), JSON.stringify({ scripts: {
    test: "node -e \"if (!require('node:fs').readFileSync('output.txt', 'utf8').trim()) process.exit(1)\"",
  } }));
  git("add", "output.txt", "package.json");
  git("-c", "user.name=Audit", "-c", "user.email=audit@example.test", "commit", "-qm", "Initial");
  const web = await WebGateway.start(journal, dir);
  const operatorToken = "b".repeat(64);
  const base = `http://127.0.0.1:${web.port}`;
  const ext = startExtension({ cwd: repo });
  try {
    const login = await fetch(`${base}/v1/session`, { method: "POST", headers: {
      origin: base, authorization: `Bearer ${operatorToken}`, "content-type": "application/json",
    } });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const { csrf } = await login.json();
    ext.input("Initial request");
    const task = await vi.waitFor(() => {
      const row = journal.db.prepare("SELECT id FROM tasks").get();
      expect(row?.id).toBeDefined();
      return String(row!.id);
    });
    journal.db.prepare("INSERT INTO room_members(id,room_id,actual_identity,role,attached_at) VALUES(?,?,?,'worker','2026-12-26')")
      .run("audit-member", `room:${task}`, "operator");
    const route = `${base}/v1/tasks/${task}/omp-audit`;
    const get = async () => {
      const response = await fetch(route, { headers: { cookie } });
      expect(response.status).toBe(200);
      return await response.json() as {
        coverage: string;
        executions: { target_session: string; target_epoch: string; run: number }[];
        checks: { revision: string; execution: string; candidate: string; evidenceRef: string }[];
        acceptance: { stage: string; candidate: string; revision: string }[];
      };
    };
    const post = (action: string, body: object, csrfToken = csrf) => fetch(`${route}/${action}`, {
      method: "POST", headers: { cookie, origin: base, "content-type": "application/json", "x-csrf-token": csrfToken },
      body: JSON.stringify(body),
    });
    const brief = { expectedRevision: "r1", revision: "r2", objective: "Deliver result", scope: "Checkout", acceptance: "Passing check", completion: "Review result", reason: "Confirm intent" };
    await vi.waitFor(() => expect(journal.ompTaskEvidence(task, "operator").sources).toHaveLength(1));
    expect((await get()).coverage).toBe("unknown");
    expect((await post("confirm", brief)).status).toBe(403);
    vi.stubEnv("KZ_SUV_OMP_CONTINUATION", "1");
    expect((await post("confirm", brief, "invalid")).status).toBe(403);
    expect((await post("confirm", brief)).status).toBe(200);
    await ext.resume({ taskId: task, revision: "r2", evidence: "Confirmed brief", prompt: "Work on C1" });
    expect(ext.sent).toEqual(["Work on C1"]);
    const check = () => {
      ext.emit("agent_start");
      ext.emit("tool_execution_start", { toolCallId: "check", toolName: "bash", args: { command: "npm test" } });
      const output = execFileSync("npm", ["test"], { cwd: repo, encoding: "utf8" });
      ext.emit("tool_execution_end", { toolCallId: "check", isError: false, result: { content: [{ text: `${output}\n[exit code 0]` }] } });
      ext.emit("agent_end");
    };
    check();
    const checked = async (count: number) => vi.waitFor(async () => {
      const report = await get();
      expect(report.checks).toHaveLength(count);
      const { revision, execution, candidate, evidenceRef: checkRef } = report.checks.at(-1)!;
      const end = journal.db.prepare("SELECT 1 FROM events WHERE json_extract(payload,'$.kind')='observed_turn_end' AND json_extract(payload,'$.execution')=?").get(execution!);
      expect(end).toBeDefined();
      return { revision, execution, candidate, checkRef };
    });
    const c1 = await checked(1);
    expect((await post("approve", c1)).status).toBe(200);
    const first = (await get()).executions[0]!;
    expect((await post("correction", brief)).status).toBe(409);
    expect((await post("correction", { ...brief, expectedRevision: "r2", revision: "r3", reason: "Correct scope" })).status).toBe(200);
    expect((await post("accept", c1)).status).toBe(403);
    ext.setSession("session-two");
    await ext.resume({ taskId: task, revision: "r3", evidence: "Corrected brief", prompt: "Work on C2",
      sourceSession: first.target_session, sourceEpoch: first.target_epoch });
    expect(ext.sent).toEqual(["Work on C1", "Work on C2"]);
    writeFileSync(path.join(repo, "output.txt"), "corrected candidate");
    check();
    const c2 = await checked(2);
    expect(c2.candidate).not.toBe(c1.candidate);
    expect((await post("approve", { ...c2, checkRef: c1.checkRef })).status).toBe(403);
    expect((await post("accept", c2)).status).toBe(403);
    expect((await post("approve", c2)).status).toBe(200);
    writeFileSync(path.join(repo, "output.txt"), "edited after check");
    expect((await post("accept", c2)).status).toBe(403);
    writeFileSync(path.join(repo, "output.txt"), "corrected candidate");
    expect((await post("accept", c2)).status).toBe(200);

    const late = { kind: "usage", sessionId: first.target_session, epoch: first.target_epoch,
      sequence: 90, run: first.run, observedAt: new Date().toISOString(), sampleId: "late", usageSequence: 1,
      responseId: "provider-id", usage: { input: 3, output: 5 },
    };
    const lost = createConnection(socket);
    try {
      const hello = Promise.withResolvers<void>();
      lost.once("error", hello.reject);
      const frames = new Frames(65536);
      lost.on("data", chunk => frames.push(chunk, value => {
        if ((value as Envelope).family === "hello") { lost.pause(); hello.resolve(); }
      }));
      const wire = (family: Envelope["family"], payload: object) =>
        lost.write(JSON.stringify(envelope(family, payload, { clientId: "lost-receipt", component: "test" })) + "\n");
      wire("hello", { token: operatorToken, versions: [1] });
      await hello.promise;
      wire("task.observe", late);
      await vi.waitFor(() => expect(journal.usage.rebuild().tasks[task]?.samples).toBe(1));
    } finally { lost.destroy(); }
    const result = Promise.withResolvers<Envelope>();
    const replay = new LocalClient(socket, "replay", message => {
      if (message.family === "command.result" || message.family === "error") result.resolve(message);
    });
    try {
      await replay.open({ operatorToken });
      replay.send("task.observe", late);
      expect((await result.promise).payload).toMatchObject({ recorded: false, taskId: task });
    } finally { replay.close(); }
    expect(journal.usage.rebuild().tasks[task]).toMatchObject({ samples: 1, counters: { input: 3, output: 5 } });
    const usage = journal.db.prepare("SELECT record FROM usage_samples").get();
    expect(JSON.parse(String(usage?.record)).attribution).toMatchObject({ briefRevision: "r2", executionId: c1.execution });
    expect((await get()).acceptance.filter(row => row.stage === "human_accepted")).toEqual([
      expect.objectContaining({ candidate: c2.candidate, revision: "r3" }),
    ]);
  } finally {
    await ext.shutdown();
    await web.close();
  }
});

it("intakes first interactive prompt once, ignoring extension messages and subsequent prompts", async () => {
  const ext = startExtension();
  ext.input("automation", "extension");
  ext.input("Review deployment", "interactive");
  await vi.waitFor(() => expect(journal.webSnapshot().tasks).toHaveLength(1));
  ext.input("Different request", "rpc");
  await vi.waitFor(() => expect(ext.notifications).toHaveLength(1));
  const snapshot = journal.webSnapshot();
  expect(snapshot.tasks).toEqual([expect.objectContaining({ state: "intake", accepting_lead: null })]);
  expect(snapshot.details).toEqual(expect.objectContaining({ contracts: [expect.objectContaining({ contract: expect.objectContaining({ objective: "Review deployment" }) })] }));
  ext.setSession("session-two");
  ext.input("Another task");
  await vi.waitFor(() => expect(journal.webSnapshot().tasks).toHaveLength(2));
});

it("never registers a native worker even when it receives interactive input", async () => {
  vi.stubEnv("KZ16_NATIVE_SOCKET", path.join(dir, "native.sock"));
  const ext = startExtension();
  ext.input("Worker task");
  expect(journal.webSnapshot().tasks).toHaveLength(0);
  expect(ext.notifications).toHaveLength(0);
});

it("retries first prompt after gateway connection failure without replacing the brief", async () => {
  const ext = startExtension();
  vi.stubEnv("KZ_SUV_SOCKET", path.join(dir, "absent.sock"));
  ext.input("Original request");
  await vi.waitFor(() => expect(ext.notifications).toContain("Dashboard intake unavailable; will retry on next input"));
  expect(journal.webSnapshot().tasks).toHaveLength(0);
  vi.stubEnv("KZ_SUV_SOCKET", socket);
  ext.input("Trigger retry");
  await vi.waitFor(() => expect(journal.webSnapshot().tasks).toHaveLength(1));
  expect(journal.webSnapshot().details).toEqual(expect.objectContaining({ contracts: [expect.objectContaining({ contract: expect.objectContaining({ objective: "Original request" }) })] }));
});

it("records observed tool, usage and instruction evidence under the intake task with partial coverage and no authority", async () => {
  const workspace = realpathSync(mkdtempSync(path.join(dir, "workspace-")));
  const instruction = path.join(workspace, "AGENTS.md");
  const rule = "# Rules\nNever deploy without approval.\n";
  writeFileSync(instruction, rule);
  const ext = startExtension({ cwd: workspace });
  try {
    ext.input("Review deployment with token=supersecret");
    // Events may arrive before the asynchronous intake response; they must remain ordered.
    ext.emit("agent_start");
    ext.emit("tool_execution_start", {
      toolCallId: "call-1",
      toolName: "read",
      args: { path: instruction, rawArg: "do-not-store-arg" },
    });
    ext.emit("tool_execution_end", {
      toolCallId: "call-1",
      isError: false,
      result: { content: [{ text: `${rule}\ndo-not-store-result` }] },
    });
    const updatedRule = "# Rules\nRequire two approvals before deployment.\n";
    writeFileSync(instruction, updatedRule);
    ext.emit("tool_execution_start", { toolCallId: "read-updated", toolName: "read", args: { path: instruction } });
    ext.emit("tool_execution_end", { toolCallId: "read-updated", isError: false, result: { content: [{ text: updatedRule }] } });
    ext.emit("tool_execution_start", { toolCallId: "call-2", toolName: "bash", args: { command: "echo do-not-store-command" } });
    const usage = {
      input: 3, output: 5, cacheRead: 7, cacheWrite: 11,
      totalTokens: 26, reasoningTokens: 2, cost: { total: 0.0022869 },
    };
    ext.emit("message_end", {
      messageId: "msg-1",
      message: {
        role: "assistant", provider: "kz", model: "room-peer",
        timestamp: 1798095561433, responseId: "resp-1", usage,
      },
    });
    // Duplicate delivery of the same assistant message is not double counted.
    ext.emit("message_end", {
      messageId: "msg-1",
      message: { role: "assistant", usage },
    });
    ext.emit("agent_end");

    const taskId = await vi.waitFor(() => {
      const snapshot = journal.webSnapshot() as unknown as {
        tasks: { id: string; state: string; accepting_lead: string | null }[];
        details: { progress: { task_id: string; state: string }[] };
        accountability: { tasks: Record<string, { provenance: { attempts: { outcome: string }[] } }> };
      };
      const id = snapshot.tasks[0]?.id;
      expect(id).toBeDefined();
      expect(snapshot.tasks[0]).toMatchObject({ state: "intake", accepting_lead: null });
      const progress = snapshot.details.progress.filter((row) => row.task_id === id).map((row) => row.state);
      expect(progress).toEqual(expect.arrayContaining(["observed_session", "turn_ended"]));
      expect(snapshot.accountability.tasks[id!]!.provenance.attempts.map((a) => a.outcome))
        .toEqual(expect.arrayContaining(["success", "uncertain"]));
      return id!;
    });

    const snapshot = journal.webSnapshot() as unknown as {
      rooms: { coordinator_id: string | null }[];
      decisions: unknown[];
      details: { acceptance: unknown[] };
      usage: { tasks: Record<string, { counters: Record<string, number | null>; estimate: Record<string, number>; gaps: string[] }> };
      accountability: {
        tasks: Record<string, { provenance: {
          calls: { tool: string; source: string }[];
          attempts: { outcome: string; source: string }[];
          sources: { id: string; reference: string; hash: string; coverage: string }[];
          exposures: { level: string; coverage: string; sourceVersionId: string }[];
        } }>;
      };
    };
    const hash = createHash("sha256").update(rule).digest("hex");
    expect(snapshot.rooms[0]!.coordinator_id).toBeNull();
    expect(snapshot.decisions).toEqual([]);
    expect(snapshot.details.acceptance).toEqual([]);
    const provenance = snapshot.accountability.tasks[taskId]!.provenance;
    expect(provenance.calls.map((call) => call.tool).sort()).toEqual(["bash", "read", "read"]);
    expect(provenance.calls).toContainEqual(expect.objectContaining({
      tool: "read", audit: expect.objectContaining({ action: "read", targets: [{ path: "AGENTS.md", location: "cwd", existed: true }] }),
    }));
    expect(provenance.sources).toContainEqual(expect.objectContaining({
      reference: instruction, hash, coverage: "partial",
    }));
    expect(provenance.exposures.map((exposure) => ({
      hash: provenance.sources.find(({ id }) => id === exposure.sourceVersionId)?.hash,
      level: exposure.level, coverage: exposure.coverage,
    }))).toEqual([
      { hash, level: "loaded", coverage: "observed" },
      { hash: createHash("sha256").update(updatedRule).digest("hex"), level: "loaded", coverage: "observed" },
    ]);
    expect(snapshot.usage.tasks[taskId]!.counters).toMatchObject({
      input: 3, output: 5, cacheRead: 7, cacheWrite: 11, reasoning: 2,
    });
    expect(snapshot.usage.tasks[taskId]!.estimate.USD).toBe(2287);
    expect(ext.notifications).toEqual(["Dashboard intake recorded: " + taskId]);

    const db = new DatabaseSync(path.join(dir, "db"));
    const stored = JSON.stringify(db.prepare("SELECT payload FROM events").all());
    db.close();
    expect(stored).not.toContain("do-not-store");
    expect(stored).not.toContain("Never deploy without approval");
    expect(stored).not.toContain("supersecret");
  } finally {
    ext.shutdown();
  }
});


function sourceReferences(taskId: string): string[] {
  const snapshot = journal.webSnapshot() as unknown as {
    accountability: {
      tasks: Record<string, { provenance: { sources: { reference: string }[] } }>;
    };
  };
  return (
    snapshot.accountability.tasks[taskId]?.provenance.sources.map(
      (source) => source.reference,
    ) ?? []
  );
}

async function waitForTaskSources(taskCount = 1): Promise<string[]> {
  return vi.waitFor(() => {
    const snapshot = journal.webSnapshot() as unknown as {
      tasks: { id: string }[];
    };
    expect(snapshot.tasks).toHaveLength(taskCount);
    const taskId = snapshot.tasks[0]!.id;
    const references = sourceReferences(taskId);
    expect(references.length).toBeGreaterThan(0);
    return references;
  }, { timeout: 3000 });
}

function isolateContextEnvironment(home: string): void {
  vi.stubEnv("HOME", home);
  for (const name of [
    "PI_CONFIG_DIR",
    "OMP_PROFILE",
    "PI_PROFILE",
    "PI_CODING_AGENT_DIR",
    "XDG_DATA_HOME",
  ])
    vi.stubEnv(name, "");
}

function write(pathname: string, content = `content of ${pathname}\n`): void {
  mkdirSync(path.dirname(pathname), { recursive: true });
  writeFileSync(pathname, content);
}

it("discovers OMP context instructions from home and project without host or claude-global leakage", async () => {
  const home = realpathSync(mkdtempSync(path.join(dir, "home-")));
  isolateContextEnvironment(home);
  const workspace = path.join(home, "workspace");
  const cwd = path.join(workspace, "nested");
  const expected = [
    path.join(home, "AGENTS.md"),
    path.join(home, "CLAUDE.md"),
    path.join(home, ".agent", "AGENTS.md"),
    path.join(home, ".agents", "AGENTS.md"),
    path.join(home, ".omp", "agent", "AGENTS.md"),
    path.join(workspace, "AGENTS.md"),
    path.join(workspace, ".omp", "AGENTS.md"),
    path.join(cwd, "AGENTS.md"),
    path.join(cwd, ".claude", "CLAUDE.md"),
  ];
  for (const file of expected) write(file);
  const excluded = [
    path.join(home, ".claude", "CLAUDE.md"),
    path.join(home, ".omp", "AGENTS.md"),
    path.join(workspace, ".claude", "CLAUDE.md"),
  ];
  for (const file of excluded) write(file);
  mkdirSync(path.join(home, ".hidden"), { recursive: true });
  write(path.join(home, ".hidden", "AGENTS.md"));

  const ext = startExtension({ cwd });
  try {
    ext.input("Inspect context discovery");
    const references = await waitForTaskSources();
    expect(new Set(references)).toEqual(new Set(expected));
    for (const file of excluded) expect(references).not.toContain(file);
    expect(references).not.toContain(path.join(home, ".hidden", "AGENTS.md"));
  } finally {
    ext.shutdown();
  }
});

it("skips home boundary instructions for a repository nested under home and respects .omp walk boundaries", async () => {
  const home = realpathSync(mkdtempSync(path.join(dir, "home-")));
  isolateContextEnvironment(home);
  const repo = path.join(home, "repo");
  const cwd = path.join(repo, "sub");
  mkdirSync(path.join(repo, ".git"), { recursive: true });
  mkdirSync(path.join(cwd, ".omp"), { recursive: true });
  const expected = [
    path.join(repo, "AGENTS.md"),
    path.join(cwd, "AGENTS.md"),
    path.join(cwd, ".claude", "CLAUDE.md"),
    path.join(home, ".agent", "AGENTS.md"),
    path.join(home, ".agents", "AGENTS.md"),
    path.join(home, ".omp", "agent", "AGENTS.md"),
    path.join(repo, ".omp", "AGENTS.md"),
  ];
  for (const file of expected) write(file);
  const excluded = [
    path.join(home, "AGENTS.md"),
    path.join(home, "CLAUDE.md"),
    path.join(home, ".claude", "CLAUDE.md"),
    path.join(home, ".omp", "AGENTS.md"),
    path.join(repo, ".claude", "CLAUDE.md"),
  ];
  for (const file of excluded) write(file);

  const ext = startExtension({ cwd });
  try {
    ext.input("Inspect nested repository context");
    const references = await waitForTaskSources();
    expect(new Set(references)).toEqual(new Set(expected));
    for (const file of excluded) expect(references).not.toContain(file);
  } finally {
    ext.shutdown();
  }
});

it("resolves the user .omp agent directory through PI_CODING_AGENT_DIR and active OMP profile", async () => {
  const home = realpathSync(mkdtempSync(path.join(dir, "home-")));
  isolateContextEnvironment(home);
  const cwd = path.join(home, "workspace");
  mkdirSync(cwd, { recursive: true });
  const defaultAgent = path.join(home, ".omp", "agent", "AGENTS.md");
  const overrideDir = realpathSync(mkdtempSync(path.join(dir, "override-")));
  const overrideFile = path.join(overrideDir, "AGENTS.md");
  const profileFile = path.join(
    home, ".omp", "profiles", "work", "agent", "AGENTS.md",
  );
  for (const file of [defaultAgent, overrideFile, profileFile]) write(file);

  vi.stubEnv("PI_CODING_AGENT_DIR", overrideDir);
  const ext = startExtension({ cwd });
  try {
    ext.input("Inspect override agent directory");
    const first = await waitForTaskSources(1);
    expect(first).toContain(overrideFile);
    expect(first).not.toContain(defaultAgent);
    expect(first).not.toContain(profileFile);

    vi.stubEnv("OMP_PROFILE", "work");
    ext.setSession("session-two");
    ext.input("Inspect profile agent directory");
    const second = await waitForTaskSources(2);
    expect(second).toContain(profileFile);
    expect(second).not.toContain(overrideFile);
    expect(second).not.toContain(defaultAgent);
  } finally {
    ext.shutdown();
  }
});


it("drops refused observations with one warning and continues recording later telemetry", async () => {
  const workspace = realpathSync(mkdtempSync(path.join(dir, "workspace-")));
  const ext = startExtension({ cwd: workspace });
  const refused = vi.spyOn(journal, "observeOmpSession").mockImplementation(() => {
    throw new Error("Observation refused");
  });
  try {
    ext.input("Review deployment");
    ext.emit("agent_start");
    ext.emit("tool_execution_start", { toolCallId: "refused-call", toolName: "bash" });
    ext.emit("tool_execution_end", { toolCallId: "refused-call", isError: false });
    ext.emit("agent_end");
    await vi.waitFor(() => expect(refused.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(refused.mock.calls.length).toBe(3);
    refused.mockRestore();
    await vi.waitFor(() => expect(ext.notifications).toEqual(expect.arrayContaining([
      expect.stringContaining("Dashboard intake recorded"),
      "Dashboard observed telemetry refused; evidence coverage is incomplete",
    ])));
    ext.emit("tool_execution_start", { toolCallId: "kept-call", toolName: "read" });
    ext.emit("tool_execution_end", { toolCallId: "kept-call", isError: false });
    await vi.waitFor(() => {
      const snapshot = journal.webSnapshot() as unknown as {
        accountability: {
          tasks: Record<string, { provenance: { calls: { tool: string }[] } }>;
        };
      };
      const id = Object.keys(snapshot.accountability.tasks)[0]!;
      expect(
        snapshot.accountability.tasks[id]!.provenance.calls.map((call) => call.tool),
      ).toEqual(["read"]);
    });
    expect(
      ext.notifications.filter((message) => message.includes("refused")),
    ).toHaveLength(1);
  } finally {
    refused.mockRestore();
    ext.shutdown();
  }
});

it("blocks OMP continuation and notifies when telemetry is pending in queue", async () => {
  const workspace = realpathSync(mkdtempSync(path.join(dir, "workspace-")));
  const ext = startExtension({ cwd: workspace });
  try {
    ext.input("Initial intake prompt");
    ext.emit("agent_start");
    // Emit a tool start event to populate queue/active run before telemetry flush finishes
    ext.emit("tool_execution_start", { toolCallId: "pending-call-1", toolName: "bash" });
    
    // Trigger kz-suv-continue while telemetry is pending/queued
    await ext.resume({ taskId: "task-1", revision: "r1", evidence: "ev", prompt: "continue" });
    
    expect(
      ext.notifications.some((msg) => msg.includes("Wait for pending OMP telemetry")),
    ).toBe(true);
  } finally {
    ext.shutdown();
  }
});
