import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { resourceIdentity, type Resource, type ResourceLease, type WorkerBinding, type WorkspacePreparation } from "../src/persistence/resources.js";
import type { DispatchFence } from "../src/persistence/ownership.js";
import { activate, command as nonWorkspaceCommand, recordAuthority, register, sendContract } from "./policy-fixture.js";

const command = { ...nonWorkspaceCommand, action: "task.dispatch" as const };

let dir: string, file: string, repo: string, head: string, journal: Journal, fence: DispatchFence, other: DispatchFence;
const worker: WorkerBinding = { writer: "writer-A", terminal: command.terminalId, incarnation: command.incarnation, runEvidence: command.runEvidence };
const nextWorker = { ...worker, writer: "writer-B", runEvidence: "next verified run" };
function git(cwd: string, ...args: string[]) {
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz14-owned-")); file = path.join(dir, "db"); repo = path.join(dir, "repo");
  mkdirSync(repo); git(repo, "init", "-b", "main"); git(repo, "config", "user.name", "Fixture"); git(repo, "config", "user.email", "fixture@example.invalid");
  writeFileSync(path.join(repo, "source.txt"), "base\n");
  writeFileSync(path.join(repo, "INSTRUCTIONS.md"), "fixture instructions\n");
  git(repo, "add", "."); git(repo, "commit", "-m", "fixture"); head = git(repo, "rev-parse", "HEAD");
  journal = new Journal({ file, busyTimeoutMs: 5 }); register(file); fence = activate(journal);
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON;
    INSERT INTO tasks VALUES('task2','workflow','active','r1',NULL);
    INSERT INTO rooms(id,task_id,lifecycle) VALUES('room2','task2','active');`); db.close();
  other = journal.ownership.acquireCoordinator(fence.daemon, "room2", "other coordinator");
});
afterEach(() => { journal.close(); rmSync(dir, { recursive: true, force: true }); });
function preparation(id = "workspace", overrides: Partial<WorkspacePreparation> = {}): WorkspacePreparation {
  return { id, kind: "code", taskRevision: "r1", worker, repositories: [{ repository: repo, cwd: path.join(dir, id), base: head, branch: id, create: true }],
    artifacts: path.join(dir, `${id}-artifacts`), resources: [], instructions: [path.join(repo, "INSTRUCTIONS.md")], setupEvidence: "fixture has no dependency installation; Git/Node verified", acknowledgment: "worker acknowledges task r1 and absolute cwd", ...overrides };
}
function disposition(lease: ResourceLease) {
  return { generation: lease.generation, worker: lease.worker, kind: "stopped" as const, verifier: "fixture process observer", evidence: "specific prior worker run exited" };
}

it("T12: rejects shared writable checkout, path aliases/children, even within the same task and different files", () => {
  const checkout: Resource = { kind: "worktree", path: repo };
  const owned = journal.resources.acquire(fence, checkout, "write", worker);
  expect(() => journal.resources.acquire(fence, checkout, "write", nextWorker)).toThrow(/conflict/);
  symlinkSync(repo, path.join(dir, "alias"));
  expect(() => journal.resources.acquire(other, { kind: "worktree", path: path.join(dir, "alias") }, "write", nextWorker)).toThrow(/conflict/);
  expect(() => journal.resources.acquire(other, { kind: "cache", path: path.join(repo, "generated") }, "write", nextWorker)).toThrow(/conflict/);
  expect(() => journal.resources.acquire(other, checkout, "read", nextWorker)).toThrow(/conflict/);
  expect(() => journal.ownership.reassignResource(fence, owned.key, "bypass", { generation: 1, evidence: "expired lease" })).toThrow(/ResourceRegistry/);
  const db = new DatabaseSync(file);
  expect(db.prepare("SELECT count(*) AS count FROM resource_ownership WHERE state='held'").get()?.count).toBe(1); db.close();
});

it("T12: allows separate worktrees from one repo without a repo-wide lock and reserves non-file resources globally", () => {
  const first = journal.resources.prepare(fence, preparation("one"));
  const second = journal.resources.prepare(other, preparation("two"));
  expect(first.repositories[0]?.commonDirectory).toBe(second.repositories[0]?.commonDirectory);
  expect(first.repositories[0]?.cwd).not.toBe(second.repositories[0]?.cwd);
  const shared: Resource[] = [
    { kind: "port", host: "localhost", port: 38123, protocol: "tcp" },
    { kind: "database", path: path.join(dir, "shared-db") },
    { kind: "service", authority: "test-host", scope: "/services/test" },
    { kind: "cache", path: path.join(dir, "shared-cache") },
    { kind: "external", authority: "fixture.invalid", scope: "/project" },
  ];
  for (const resource of shared) {
    journal.resources.acquire(fence, resource, "write", worker);
    expect(() => journal.resources.acquire(other, resource, "write", nextWorker)).toThrow(/conflict/);
  }
  expect(() => journal.resources.acquire(other, { kind: "external", authority: "fixture.invalid", scope: "/project/child" }, "write", nextWorker)).toThrow(/conflict/);
  expect(() => journal.resources.acquire(other, { kind: "port", host: "127.0.0.1", port: 38123, protocol: "tcp" }, "write", nextWorker)).toThrow(/conflict/);
  journal.resources.acquire(other, { kind: "port", host: "localhost", port: 38124, protocol: "tcp" }, "write", nextWorker);
  expect(git(repo, "branch", "--show-current")).toBe("main");
});

it("T19: lease expiry, disconnect, quarantine and reopen never release an old writer; verified handover fences stale receipts", () => {
  const resource: Resource = { kind: "cache", path: path.join(dir, "cache") };
  const lease = journal.resources.acquire(fence, resource, "write", worker);
  const db = new DatabaseSync(file); db.prepare("UPDATE resource_ownership SET lease_until=? WHERE id=?").run("2000-01-01", lease.id); db.close();
  journal.resources.markUnknown(fence, lease, "worker disconnected", true);
  journal.close(); journal = new Journal({ file, busyTimeoutMs: 5 });
  expect(() => journal.resources.acquire(other, resource, "write", nextWorker)).toThrow(/conflict/);
  expect(() => journal.resources.handover(other, lease, nextWorker, { ...disposition(lease), evidence: "" }, "ack")).toThrow(/disposition/);
  expect(() => journal.resources.handover(other, lease, nextWorker, { ...disposition(lease), worker: { ...worker, runEvidence: "wrong run" } }, "ack")).toThrow(/disposition/);
  expect(() => journal.resources.handover(other, lease, nextWorker, disposition(lease), "")).toThrow(/acknowledgment/);
  const replacement = journal.resources.handover(other, lease, nextWorker, disposition(lease), "new writer acknowledges scope");
  expect(replacement.generation).toBe(2); expect(replacement.room).toBe(other.room);
  expect(() => journal.resources.releaseVerified(fence, lease, disposition(lease))).toThrow(/Stale/);
  expect(() => journal.resources.acquire(fence, resource, "write", worker)).toThrow(/conflict/);
  journal.resources.releaseVerified(other, replacement, disposition(replacement));
  expect(journal.resources.acquire(fence, resource, "write", worker).generation).toBe(3);
});

it("requires dedicated root/base/branch and preserves occupied dirty inputs without reset, stash or cleanup", () => {
  writeFileSync(path.join(repo, "source.txt"), "human dirty input\n");
  expect(() => journal.resources.prepare(fence, preparation("original", { repositories: [{ repository: repo, cwd: repo, base: head }] }))).toThrow(/dedicated/);
  expect(readFileSync(path.join(repo, "source.txt"), "utf8")).toBe("human dirty input\n");
  const candidate = preparation("dirty");
  const ready = journal.resources.prepare(fence, candidate);
  writeFileSync(path.join(ready.repositories[0]!.cwd, "source.txt"), "owned dirty task change\n");
  expect(() => journal.resources.prepare(other, preparation("reuse", { repositories: [{ ...candidate.repositories[0]!, create: false }] }))).toThrow(/conflict/);
  const lease = ready.leases[0]!;
  journal.resources.releaseVerified(fence, lease, disposition(lease));
  const reused = journal.resources.prepare(fence, preparation("continuation", { repositories: [{ ...candidate.repositories[0]!, create: false }] }));
  expect(reused.repositories[0]?.status).toContain("source.txt");
  expect(readFileSync(path.join(reused.repositories[0]!.cwd, "source.txt"), "utf8")).toBe("owned dirty task change\n");
});

it("pins shared read-only candidates, supports docs/conversation without new folders and groups multiple repos", () => {
  const input = preparation("reader", { kind: "read", repositories: [{ repository: repo, cwd: repo, base: head }] });
  const one = journal.resources.prepare(fence, input);
  const two = journal.resources.prepare(other, { ...input, id: "reader2", artifacts: path.join(dir, "reader2-artifacts") });
  expect(one.candidate).toBe(two.candidate);
  expect(() => journal.resources.acquire(other, { kind: "worktree", path: repo }, "write", nextWorker)).toThrow(/conflict/);
  const docs = journal.resources.prepare(fence, preparation("docs", { kind: "docs", repositories: [] }));
  const conversation = journal.resources.prepare(other, preparation("conversation", { kind: "conversation", repositories: [] }));
  expect(docs.repositories).toEqual([]); expect(conversation.repositories).toEqual([]);
  const repo2 = path.join(dir, "repo2"); mkdirSync(repo2); git(repo2, "init", "-b", "main");
  git(repo2, "config", "user.name", "Fixture"); git(repo2, "config", "user.email", "fixture@example.invalid");
  writeFileSync(path.join(repo2, "other"), "two"); git(repo2, "add", "."); git(repo2, "commit", "-m", "fixture");
  const multi = preparation("multi"); multi.repositories.push({ repository: repo2, cwd: path.join(dir, "multi2"), branch: "multi2", base: git(repo2, "rev-parse", "HEAD"), create: true });
  expect(journal.resources.prepare(fence, multi).repositories.map(p => p.dedicated)).toEqual([true, true]);
});

it("rejects a first code dispatch without a prepared workspace", () => {
  recordAuthority(journal, command); journal.commands.prepare(command);
  const send = sendContract(command);
  expect(() => journal.admitAttempt(send.event, send.snapshot, send.attempt, fence)).toThrow(/unregistered/);
});

it("requires code writers to hold a write lease and admits explicitly authorized read dispatch", () => {
  const ready = journal.resources.prepare(fence, preparation("reader", {
    kind: "read", repositories: [{ repository: repo, cwd: repo, base: head }],
  }));
  journal.resources.acquire(other, { kind: "worktree", path: repo }, "read", nextWorker);
  const code = { ...command, resource: ready.leases[0]!.key, candidate: ready.candidate };
  recordAuthority(journal, code); journal.commands.prepare(code);
  const denied = sendContract(code);
  expect(() => journal.admitAttempt(denied.event, denied.snapshot, denied.attempt, fence)).toThrow(/code workspace/);
  const read = { ...code, id: "read", idempotencyKey: "read", authorization: "read-grant", planRevision: "read-plan", action: "task.dispatch.read" as const };
  recordAuthority(journal, read); journal.commands.prepare(read);
  const allowed = sendContract(read); let writes = 0;
  journal.commitAttempt(allowed.event, allowed.snapshot, allowed.attempt, fence, () => { writes++; });
  expect(writes).toBe(1);
});

it("dispatches a docs assignment on its reserved scope without a code worktree", () => {
  const ready = journal.resources.prepare(fence, preparation("docs-dispatch", {
    kind: "docs", repositories: [],
  }));
  const docs = { ...command, action: "task.dispatch.docs" as const, resource: ready.leases[0]!.key, candidate: ready.candidate };
  recordAuthority(journal, docs); journal.commands.prepare(docs);
  const send = sendContract(docs); let writes = 0;
  journal.commitAttempt(send.event, send.snapshot, send.attempt, fence, () => { writes++; });
  expect(writes).toBe(1);
});
it("checks candidate, worker binding and ownership at both admission and final write, never dispatching changed code", () => {
  const ready = journal.resources.prepare(fence, preparation());
  const c = { ...command, resource: ready.leases[0]!.key, candidate: ready.candidate };
  recordAuthority(journal, c); journal.commands.prepare(c);
  const send = sendContract(c);
  const finalize = journal.admitAttempt(send.event, send.snapshot, send.attempt, fence);
  writeFileSync(path.join(ready.repositories[0]!.cwd, "source.txt"), "changed after admission\n");
  let writes = 0;
  expect(() => finalize(() => { writes++; })).toThrow(/candidate.*changed/);
  expect(writes).toBe(0);
  expect(() => finalize(() => { writes++; })).toThrow(/consumed/);
  const bypass = { ...c, id: "bypass", idempotencyKey: "bypass", authorization: "other-grant", resource: "unregistered", planRevision: "bypass-plan" };
  recordAuthority(journal, bypass); journal.commands.prepare(bypass);
  const attempt = sendContract(bypass);
  expect(() => journal.admitAttempt(attempt.event, attempt.snapshot, attempt.attempt, fence)).toThrow(/unregistered/);
});

it("dispatches verified workspaces, but fences coordinator handover and changed instructions", () => {
  const ready = journal.resources.prepare(fence, preparation());
  const c = { ...command, resource: ready.leases[0]!.key, candidate: ready.candidate };
  recordAuthority(journal, c); journal.commands.prepare(c);
  const send = sendContract(c); let writes = 0;
  journal.commitAttempt(send.event, send.snapshot, send.attempt, fence, () => { writes++; }); expect(writes).toBe(1);
  const second = { ...c, id: "second", idempotencyKey: "second" }; journal.commands.prepare(second);
  writeFileSync(path.join(repo, "INSTRUCTIONS.md"), "new instructions\n");
  const secondSend = sendContract(second);
  expect(() => journal.admitAttempt(secondSend.event, secondSend.snapshot, secondSend.attempt, fence)).toThrow(/instructions changed/);
  writeFileSync(path.join(repo, "INSTRUCTIONS.md"), "fixture instructions\n");
  const replacement = journal.ownership.acquireCoordinator(fence.daemon, fence.room, "replacement", { generation: fence.generation, evidence: "prior coordinator detached" });
  expect(() => journal.admitAttempt(secondSend.event, secondSend.snapshot, secondSend.attempt, replacement)).toThrow(/unreconciled|binding/);
  expect(writes).toBe(1);
});

it("reprepares exact handover receipts for a sequential writer and preserves recoverable artifacts", () => {
  const ready = journal.resources.prepare(fence, preparation("prior"));
  writeFileSync(path.join(ready.repositories[0]!.cwd, "source.txt"), "prior writer result\n");
  const receipts = ready.leases.map(lease => journal.resources.handover(other, lease, nextWorker, disposition(lease), "new writer acknowledges task2 r1"));
  const reused = journal.resources.prepare(other, preparation("next", {
    worker: nextWorker, repositories: [{ repository: repo, cwd: ready.repositories[0]!.cwd, base: head, branch: "prior" }],
    artifacts: path.join(dir, "prior-artifacts"), reuse: receipts,
  }));
  expect(reused.repositories[0]?.status).toContain("source.txt");
  expect(readFileSync(path.join(reused.repositories[0]!.cwd, "source.txt"), "utf8")).toBe("prior writer result\n");
  expect(() => journal.resources.prepare(other, preparation("duplicate", {
    worker: nextWorker, repositories: [{ repository: repo, cwd: ready.repositories[0]!.cwd, base: head }],
    artifacts: path.join(dir, "prior-artifacts"), reuse: receipts,
  }))).toThrow(/already bound/);
  const c = { ...command, taskId: "task2", roomId: "room2", resource: reused.leases[0]!.key, candidate: reused.candidate,
    runEvidence: nextWorker.runEvidence };
  recordAuthority(journal, c); journal.commands.prepare(c); const send = sendContract(c); let writes = 0;
  journal.commitAttempt(send.event, send.snapshot, send.attempt, other, () => { writes++; }); expect(writes).toBe(1);
});

it("blocks handover while stop disposition or an admitted attempt remains unresolved", () => {
  const ready = journal.resources.prepare(fence, preparation());
  const c = { ...command, resource: ready.leases[0]!.key, candidate: ready.candidate };
  const grant = recordAuthority(journal, c); journal.commands.prepare(c);
  const send = sendContract(c); journal.admitAttempt(send.event, send.snapshot, send.attempt, fence);
  expect(() => journal.resources.handover(other, ready.leases[0]!, nextWorker, disposition(ready.leases[0]!), "ack")).toThrow(/unresolved/);
  journal.policy.stop(grant, "human", "fixture stop request only; no OS action");
  expect(() => journal.resources.handover(other, ready.leases[0]!, nextWorker, disposition(ready.leases[0]!), "ack")).toThrow(/stop pending/);
  journal.policy.confirmWorkerStopped(grant, { terminal: worker.terminal, incarnation: worker.incarnation, runEvidence: worker.runEvidence },
    { kind: "verified_stopped", source: "fixture observer", evidence: "fixture run exit evidence" });
  expect(() => journal.resources.handover(other, ready.leases[0]!, nextWorker, disposition(ready.leases[0]!), "ack")).toThrow(/unresolved/);
  const db = new DatabaseSync(file);
  expect(db.prepare("SELECT state FROM resource_ownership WHERE id=?").get(ready.leases[0]!.id)?.state).toBe("held"); db.close();
});

it("keeps failed preparations blocked and resources reserved, and rejects task/base/branch mismatches", () => {
  expect(() => journal.resources.prepare(fence, preparation("wrong-revision", { taskRevision: "r0" }))).toThrow(/revision/);
  const bad = preparation("wrong-base"); bad.repositories[0]!.base = "missing-base";
  expect(() => journal.resources.prepare(fence, bad)).toThrow();
  expect(() => journal.resources.acquire(other, { kind: "worktree", path: bad.repositories[0]!.cwd }, "write", nextWorker)).toThrow(/conflict/);
  const db = new DatabaseSync(file);
  expect(db.prepare("SELECT state FROM execution_workspaces WHERE id='wrong-base'").get()?.state).toBe("blocked"); db.close();
  const good = journal.resources.prepare(fence, preparation("existing"));
  const lease = good.leases[0]!; journal.resources.releaseVerified(fence, lease, disposition(lease));
  expect(() => journal.resources.prepare(fence, preparation("wrong-branch", { repositories: [{ repository: repo, cwd: good.repositories[0]!.cwd, base: head, branch: "not-existing" }] }))).toThrow(/branch mismatch/);
  expect(process.cwd()).not.toBe(repo);
  const differentHead = preparation("different-head");
  git(repo, "commit", "--allow-empty", "-m", "next fixture commit");
  differentHead.repositories = [{ repository: repo, cwd: good.repositories[0]!.cwd, base: git(repo, "rev-parse", "HEAD"), branch: "existing" }];
  // Existing wrong-branch preparation deliberately retains its reservation; use a separate checkout for HEAD mismatch.
  git(repo, "worktree", "add", "-b", "head-check", path.join(dir, "head-check"), head);
  differentHead.repositories[0]!.cwd = path.join(dir, "head-check"); differentHead.repositories[0]!.branch = "head-check";
  expect(() => journal.resources.prepare(fence, differentHead)).toThrow(/HEAD mismatch/);
});

it("serializes concurrent registry connections and never lets read leases silently share a writer", () => {
  const second = new Journal({ file, busyTimeoutMs: 1 });
  try {
    const resource: Resource = { kind: "cache", path: path.join(dir, "cache") };
    const lease = journal.resources.acquire(fence, resource, "read", worker);
    second.resources.acquire(other, resource, "read", nextWorker);
    expect(() => second.resources.acquire(other, resource, "write", nextWorker)).toThrow(/conflict/);
    journal.resources.releaseVerified(fence, lease, disposition(lease));
    expect(() => journal.resources.acquire(fence, resource, "write", worker)).toThrow(/conflict/);
    expect(resourceIdentity({ kind: "cache", path: path.join(dir, "cache", "..", "cache") }).key).toBe(lease.key);
    recordAuthority(journal); journal.commands.prepare(nonWorkspaceCommand); const send = sendContract();
    let writes = 0;
    journal.commitAttempt(send.event, send.snapshot, send.attempt, fence, () => {
      expect(() => second.resources.acquire(other, { kind: "cache", path: path.join(dir, "contender") }, "write", nextWorker)).toThrow(/locked/);
      writes++;
    });
    expect(writes).toBe(1);
  } finally { second.close(); }
});
