import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { WebGateway } from "../src/web/gateway.js";
import { OPERATOR_CREDENTIAL_FILE } from "../src/ipc/gateway.js";

let dir: string, journal: Journal;
const token = "a".repeat(64);
let gateway: WebGateway | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz-web-"));
  journal = new Journal({ file: path.join(dir, "db"), busyTimeoutMs: 100 });
  writeFileSync(
    path.join(dir, OPERATOR_CREDENTIAL_FILE),
    JSON.stringify({ principal: "operator", token }),
    { mode: 0o600 },
  );
});
afterEach(async () => {
  await gateway?.close();
  journal.close();
  rmSync(dir, { recursive: true, force: true });
  gateway = undefined;
});

it("rejects an occupied port without replacing the active address", async () => {
  gateway = await WebGateway.start(journal, dir);
  const address = readFileSync(path.join(dir, "web.json"), "utf8");
  await expect(WebGateway.start(journal, dir, gateway.port)).rejects.toMatchObject({ code: "EADDRINUSE" });
  expect(readFileSync(path.join(dir, "web.json"), "utf8")).toBe(address);
  expect((await fetch(`http://127.0.0.1:${gateway.port}`)).status).toBe(200);
});

it("shows stale Herdr inventory separately from absent workflow mappings", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = {
    getElementById: () => ({ addEventListener() {} }),
    querySelectorAll: () => [],
  };
  const render = (observations: unknown[]) => runInNewContext(
    `${script}\nsnapshot = input; renderTopology()`,
    { document, input: { topology: [], details: { links: [], gaps: [] }, observations } },
  ) as string;
  const stale = render([{ state: "degraded", observation: {
    machineId: "machine-a", coreId: "core-a", terminalHealth: "stale",
    topologyHealth: "stale", reconciliation: "pending", documentVersion: 5,
    terminalSequence: 9, panes: [{ id: "pane-a", workspace: "space-a", tab: "tab-a", terminal: "terminal-a", content: "terminal" }],
  } }]);
  expect(stale).toContain("Observed Core / App inventory");
  expect(stale).toContain("pane-a");
  expect(stale).toContain("degraded · terminal stale · document stale · reconciliation pending");
  expect(stale).toContain("These panes are not workflow mappings or provider executions.");
  expect(stale).toContain("Recorded workflow mappings");
  expect(stale).toContain("No recorded entries in this projection");
  const absent = render([]);
  expect(absent).toContain("No Herdr observer configured");
  expect(absent).not.toContain("pane-a");
});

it("serves a read-only dashboard with unavailable accounting and detail projections", async () => {
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const page = await fetch(base);
  expect(page.status).toBe(200);
  expect(page.headers.get("content-security-policy")).toContain(
    "script-src 'self'",
  );
  expect(await page.text()).toContain("Operations, in context.");
  expect((await fetch(`${base}/dashboard.js`)).status).toBe(200);
  expect((await fetch(`${base}/dashboard.css`)).status).toBe(200);
  expect((await fetch(`${base}/v1/snapshot`)).status).toBe(401);
  const session = await fetch(`${base}/v1/session`, {
    method: "POST",
    headers: {
      origin: base,
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: "{}",
  });
  expect(session.status).toBe(200);
  const response = await fetch(`${base}/v1/snapshot`, {
    headers: { cookie: session.headers.get("set-cookie")!.split(";")[0]! },
  });
  expect(response.status).toBe(200);
  const snapshot = (await response.json()) as {
    details: { contracts: unknown[]; gaps: unknown[]; links: unknown[] };
    coverage: { usage: string; qualityAudit: string; freshness: string };
  };
  expect(snapshot.details).toMatchObject({
    contracts: [],
    gaps: [],
    links: [],
  });
  expect(snapshot.coverage).toMatchObject({
    usage: "unavailable",
    qualityAudit: "unknown",
    freshness: "unknown",
  });
});

it("serves registered task contracts and progress to Task detail", async () => {
  const contract = {
    task: "task-a", workflow: "workflow", room: "room-a", revision: "r1",
    objective: "Review the task", scope: "dashboard", constraints: "read-only",
    dependencies: [], artifacts: ["report"], acceptance: "verified",
    completion: "accepted", capabilities: ["execute"], retryLimit: 0,
    author: "operator", source: "Human instruction",
  };
  journal.workflow.register(contract);
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const session = await fetch(`${base}/v1/session`, {
    method: "POST",
    headers: { origin: base, "content-type": "application/json", authorization: `Bearer ${token}` },
    body: "{}",
  });
  expect(session.status).toBe(200);
  const response = await fetch(`${base}/v1/snapshot`, {
    headers: { cookie: session.headers.get("set-cookie")!.split(";")[0]! },
  });
  expect(response.status).toBe(200);
  const snapshot = await response.json() as {
    tasks: { id: string }[];
    details: { contracts: { task_id: string; revision: string; contract: { objective: string } }[]; progress: { task_id: string; state: string }[] };
  };
  expect(snapshot.tasks).toEqual([expect.objectContaining({ id: "task-a" })]);
  expect(snapshot.details.contracts).toEqual([expect.objectContaining({
    task_id: "task-a", revision: "r1", contract: expect.objectContaining({ objective: "Review the task" }),
  })]);
  expect(snapshot.details.progress).toEqual([expect.objectContaining({ task_id: "task-a", state: "registered" })]);
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const html = runInNewContext(`${script}\nsnapshot = input; renderTasks()`, { document, input: snapshot }) as string;
  expect(html).toContain("Review the task");
  expect(html).toContain("registered");
  expect(html).toContain("verified");
});

it("keeps current and one historical contract per visible task", () => {
  journal.createDispatchTask("workflow", "a-task", "a-room", "r0", "lead");
  const db = new DatabaseSync(path.join(dir, "db"));
  db.exec("INSERT INTO tasks(id,workflow_id,state,brief_revision) VALUES('z-task','workflow','active','r0')");
  const insert = db.prepare("INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)");
  insert.run("z-task", "r0", JSON.stringify({ objective: "Z current" }), "2026-01-01T00:00:00.000Z");
  db.exec("BEGIN");
  for (let i = 0; i < 513; i++) {
    const revision = `r${i}`;
    insert.run("a-task", revision, JSON.stringify({ objective: revision }), new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString());
  }
  db.exec("COMMIT");
  db.close();
  const snapshot = journal.webSnapshot() as {
    details: { contracts: { task_id: string; revision: string; contract: { objective: string } }[] };
    coverage: { truncated: boolean };
  };
  expect(snapshot.details.contracts.filter((c) => c.task_id === "a-task").map((c) => c.revision)).toEqual(["r0", "r512"]);
  expect(snapshot.details.contracts).toContainEqual(expect.objectContaining({
    task_id: "z-task", revision: "r0", contract: { objective: "Z current" },
  }));
  expect(snapshot.coverage.truncated).toBe(true);
});

it("serves attributed and shared usage with separate billed and estimated costs", async () => {
  const db = new DatabaseSync(path.join(dir, "db"));
  db.exec(
    "INSERT INTO workflows(id,state) VALUES('workflow','active'); INSERT INTO tasks(id,workflow_id,state) VALUES('task-a','workflow','active')",
  );
  db.close();
  const counters = {
    input: 8,
    output: 0,
    cacheRead: null,
    cacheWrite: null,
    reasoning: null,
  };
  journal.usage.record({
    schemaVersion: 1,
    provider: "provider-a",
    nativeSession: "native-1",
    sourceSample: "one",
    epoch: "run-1",
    sequence: 0,
    observedAt: "2026-12-22T00:00:00Z",
    semantics: "delta",
    counters,
    evidence: "event:one",
    coverage: "partial",
    attribution: {
      taskId: "task-a",
      assignmentId: "assign",
      executionId: "exec",
      briefRevision: "r1",
      evidence: "assignment-record",
    },
    cost: {
      kind: "estimate",
      amountMicros: 300,
      currency: "USD",
      model: "model-a",
      priceRevision: "price-1",
      effectiveAt: "2026-12-22",
      method: "rate per token",
      evidence: "price-sheet",
    },
  });
  journal.usage.record({
    schemaVersion: 1,
    provider: "provider-a",
    nativeSession: "native-1",
    sourceSample: "two",
    epoch: "run-1",
    sequence: 1,
    observedAt: "2026-12-22T00:01:00Z",
    semantics: "delta",
    counters: { ...counters, input: 5 },
    evidence: "event:two",
    coverage: "partial",
    cost: {
      kind: "billed",
      amountMicros: 200,
      currency: "USD",
      model: "model-a",
      evidence: "invoice-line",
    },
  });
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const session = await fetch(`${base}/v1/session`, {
    method: "POST",
    headers: {
      origin: base,
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: "{}",
  });
  expect(session.status).toBe(200);
  const response = await fetch(`${base}/v1/snapshot`, {
    headers: { cookie: session.headers.get("set-cookie")!.split(";")[0]! },
  });
  expect(response.status).toBe(200);
  const projection = (await response.json()) as {
    coverage: { usage: string };
    accountability: {
      tasks: Record<string, { time: { wallElapsedMs: number | null }; quality: { findings: unknown[] }; provenance: { summary: { coverage: string } } }>;
      usageSamples: { task: string | null; execution: string | null; provider: string; model: string | null; evidence: string }[];
    };
    usage: {
      total: {
        counters: { input: number };
        billed: Record<string, number>;
        estimate: Record<string, number>;
        gaps: string[];
      };
      tasks: Record<string, { counters: { input: number } }>;
      shared: { counters: { input: number } };
    };
  };
  expect(projection.coverage.usage).toBe("partial");
  expect(projection.usage.total.counters.input).toBe(13);
  expect(projection.usage.tasks["task-a"]?.counters.input).toBe(8);
  expect(projection.usage.shared.counters.input).toBe(5);
  expect(projection.usage.total.billed.USD).toBe(200);
  expect(projection.usage.total.estimate.USD).toBe(300);
  expect(projection.usage.total.gaps).toContain("unallocated");
  expect(projection.accountability.tasks["task-a"]?.time.wallElapsedMs).toBeNull();
  expect(projection.accountability.tasks["task-a"]?.quality.findings).toEqual([]);
  expect(projection.accountability.tasks["task-a"]?.provenance.summary.coverage).toBe("unknown");
  expect(projection.accountability.usageSamples).toEqual(expect.arrayContaining([
    expect.objectContaining({ task: "task-a", execution: "exec", provider: "provider-a", model: "model-a", evidence: "event:one" }),
    expect.objectContaining({ task: null, execution: null, provider: "provider-a", evidence: "event:two" }),
  ]));
});
it("replaces a crashed owner's address and closes after external address removal", async () => {
  writeFileSync(
    path.join(dir, "web.json"),
    JSON.stringify({ host: "127.0.0.1", port: 1, version: 1 }),
    { mode: 0o600 },
  );
  gateway = await WebGateway.start(journal, dir);
  const address: unknown = JSON.parse(
    readFileSync(path.join(dir, "web.json"), "utf8"),
  );
  expect(address).toMatchObject({
    host: "127.0.0.1",
    port: gateway.port,
    version: 1,
  });
  expect(
    (await fetch(`http://127.0.0.1:${gateway.port}/v1/snapshot`)).status,
  ).toBe(401);
  unlinkSync(path.join(dir, "web.json"));
  await expect(gateway.close()).resolves.toBeUndefined();
  gateway = undefined;
});

it("authenticates browser, rejects forged origins/CSRF/approvals and requires snapshot after expired replay", async () => {
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const login = await fetch(`${base}/v1/session`, {
    method: "POST",
    headers: {
      origin: base,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const { csrf } = (await login.json()) as { csrf: string };
  expect((await fetch(`${base}/v1/snapshot`)).status).toBe(401);
  expect(
    (
      await fetch(`${base}/v1/snapshot`, {
        headers: { cookie, origin: "http://attacker.test" },
      })
    ).status,
  ).toBe(403);
  const snapshot = await fetch(`${base}/v1/snapshot`, { headers: { cookie } });
  expect(snapshot.status).toBe(200);
  expect(
    ((await snapshot.json()) as { coverage: { usage: string } }).coverage.usage,
  ).toBe("unavailable");
  const headers = { cookie, origin: base, "content-type": "application/json" };
  expect(
    (
      await fetch(`${base}/v1/approvals`, {
        method: "POST",
        headers,
        body: "{}",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(`${base}/v1/approvals`, {
        method: "POST",
        headers: { ...headers, "x-csrf-token": csrf },
        body: JSON.stringify({
          scope: {
            id: "g",
            revision: "r",
            taskId: "t",
            resource: "x",
            action: "external.publish",
            candidate: "c",
            planRevision: "p",
          },
          evidence: "click",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        }),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(`${base}/v1/updates`, {
        method: "POST",
        headers: { ...headers, "x-csrf-token": csrf },
        body: JSON.stringify({ after: 999 }),
      })
    ).status,
  ).toBe(409);
  const updates = await fetch(`${base}/v1/updates`, {
    method: "POST",
    headers: { ...headers, "x-csrf-token": csrf },
    body: JSON.stringify({ after: 0 }),
  });
  expect(updates.status).toBe(200);
  expect(((await updates.json()) as { freshness: string }).freshness).toBe(
    "unknown",
  );
  expect(
    (
      await fetch(`${base}/v1/logout`, {
        method: "POST",
        headers: { ...headers, "x-csrf-token": csrf },
      })
    ).status,
  ).toBe(200);
  expect(
    (await fetch(`${base}/v1/snapshot`, { headers: { cookie } })).status,
  ).toBe(401);
});
