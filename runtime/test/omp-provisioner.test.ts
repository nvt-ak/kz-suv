import { afterAll, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../src/persistence/journal.js";
import { OmpProvisioner, assignmentText, provisionSchema } from "../src/provider/omp-provisioner.js";
import type { DaemonHandle } from "../src/daemon.js";
const dir = mkdtempSync(join(tmpdir(), "omp-provision-test-"));
const journal = new Journal({ file: join(dir, "journal.db"), busyTimeoutMs: 100 });
afterAll(() => { journal.close(); rmSync(dir, { recursive: true, force: true }); });
it("projects the provisioned brief and admits only a bound native coordinator", () => {
  const file = join(dir, "intake.db");
  const j = new Journal({ file, busyTimeoutMs: 100 });
  const db = new DatabaseSync(file);
  try {
    const task = "demo-task", room = "demo-room", workflow = "demo-workflow", revision = "r1";
    const contract = {
      task, room, workflow, revision, objective: "Inspect dashboard task detail",
      scope: "Dedicated worktree", constraints: "Read only", dependencies: [],
      artifacts: [], acceptance: "Explicit review", completion: "Report result",
      capabilities: ["omp"], retryLimit: 0, author: "operator", source: "Authenticated provision request",
    };
    expect(() => j.createDispatchTask("wrong-workflow", "wrong-task", "wrong-room", revision, "operator", contract)).toThrow("Provision contract does not match task");
    expect(db.prepare("SELECT count(*) AS n FROM tasks").get()?.n).toBe(0);
    j.createDispatchTask(workflow, task, room, revision, "operator", contract);
    const initial = j.webSnapshot();
    expect(initial.tasks).toEqual(expect.arrayContaining([expect.objectContaining({ id: task, state: "active" })]));
    expect(initial.details.contracts).toEqual(expect.arrayContaining([expect.objectContaining({ task_id: task, revision, contract })]));
    expect(initial.details.progress).toEqual(expect.arrayContaining([expect.objectContaining({ task_id: task, state: "registered" })]));
    const plan = { taskId: task, revision, candidate: "candidate:demo", obligations: [], author: "operator", acceptingLead: "operator", source: "authenticated operator", reason: "Assignment requires separate review", authorityEvidence: "Human grant" };
    expect(() => j.policy.recordPlan({ ...plan, revision: "plan:other" })).toThrow("Review plan requires operative contract revision");
    j.policy.recordPlan(plan);
    expect(j.policy.currentPlan(task, revision)).toMatchObject({ revision, candidate: plan.candidate });
    const daemon = j.ownership.acquireDaemon("demo-owner");
    j.ownership.enableDispatch(daemon, "Bound native OMP session verified");
    expect(() => j.rooms.handover(daemon, room, "coordinator:demo")).toThrow("Active coordinator member required");
    db.exec("INSERT INTO machines(id,name) VALUES('machine','demo'); INSERT INTO core_instances(id,machine_id,external_id) VALUES('core','machine','core');");
    j.registerDispatchTerminal("machine", "demo", "core", "core", "terminal", "terminal-external", "1");
    const identity = { sessionId: "native-session", terminal: "terminal-external", pid: process.pid, cwd: dir };
    expect(() => j.registerDispatchCoordinator({ room, member: "coordinator:demo", session: "native:demo", terminal: "missing", machine: "machine", identity })).toThrow();
    expect(() => j.registerDispatchCoordinator({ room, member: "coordinator:demo", session: "native:demo", terminal: "terminal", machine: "machine", identity: { ...identity, terminal: "another-terminal" } })).toThrow();
    expect(db.prepare("SELECT count(*) AS n FROM room_members").get()?.n).toBe(0);
    j.registerDispatchCoordinator({ room, member: "coordinator:demo", session: "native:demo", terminal: "terminal", machine: "machine", identity });
    const fence = j.rooms.handover(daemon, room, "coordinator:demo");
    expect(() => j.ownership.assertDispatch(fence)).not.toThrow();
    expect(db.prepare("SELECT role,provider_session_id FROM room_members WHERE room_id=?").get(room)).toMatchObject({ role: "coordinator", provider_session_id: "native:demo" });
    expect(j.webSnapshot().details.members).toEqual(expect.arrayContaining([expect.objectContaining({ room_id: room, role: "coordinator", provider_session_id: "[REDACTED]" })]));
  } finally { db.close(); j.close(); }
});

it("rejects invalid workspace before task creation and launch; intake is atomic", async () => {
  let launches = 0;
  const service = new OmpProvisioner(journal, () => ({ launchOmp() { launches++; throw Error("unexpected launch"); } } as unknown as DaemonHandle));
  const request = { idempotencyKey: "one", taskId: "task", revision: "r1", brief: "Implement task", repository: dir, cwd: dir, base: "HEAD", branch: "task/assigned", instructions: [join(dir, "instructions.md")], sourceTerminal: "source", model: "model", authorityEvidence: "Human grant" };
  await expect(service.provision(request, "human")).rejects.toThrow();
  expect(launches).toBe(0);
  expect(() => journal.createDispatchTask("w", "task", "r", "v1", "lead")).not.toThrow();
  expect(() => journal.createDispatchTask("w2", "task", "r2", "v1", "lead")).toThrow();
  expect(() => journal.createDispatchTask("w2", "task2", "r2", "v1", "lead")).not.toThrow();
  expect(provisionSchema.safeParse({ ...request, shell: "unsafe override" }).success).toBe(false);
});
it("sends pinned instructions and declared terms to the worker without changing stored requests", () => {
  const legacy = { idempotencyKey: "terms", taskId: "terms-task", revision: "r1", brief: "Inspect usage", repository: dir, cwd: dir, base: "HEAD", branch: "task/terms", instructions: [join(dir, "instructions.md")], sourceTerminal: "source", model: "model", authorityEvidence: "Human grant" };
  const parsed = provisionSchema.parse(legacy);
  // Retained receipts store this exact serialization; a default would turn their replay into a conflict.
  expect(JSON.stringify(parsed)).toBe(JSON.stringify(legacy));
  const pins = [{ path: "/work/guide.md" }, { path: "/work/rules.md" }];
  const plain = assignmentText(parsed, pins);
  const [brief, acknowledgment, pinned, ...rest] = plain.split("\n\n");
  expect(brief).toBe("Inspect usage");
  expect(acknowledgment).toMatch(/^Acknowledgment \(before any tool call, .+\):\n/);
  expect(acknowledgment!.split("\n").slice(1)).toEqual(["- Task: terms-task", "- Revision: r1", `- Scope: the brief above, in ${dir}`]);
  expect(pinned).toMatch(/^Pinned instructions \(.+\):\n- \/work\/guide\.md:raw\n- \/work\/rules\.md:raw$/);
  expect(rest).toEqual([]);
  expect(assignmentText(provisionSchema.parse({ ...legacy, artifacts: [] }), pins)).toBe(plain);
  expect(assignmentText(provisionSchema.parse({ ...legacy, artifacts: ["report.md", "log.txt"], acceptance: "Cites file:line", completion: "Findings reported" }), pins))
    .toBe(`${plain}\n\nDeclared artifacts:\n- report.md\n- log.txt\n\nAcceptance criteria:\nCites file:line\n\nCompletion:\nFindings reported`);
  for (const invalid of [{ artifacts: [" "] }, { artifacts: Array(33).fill("a") }, { acceptance: "" }, { completion: " " }])
    expect(provisionSchema.safeParse({ ...legacy, ...invalid }).success).toBe(false);
});
it("replays durable uncertain receipts without launching and rejects changed briefs", async () => {
  let launches = 0;
  const service = new OmpProvisioner(journal, () => ({ launchOmp() { launches++; throw Error("unexpected launch"); } } as unknown as DaemonHandle));
  const request = { idempotencyKey: "duplicate", taskId: "other-task", revision: "r1", brief: "Implement task", repository: dir, cwd: dir, base: "HEAD", branch: "task/assigned", instructions: [join(dir, "instructions.md")], sourceTerminal: "source", model: "model", authorityEvidence: "Human grant" };
  const key = createHash("sha256").update(JSON.stringify(["human", request.idempotencyKey])).digest("hex");
  const state = { contract: JSON.stringify(provisionSchema.parse(request)), status: "uncertain", taskId: request.taskId };
  journal.ingest({ id: "uncertain-receipt", aggregateId: `omp-provision:${key}`, aggregateSequence: 1, sourceId: "human", connectionEpoch: "local", lifetime: "unknown", observedAt: new Date().toISOString(), payloadVersion: 1, payload: state }, { version: 1, state });
  expect(await service.provision(request, "human")).toEqual(state);
  await expect(service.provision({ ...request, brief: "Changed task" }, "human")).rejects.toThrow("idempotency conflict");
  expect(launches).toBe(0);
});
it("marks interrupted intake uncertain and refuses new work after drain", async () => {
  const service = new OmpProvisioner(journal, () => { throw Error("must not launch"); });
  const request = { idempotencyKey: "interrupted", taskId: "interrupted-task", revision: "r1", brief: "Implement task", repository: dir, cwd: dir, base: "HEAD", branch: "task/assigned", instructions: [join(dir, "instructions.md")], sourceTerminal: "source", model: "model", authorityEvidence: "Human grant" };
  const key = createHash("sha256").update(JSON.stringify(["human", request.idempotencyKey])).digest("hex");
  const state = { contract: JSON.stringify(provisionSchema.parse(request)), status: "provisioning", taskId: request.taskId };
  journal.ingest({ id: "interrupted-receipt", aggregateId: `omp-provision:${key}`, aggregateSequence: 1, sourceId: "human", connectionEpoch: "local", lifetime: "unknown", observedAt: new Date().toISOString(), payloadVersion: 1, payload: state }, { version: 1, state });
  journal.recoverAttempts();
  expect(journal.snapshot(`omp-provision:${key}`)?.state).toMatchObject({ status: "uncertain" });
  expect(await service.provision(request, "human")).toMatchObject({ status: "uncertain" });
  expect(journal.snapshot(`omp-provision:${key}`)?.version).toBe(2);
  await service.drain();
  await expect(service.provision(request, "human")).rejects.toThrow("shutting down");
});
