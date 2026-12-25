import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  mkdirSync,
  renameSync,
  readFileSync,
  statSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { WebGateway } from "../src/web/gateway.js";
import { OPERATOR_CREDENTIAL_FILE } from "../src/ipc/gateway.js";

let dir: string, journal: Journal;
const token = "a".repeat(64);
const browserSession = {
  fetch: async () => ({ status: 401 }),
  clearInterval() {},
};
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

it("restores a private persisted session across restart and persists logout", async () => {
  gateway = await WebGateway.start(journal, dir);
  const login = await fetch(`http://127.0.0.1:${gateway.port}/v1/session`, {
    method: "POST",
    headers: { origin: `http://127.0.0.1:${gateway.port}`, authorization: `Bearer ${token}`, "content-type": "application/json" },
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const session = await login.json();
  expect(statSync(path.join(dir, "web.sessions.json")).mode & 0o777).toBe(0o600);
  await gateway.close();
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const restored = await fetch(`${base}/v1/session`, { headers: { cookie } });
  expect(restored.status).toBe(200);
  expect(await restored.json()).toEqual(session);
  expect((await fetch(`${base}/v1/snapshot`, { headers: { cookie } })).status).toBe(200);
  expect((await fetch(`${base}/v1/logout`, { method: "POST", headers: { cookie, origin: base } })).status).toBe(403);
  expect((await fetch(`${base}/v1/logout`, {
    method: "POST", headers: { cookie, origin: base, "x-csrf-token": session.csrf },
  })).status).toBe(200);
  await gateway.close();
  gateway = await WebGateway.start(journal, dir);
  expect((await fetch(`http://127.0.0.1:${gateway.port}/v1/session`, { headers: { cookie } })).status).toBe(401);
});

it("keeps logout retryable after a failed save and commits revocation across restart", async () => {
  gateway = await WebGateway.start(journal, dir);
  let base = `http://127.0.0.1:${gateway.port}`;
  const login = await fetch(`${base}/v1/session`, {
    method: "POST", headers: { origin: base, authorization: `Bearer ${token}`, "content-type": "application/json" },
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const { csrf } = await login.json() as { csrf: string };
  const logout = () => fetch(`${base}/v1/logout`, {
    method: "POST", headers: { origin: base, cookie, "x-csrf-token": csrf },
  });
  const saved = readFileSync(path.join(dir, "web.sessions.json"), "utf8");
  const sessionFile = path.join(dir, "web.sessions.json");
  const backup = `${sessionFile}.backup`;
  renameSync(sessionFile, backup);
  mkdirSync(sessionFile);
  try {
    const failed = await logout();
    expect(failed.status).toBe(400);
    expect(failed.headers.get("set-cookie")).toBeNull();
  } finally {
    rmSync(sessionFile, { recursive: true });
    renameSync(backup, sessionFile);
  }
  expect(readFileSync(path.join(dir, "web.sessions.json"), "utf8")).toBe(saved);
  expect((await fetch(`${base}/v1/session`, { headers: { cookie } })).status).toBe(200);
  await gateway.close();
  gateway = await WebGateway.start(journal, dir);
  base = `http://127.0.0.1:${gateway.port}`;
  expect((await fetch(`${base}/v1/session`, { headers: { cookie } })).status).toBe(200);
  expect((await logout()).status).toBe(200);
  await gateway.close();
  gateway = await WebGateway.start(journal, dir);
  expect((await fetch(`http://127.0.0.1:${gateway.port}/v1/session`, { headers: { cookie } })).status).toBe(401);
});

it.each([400, "network", 200, 401] as const)("only hides the dashboard after confirmed logout: %s", async (result) => {
  type Element = { hidden: boolean; textContent: string; addEventListener(event: string, handler: () => Promise<void>): void };
  const elements = new Map<string, Element>();
  let logout: (() => Promise<void>) | undefined;
  const document = {
    getElementById(id: string) {
      if (!elements.has(id)) elements.set(id, {
        hidden: id === "workspace", textContent: "",
        addEventListener(_event, handler) { if (id === "logout") logout = handler; },
      });
      return elements.get(id)!;
    },
    querySelectorAll: () => [],
  };
  const fetch = vi.fn(async (_url: string, _options?: RequestInit) => ({
    ok: true, status: 200, json: async () => ({ csrf: "restored" }),
  }));
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  await runInNewContext(`${script}\nrestoreSession()`, {
    document, fetch, clearInterval() {}, setInterval() { return 1; },
  });
  if (result === "network") fetch.mockRejectedValueOnce(new Error("offline"));
  else fetch.mockResolvedValueOnce({ ok: result === 200, status: result, json: async () => ({ csrf: "restored" }) });
  await logout!();
  const confirmed = result === 200 || result === 401;
  expect(document.getElementById("workspace").hidden).toBe(confirmed);
  expect(document.getElementById("login").hidden).toBe(!confirmed);
  if (!confirmed) {
    expect(document.getElementById("connection").textContent).toContain("Logout not confirmed");
    await logout!();
    expect(document.getElementById("workspace").hidden).toBe(true);
    expect(fetch.mock.calls.at(-1)?.[1]?.headers).toEqual({ "X-CSRF-Token": "restored" });
  }
});

it.each(["expired", "rotated", "removed"])("rejects a persisted session when %s", async (reason) => {
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const login = await fetch(`${base}/v1/session`, {
    method: "POST", headers: { origin: base, authorization: `Bearer ${token}`, "content-type": "application/json" },
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  await gateway.close();
  if (reason === "expired") {
    const file = path.join(dir, "web.sessions.json");
    const sessions = JSON.parse(readFileSync(file, "utf8"));
    sessions[0][1].expires = Date.now() - 1;
    writeFileSync(file, JSON.stringify(sessions));
  } else if (reason === "removed") {
    unlinkSync(path.join(dir, OPERATOR_CREDENTIAL_FILE));
  } else {
    writeFileSync(path.join(dir, OPERATOR_CREDENTIAL_FILE), JSON.stringify({ principal: "operator", token: "b".repeat(64) }));
  }
  gateway = await WebGateway.start(journal, dir);
  for (const endpoint of ["/v1/session", "/v1/snapshot"]) {
    expect((await fetch(`http://127.0.0.1:${gateway.port}${endpoint}`, { headers: { cookie } })).status).toBe(401);
  }
});

it("restores the dashboard after reload without submitting credentials", async () => {
  const elements = new Map<string, { hidden: boolean; textContent: string; addEventListener(): void }>();
  const getElementById = (id: string) => {
    if (!elements.has(id)) elements.set(id, { hidden: id === "workspace", textContent: "", addEventListener() {} });
    return elements.get(id)!;
  };
  let poll: (() => Promise<void>) | undefined;
  const fetch = vi.fn(async (url: string, _options?: RequestInit) => url === "/v1/session"
    ? { ok: true, status: 200, json: async () => ({ csrf: "restored" }) }
    : { ok: true, status: 200, json: async () => ({ coverage: { usage: "partial", qualityAudit: "unknown" } }) });
  const context = {
    document: { getElementById, querySelectorAll: () => [] }, fetch,
    clearInterval() {}, setInterval(callback: () => Promise<void>) { poll = callback; return 1; },
  };
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  await runInNewContext(`${script}\nrestoreSession()`, context);
  expect(getElementById("login").hidden).toBe(true);
  expect(getElementById("workspace").hidden).toBe(false);
  expect(getElementById("connection").textContent).toBe("Connected · freshness unknown");
  expect(getElementById("evidence-state").textContent).toBe("Usage partial · Audit unknown");
  fetch.mockRejectedValueOnce(new Error("daemon restarting"));
  await poll!();
  expect(getElementById("workspace").hidden).toBe(false);
  await poll!();
  expect(getElementById("connection").textContent).toBe("Connected · freshness unknown");
  expect(fetch.mock.calls.every(([, options]) => !new Headers(options?.headers).has("Authorization"))).toBe(true);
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
    { ...browserSession, document, input: { details: { links: [], gaps: [] }, observations } },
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

it("maps recorded sessions to observed panes only as strongly as their evidence allows", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = {
    getElementById: () => ({ addEventListener() {} }),
    querySelectorAll: () => [],
  };
  const locate = (link: object, state = "healthy") => runInNewContext(
    `${script}\nlocateLink(link, sources)?.match ?? null`,
    { ...browserSession, document, link, sources: [{ state, observation: {
      coreExternalId: "core-a",
      panes: [{ id: "pane-a", terminal: "t1" }],
      terminals: [{ address: "t1", created_ms: 100, foreground: { pid: 7 } }],
    } }] },
  ) as string | null;
  const dispatch = { core: "core-a", terminal: "t1", incarnation: "100" };
  expect(locate(dispatch)).toBe("terminal incarnation matched");
  expect(locate(dispatch, "degraded")).toBe("terminal incarnation matched · last known inventory");
  expect(locate({ ...dispatch, incarnation: "99" })).toBeNull();
  expect(locate({ ...dispatch, core: "core-b" })).toBeNull();
  expect(locate({ ...dispatch, terminal: "t2" })).toBeNull();
  expect(locate({ terminal: "t1", pid: 7 })).toBe("foreground PID matched");
  expect(locate({ terminal: "t1", pid: 8 })).toContain("session not confirmed");
  expect(locate({ terminal: "t1", pid: null })).toContain("session not confirmed");
});

it("flags active tasks without a located terminal only when their Core is reconciled", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const link = { source: "dispatch", task_id: "t1", role: "coordinator", core: "core-a", terminal: "gone", incarnation: "100", provider: "omp", recorded_at: "2026-12-25T00:00:00Z" };
  const render = (view: string, links: object[], source: object = {}, state = "active") => runInNewContext(
    `${script}\nsnapshot = input; ${view}()`,
    { ...browserSession, document, input: {
      tasks: [{ id: "t1", state }], coverage: {}, details: { links },
      observations: [{ state: "healthy", observation: {
        coreExternalId: "core-a", reconciliation: "reconciled", terminalHealth: "healthy", topologyHealth: "healthy",
        lastObservedAt: "2026-12-25T01:00:00Z",
        panes: [{ id: "pane-a", workspace: "space-a", tab: "tab-a", terminal: "here" }],
        terminals: [{ address: "here", created_ms: 100 }],
      }, ...source }],
    } },
  ) as string;
  const flagged = "Active tasks without a located terminal";
  const unchecked = "Active tasks not checked for a terminal";
  const here = { ...link, terminal: "here" };

  expect(render("renderOverview", [link])).toContain(flagged);
  expect(render("renderOverview", [link])).toContain("Check terminals");
  for (const html of [
    render("renderOverview", [link], { state: "degraded" }),
    render("renderOverview", [{ ...link, core: "core-b" }]),
  ]) {
    expect(html).not.toContain(flagged);
    expect(html).toContain(unchecked);
  }
  for (const html of [
    render("renderOverview", [here, link]),
    render("renderOverview", [{ ...link, detached_at: "2026-12-25T00:30:00Z" }]),
    render("renderOverview", [{ ...link, source: "observed session" }]),
    render("renderOverview", [link], {}, "accepted"),
    render("renderOverview", []),
  ]) {
    expect(html).not.toContain(flagged);
    expect(html).not.toContain(unchecked);
  }

  expect(render("renderTopology", [link])).toContain("needs checking");
  expect(render("renderTopology", [link], { state: "degraded" })).toContain("observer not ready");
  const historical = render("renderTopology", [link], {}, "accepted");
  expect(historical).not.toContain("needs checking");
  expect(historical).toContain("Other unmatched records · 1");

  expect(render("renderTasks", [here])).toContain("space-a / tab-a / pane-a");
  expect(render("renderTasks", [here])).toContain("terminal incarnation matched · last observed 2026-12-25T01:00:00Z");
  expect(render("renderTasks", [link])).toContain("Not located");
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

it("labels first-prompt intake as unverified on the task detail surface", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const html = runInNewContext(
    `${script}\nsnapshot = input; renderTasks()`,
    { ...browserSession, document, input: { tasks: [{ id: "omp:example", state: "intake", brief_revision: "r1" }], rooms: [], details: { contracts: [{ task_id: "omp:example", revision: "r1", contract: { objective: "Review deployment" } }] } } },
  );
  expect(html).toContain("Review deployment");
  expect(html).toContain("Unverified OMP input");
  expect(html).toContain("no coordinator, dispatch grant or owned terminal");
});
it("renders selected task detail from its current contract and escapes observed evidence", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8").replace("void restoreSession();", "");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const html = runInNewContext(
    `${script}\nsnapshot = input; selectedTask = "missing"; renderTasks()`,
    { ...browserSession, document, input: {
      tasks: [{ id: "task-a", state: "active", brief_revision: "r2", accepting_lead: "lead" }],
      rooms: [{ id: "room-a", task_id: "task-a", lifecycle: "registered", coordinator_id: "coordinator" }],
      details: {
        contracts: [
          { task_id: "task-a", revision: "r1", contract: { objective: "Old objective" } },
          { task_id: "task-a", revision: "r2", contract: { objective: "Review <deployment>", artifacts: ["report.md"] } },
        ],
        members: [{ room_id: "room-a", actual_identity: "agent-a", role: "Peer" }],
        dependencies: [{ task_id: "task-a", depends_on: "task-b" }],
        progress: [{ task_id: "task-a", created_at: "2026-12-23T10:00:00Z", state: "reviewing", evidence: "Found <script>alert(1)</script>" }],
      },
    } },
  ) as string;
  expect(html).toContain("Review &lt;deployment&gt;");
  expect(html).not.toContain("Old objective");
  expect(html).toContain("report.md");
  expect(html).toContain("task-b");
  expect(html).toContain("agent-a");
  expect(html).toContain("Found &lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain('value="task-a" selected');
});

it("renders retained provenance evidence in Quality & audit without inventing findings or assessments", () => {
  const { taskId } = journal.intakeOmpTask("session-quality", "Review deployment");
  const base = {
    sessionId: "session-quality", epoch: "epoch-quality",
    observedAt: "2026-12-24T10:00:00.000Z",
  };
  journal.observeOmpSession({
    ...base, sequence: 1, kind: "session", cwd: dir,
    instructions: [{ path: "AGENTS.md", hash: "abc", scope: dir }],
  });
  journal.observeOmpSession({
    ...base, sequence: 2, kind: "tool", toolCallId: "call-1", toolName: "read",
    startedAt: "2026-12-24T10:00:01.000Z", endedAt: "2026-12-24T10:00:02.000Z",
    outcome: "success",
  });
  journal.observeOmpSession({
    ...base, sequence: 3, kind: "tool", toolCallId: "call-2", toolName: "grep",
    startedAt: "2026-12-24T10:00:03.000Z", endedAt: "2026-12-24T10:00:04.000Z",
    outcome: "failure",
  });
  const snapshot = journal.webSnapshot() as {
    accountability: {
      tasks: Record<string, {
        provenance: { summary: { coverage: string } };
      }>;
    };
    coverage: { qualityAudit: string };
  };
  expect(snapshot.coverage.qualityAudit).toBe("partial");
  expect(snapshot.accountability.tasks[taskId]?.provenance.summary.coverage).toBe("partial");
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const html = runInNewContext(
    `${script}\nsnapshot = input; filters["filter-task"] = taskId; renderQuality()`,
    { ...browserSession, document, input: snapshot, taskId },
  ) as string;
  expect(html).toContain(`${taskId} · quality unknown · provenance partial`);
  expect(html).toContain("Observed calls 2 / denominator 2");
  expect(html).toContain('<span class="quality-status healthy">pass</span>');
  expect(html).toContain('<span class="quality-status failed">fail</span>');
  expect(html).toContain("<strong>1/2</strong>");
  expect(html).toContain("read · tool_execution");
  expect(html).toContain("Interactive-session evidence is partial observation");
  expect(html).toContain("No retained quality findings or decisions; quality coverage unknown.");
  expect(html).toContain("No findings retained");
  expect(html).toContain("No decisions retained");
  expect(html).toContain("No compliance assessments retained");
  expect(html).toContain("No effectiveness assessments retained");
});

it("counts source-only provenance as quality/audit coverage", () => {
  const { taskId } = journal.intakeOmpTask("session-source", "Review deployment");
  journal.executionProvenance.record({
    kind: "source", subject: "rule-1", instructionKind: "rule",
    reference: "AGENTS.md", hash: "abc", scope: dir,
    task: taskId, briefRevision: "r1", source: "test",
    evidence: "source-test", observedAt: "2026-12-24T10:00:00.000Z",
    coverage: "partial",
  });
  const snapshot = journal.webSnapshot() as {
    coverage: { qualityAudit: string };
    accountability: { tasks: Record<string, { provenance: { summary: { coverage: string } } }> };
  };
  expect(snapshot.accountability.tasks[taskId]?.provenance.summary.coverage).toBe("partial");
  expect(snapshot.coverage.qualityAudit).toBe("partial");
});

it("distinguishes observed interactive session evidence from plain intake", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const html = runInNewContext(
    `${script}\nsnapshot = input; renderTasks()`,
    { ...browserSession, document, input: {
      tasks: [{ id: "omp:observed", state: "intake", brief_revision: "r1", accepting_lead: null }],
      rooms: [{ id: "room:omp:observed", task_id: "omp:observed", lifecycle: "created", coordinator_id: null }],
      details: {
        contracts: [{ task_id: "omp:observed", revision: "r1", contract: { objective: "Review <deployment>" } }],
        progress: [{
          task_id: "omp:observed", state: "observed_session", created_at: "2026-12-24T10:00:00Z",
          evidence: "Interactive OMP session observed; coverage partial; no coordinator, grant or Human approval inferred",
        }],
      },
      accountability: {
        tasks: {
          "omp:observed": {
            provenance: {
              summary: { observedCalls: 1, denominator: 1, observedAttempts: 1, coverage: "unknown" },
              calls: [{
                tool: "read", operation: "tool_execution", subject: "call-1", source: "omp-observed-v1",
                evidence: "omp-observed:session:epoch:2", observed_at: "2026-12-24T10:00:01Z", coverage: "observed",
              }],
              attempts: [], sources: [], exposures: [], claims: [], compliance: [], effectiveness: [],
            },
          },
        },
      },
    } },
  ) as string;
  expect(html).toContain("Review &lt;deployment&gt;");
  expect(html).toContain("Observed interactive OMP session");
  expect(html).toContain("partial coverage");
  expect(html).toContain("No coordinator, dispatch grant, owned terminal, Human approval or acceptance is inferred");
  expect(html).toContain("Interactive-session evidence is partial observation, not proof of an authorized dispatch task.");
  expect(html).toContain("Outside a run / unknown");
  expect(html).not.toContain("Unverified OMP input");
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
  const html = runInNewContext(`${script}\nsnapshot = input; renderTasks()`, { ...browserSession, document, input: snapshot }) as string;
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
it("keeps usage filter facets and representative samples within the bounded projection", () => {
  const oldTask = journal.intakeOmpTask("session-old", "Old task").taskId;
  const newTask = journal.intakeOmpTask("session-new", "New task").taskId;
  const record = (task: string, nativeSession: string, index: number, execution: string, model: string) =>
    journal.usage.record({
      schemaVersion: 1,
      provider: "omp",
      nativeSession,
      sourceSample: `sample-${index}`,
      epoch: "epoch",
      sequence: index,
      observedAt: "2026-12-24T11:00:00.000Z",
      semantics: "delta",
      counters: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
      attribution: {
        taskId: task,
        assignmentId: `assignment-${nativeSession}`,
        executionId: execution,
        briefRevision: "r1",
        evidence: `evidence-${nativeSession}-${index}`,
      },
      cost: {
        kind: "billed",
        amountMicros: 100,
        currency: "USD",
        model,
        evidence: `cost-${nativeSession}-${index}`,
      },
      evidence: `event-${nativeSession}-${index}`,
      coverage: "partial",
    });
  record(oldTask, "old-session", 0, "exec-old", "model-old");
  for (let index = 0; index < 260; index++)
    record(newTask, "new-session", index, "exec-new", "model-new");
  const snapshot = journal.webSnapshot() as unknown as {
    accountability: {
      usageFacets: Record<string, string[]>;
      usageSamples: { task: string | null; execution: string | null; model: string | null }[];
      limits: { usageSamples: boolean };
    };
  };
  expect(snapshot.accountability.usageSamples).toHaveLength(256);
  expect(snapshot.accountability.limits.usageSamples).toBe(true);
  expect(snapshot.accountability.usageSamples).toEqual(expect.arrayContaining([
    expect.objectContaining({ task: oldTask, execution: "exec-old", model: "model-old" }),
    expect.objectContaining({ task: newTask, execution: "exec-new", model: "model-new" }),
  ]));
  expect(snapshot.accountability.usageFacets).toEqual({
    task: [oldTask, newTask].sort(),
    execution: ["exec-new", "exec-old"],
    provider: ["omp"],
    model: ["model-new", "model-old"],
  });
});

it("derives Overview badges from recorded state", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const render = (input: object) => runInNewContext(
    `${script}\nsnapshot = input; renderOverview()`,
    { ...browserSession, document, input: { cursor: 42, details: {}, ...input } },
  ) as string;
  const tasks = [{ id: "t1", state: "ready" }];
  const pending = { expires_at: "2999-01-01T00:00:00.000Z" };
  expect(render({ tasks, coverage: { attentionTruncated: false } })).toContain("All recorded tasks");
  expect(render({ tasks, coverage: { attentionTruncated: true } })).toContain("List may be incomplete");
  const clear = render({ tasks });
  expect(clear).toContain('<span class="signal healthy">No blockers</span>');
  expect(clear).toContain('<span class="signal unknown">0/4 healthy</span>');
  expect(clear).toMatch(/Journal cursor<\/strong><\/div><span>42</);
  expect(render({ tasks: [{ id: "t1", state: "blocked" }] })).toContain("Needs attention");
  for (const [input, label] of [
    [{ tasks, decisions: [pending] }, "Approvals pending"],
    [{ tasks, coverage: { attentionTruncated: true } }, "Incomplete projection"],
    [{ tasks: [] }, "No tasks recorded"],
  ] as const) {
    const html = render(input);
    expect(html).toContain(label);
    expect(html).not.toContain("No blockers");
  }
  const observations = [{ state: "healthy" }];
  expect(render({ tasks, observations, coverage: { topology: "healthy", usage: "partial", qualityAudit: "partial" } }))
    .toContain('<span class="signal partial">2/4 healthy</span>');
  expect(render({ tasks, observations, coverage: { topology: "healthy", usage: "healthy", qualityAudit: "healthy" } }))
    .toContain('<span class="signal healthy">4/4 healthy</span>');
});

it("renders usage filter options from the full facet projection", () => {
  const script = readFileSync(new URL("../src/web/dashboard.js", import.meta.url), "utf8");
  const document = { getElementById: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  const html = runInNewContext(
    `${script}\nsnapshot = input; renderUsage()`,
    { ...browserSession, document, input: {
      accountability: {
        usageFacets: {
          task: ["task-old"],
          execution: ["exec-old"],
          provider: ["omp"],
          model: ["kz/room-peer"],
        },
        usageSamples: [],
        tasks: {},
      },
      usage: {},
    } },
  ) as string;
  expect(html).toContain('<option value="task-old"');
  expect(html).toContain('<option value="exec-old"');
  expect(html).toContain('<option value="omp"');
  expect(html).toContain('<option value="kz/room-peer"');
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
