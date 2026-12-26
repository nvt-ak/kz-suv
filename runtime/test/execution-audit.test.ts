import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { auditExecution, type Attempt, type ToolAudit } from "../src/persistence/execution-audit.js";
import { observedAudit } from "../src/ipc/protocol.js";
import { classifyToolCall, completeToolAudit, type AuditScope } from "../src/provider/tool-audit.js";

let root: string, scope: AuditScope;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "audit-")));
  mkdirSync(path.join(root, "app"));
  writeFileSync(path.join(root, "app", "a.ts"), "");
  scope = { cwd: path.join(root, "app"), repoRoot: root, salt: Buffer.alloc(32, 1) };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const bash = (command: string) => classifyToolCall("bash", { command }, scope);
type Spec = [tool: string, args: object, start: number, end: number, outcome?: "success" | "failure" | "uncertain", result?: unknown];
const run = (...specs: Spec[]) => {
  const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
  const audit = auditExecution(
    specs.map(([tool, args, , , , result], index) => ({
      id: `c${index}`, subject: `s${index}`, tool, briefRevision: "r1", execution: "e1",
      audit: completeToolAudit(classifyToolCall(tool, args, scope), result ?? { content: [{ text: "[exit code 0]" }] }),
    })),
    specs.map(([, , start, end, outcome = "success"], index) => ({
      call: `s${index}`, attempt: 1, startedAt: at(start), endedAt: at(end), outcome, briefRevision: "r1", execution: "e1",
    })),
  );
  expect(audit.partitions).toHaveLength(1);
  return audit.partitions[0]!;
};
const edit = { input: "@@:open a.ts\n@@:find\nx\n@@:rep\ny" };
const test = { command: "npm test" };

it("never emits commands, contents or outside paths", () => {
  const audits = [
    bash("curl -H 'x: hush-1' https://hush-2 && rm hush-3"),
    classifyToolCall("write", { path: "/hush-4/file", content: "hush-5" }, scope),
    classifyToolCall("edit", { input: "@@:open a.ts\n@@:find\nhush-6\n@@:rep\nhush-7" }, scope),
    classifyToolCall("grep", { pattern: "hush-8", path: "hush-9" }, scope),
    completeToolAudit(bash("npm test"), { content: [{ text: "hush-10\n\n[exit code 3]" }] }),
  ];
  for (const audit of audits) expect(observedAudit.safeParse(audit).success).toBe(true);
  expect(JSON.stringify(audits)).not.toContain("hush-");
  expect(audits[4]!.exitCode).toBe(3);
});

it("locates edit targets relative to the working directory and repository", () => {
  const { targets } = classifyToolCall("edit", { input: "@@:open a.ts\n@@:open ../b.ts\n@@:open ../../c.ts" }, scope);
  expect(targets).toEqual([
    { path: "a.ts", location: "cwd", existed: true },
    { path: "../b.ts", location: "repo", existed: false },
    { path: expect.stringMatching(/^hidden:[0-9a-f]{32}$/), location: "outside", existed: false },
  ]);
  expect(classifyToolCall("read", { path: "a.ts:10-20:raw" }, scope).targets?.[0]?.path).toBe("a.ts");
  expect(classifyToolCall("write", { path: "local://note.md", content: "" }, scope).effect).toBe("none");
});

it.each<[string, Partial<ToolAudit>]>([
  ["cd app && npm test", { effect: "none", checks: ["test"], conclusive: true }],
  ["npm run build && npx vitest run a.test.ts", { checks: ["build", "test"], conclusive: true }],
  ["npm test 2>&1 | tail -5", { effect: "none", checks: ["test"], conclusive: false }],
  ["npm test || true", { checks: ["test"], conclusive: false }],
  ["npm test; echo done", { checks: ["test"], conclusive: false }],
  ["npm test &", { checks: ["test"], conclusive: false }],
  ["false || npm test", { checks: ["test"], conclusive: false }],
  ["echo hi > out.txt", { effect: "write" }],
  ["echo 'npm test > x'", { effect: "none" }],
  ["grep x a.ts 2>/dev/null", { effect: "none" }],
  ["sed -i s/a/b/ a.ts", { effect: "write" }],
  ["rm -rf dist", { effect: "write", risks: ["destructive"] }],
  ["git push origin main", { effect: "none", risks: ["git_push"] }],
  ["git reset --hard", { effect: "write", risks: ["destructive"] }],
  ["kubectl apply -f x", { effect: "unknown", risks: ["deploy"] }],
  ["python script.py", { effect: "unknown" }],
  ["echo $(npm test)", { effect: "unknown" }],
  ["constructor", { effect: "unknown" }],
])("classifies %s", (command, expected) => {
  const audit = bash(command);
  expect(audit).toMatchObject(expected);
  if (!expected.checks) expect(audit.checks).toBeUndefined();
  if (!expected.risks) expect(audit.risks).toBeUndefined();
});

it("derives verification from check start and last edit end", () => {
  const status = (...specs: Spec[]) => run(...specs).verification.status;
  expect(status(["edit", edit, 1, 2], ["bash", test, 2, 5])).toBe("verified");
  expect(status(["bash", test, 1, 5], ["edit", edit, 6, 7])).toBe("stale");
  // Overlap: the check began before the edit finished.
  expect(status(["edit", edit, 1, 4], ["bash", test, 3, 9])).toBe("stale");
  expect(status(["edit", edit, 1, 2])).toBe("none");
  expect(status(["edit", edit, 1, 2], ["bash", test, 3, 4, "failure"])).toBe("failing");
  expect(status(["edit", edit, 1, 2], ["bash", { command: "npm test | tail" }, 3, 4])).toBe("unknown");
  expect(status(["edit", edit, 1, 2], ["bash", { command: "./check.sh" }, 3, 4])).toBe("unknown");
  expect(status(["edit", edit, 1, 2], ["bash", test, 3, 4], ["bash", { command: "./gen.sh" }, 5, 6])).toBe("unknown");
  expect(status(["edit", edit, 1, 2], ["bash", test, 3, 4, "success", { details: { async: { state: "running" } } }])).toBe("unknown");
  // A rejected edit changed nothing.
  expect(status(["edit", edit, 1, 2], ["bash", test, 3, 4], ["edit", edit, 5, 6, "failure"])).toBe("verified");
  expect(status(["read", { path: "a.ts" }, 1, 2])).toBe("no_edits");
  expect(auditExecution([], []).partitions).toEqual([]);
});

it.each<[string, ToolAudit["checkScope"]]>([
  ["npm test", { path: ".", location: "cwd" }],
  ["cd sub && npm test", { path: "sub", location: "cwd" }],
  ["cd .. && npm test", { path: "..", location: "repo" }],
  ["cd /elsewhere && npm test", { path: expect.stringMatching(/^hidden:/) as string, location: "outside" }],
  ["cd sub; npm test", undefined],
  ["cd $DIR && npm test", undefined],
  ["cd a && npm test && cd ../b && npm run build", undefined],
  ["npm --prefix ../b test", undefined],
  ["npx tsc -p ../b/tsconfig.json", undefined],
  ["npx tsc -p tsconfig.json", { path: ".", location: "cwd" }],
])("scopes the check in %s", (command, expected) => {
  const audit = bash(command);
  expect(audit.checkScope).toEqual(expected);
  expect(observedAudit.safeParse(audit).success).toBe(true);
});

it("counts a check only for the files its directory covers", () => {
  const verification = (...specs: Spec[]) => run(...specs).verification.status;
  const after = (command: string, outcome: Spec[4] = "success"): Spec => ["bash", { command }, 3, 4, outcome];
  const at = (file: string): Spec => ["write", { path: file, content: "" }, 1, 2];
  expect(verification(at("a.ts"), after("cd /elsewhere && npm test"))).toBe("unknown");
  expect(verification(at("a.ts"), after("cd /elsewhere && npm test", "failure"))).toBe("unknown");
  expect(verification(at("a.ts"), after("cd sub && npm test"))).toBe("unknown");
  expect(verification(["bash", { command: "cd /elsewhere && npm test" }, 0, 1], at("a.ts"))).toBe("unknown");
  expect(verification(at("sub/a.ts"), after("cd sub && npm test"))).toBe("verified");
  expect(verification(at("a.ts"), after("cd .. && npm test"))).toBe("verified");
  expect(verification(at("../b.ts"), after("npm test"))).toBe("unknown");
  expect(verification(at("a.ts"), at("../b.ts"), after("npm test"))).toBe("unknown");
  expect(verification(at("a.ts"), at("/elsewhere/b.ts"), after("npm test"))).toBe("unknown");
  expect(verification(at("a.ts"), ["bash", { command: "sed -i s/a/b/ a.ts" }, 1, 2], after("npm test"))).toBe("unknown");
});

it("recovers a failed check only from a pass in the same directory", () => {
  const state = (failed: string, passed: string) =>
    run(["bash", { command: failed }, 1, 2, "failure"], ["bash", { command: passed }, 3, 4]).failures[0]!.state;
  expect(state("npm test", "npm test")).toBe("recovered");
  expect(state("npm test", "cd /elsewhere && npm test")).toBe("unresolved");
  expect(state("cd /elsewhere && npm test", "cd /elsewhere && npm test")).toBe("recovered");
  expect(state("npm test", "cd $DIR && npm test")).toBe("unknown");
});

it("treats calls recorded before audit metadata as unknown", () => {
  const audit = auditExecution(
    [{ id: "c", subject: "s", tool: "edit", briefRevision: "r1", execution: "e1" }],
    [{ call: "s", attempt: 1, startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:01Z", outcome: "failure", briefRevision: "r1", execution: "e1" }],
  );
  expect(audit.partitions[0]).toMatchObject({ classified: 0, total: 1, verification: { status: "unknown" }, failures: [{ state: "unknown" }] });
});

it("passes a check only with an explicit zero exit from a conclusive foreground run", () => {
  const check = (audit: Partial<ToolAudit>, outcome: "success" | "failure" | "uncertain" = "success") =>
    auditExecution(
      [{ id: "c", subject: "s", tool: "bash", briefRevision: "r1", execution: "e1", audit: { ...bash("npm test"), ...audit } }],
      [{ call: "s", attempt: 1, startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:01Z", outcome, briefRevision: "r1", execution: "e1" }],
    ).partitions[0]!.results.c;
  expect(check({ conclusive: true, exitCode: 0 })).toBe("pass");
  expect(check({ conclusive: true })).toBe("unknown");
  expect(check({ conclusive: false, exitCode: 0 })).toBe("unknown");
  expect(check({ conclusive: true, exitCode: 0, background: true })).toBe("unknown");
  expect(check({ conclusive: true, exitCode: 1 })).toBe("fail");
  expect(check({ conclusive: true, exitCode: 0 }, "failure")).toBe("fail");
  expect(check({ conclusive: false, exitCode: 1 })).toBe("unknown");
  expect(check({ conclusive: true, exitCode: 0 }, "uncertain")).toBe("unknown");
  expect(check({ checks: [] })).toBe("pass");
});

it("does not let a check in one revision or execution confirm an edit in another", () => {
  const edit1 = { id: "e", subject: "se", tool: "edit", briefRevision: "r1", execution: "e1", audit: classifyToolCall("edit", edit, scope) };
  const pass = { id: "t", subject: "st", tool: "bash", briefRevision: "r1", execution: "e2", audit: { ...bash("npm test"), conclusive: true, exitCode: 0 } };
  const audit = auditExecution(
    [edit1, pass],
    [
      { call: "se", attempt: 1, startedAt: "2026-01-01T00:00:01Z", endedAt: "2026-01-01T00:00:02Z", outcome: "success", briefRevision: "r1", execution: "e1" },
      { call: "st", attempt: 1, startedAt: "2026-01-01T00:00:03Z", endedAt: "2026-01-01T00:00:04Z", outcome: "success", briefRevision: "r1", execution: "e2" },
    ],
  );
  const first = audit.partitions.find((p) => p.execution === "e1")!;
  expect(first.verification.status).toBe("none");
});

it("never lets an attempt from another revision or execution decide a call", () => {
  const same = (briefRevision: string, startSecond: number, outcome: "success" | "failure"): Attempt => ({
    call: "s", attempt: 1, startedAt: `2026-01-01T00:00:0${startSecond}Z`, endedAt: `2026-01-01T00:00:0${startSecond + 1}Z`, outcome, briefRevision, execution: "e1",
  });
  const check = { ...bash("npm test"), conclusive: true, exitCode: 0 };
  const audit = auditExecution(
    [
      { id: "a", subject: "s", tool: "bash", briefRevision: "r1", execution: "e1", audit: check },
      { id: "b", subject: "s", tool: "bash", briefRevision: "r2", execution: "e1", audit: check },
    ],
    [same("r1", 1, "failure"), same("r2", 3, "success")],
  );
  const r1 = audit.partitions.find((p) => p.briefRevision === "r1")!;
  const r2 = audit.partitions.find((p) => p.briefRevision === "r2")!;
  expect(r1.results.a).toBe("fail");
  expect(r1.failures).toEqual([expect.objectContaining({ call: "a", state: "unresolved", laterSuccess: null })]);
  expect(r2.results.b).toBe("pass");
  expect(r2.failures).toEqual([]);
});

it("does not let an attempt without matching scope assert a pass", () => {
  const audit = auditExecution(
    [{ id: "c", subject: "t", tool: "edit", briefRevision: "r1", execution: "e1", audit: classifyToolCall("edit", edit, scope) }],
    [{ call: "t", attempt: 1, startedAt: "2026-01-01T00:00:01Z", endedAt: "2026-01-01T00:00:02Z", outcome: "success", briefRevision: "r1", execution: "e2" }],
  );
  expect(audit.partitions[0]!.results.c).toBe("unknown");
  expect(audit.unlinked.attempts).toBe(1);
});

it("keeps calls without revision or execution out of every assessment", () => {
  const audit = auditExecution(
    [
      { id: "u1", subject: "su1", tool: "bash", briefRevision: null, execution: "e1", audit: bash("npm test") },
      { id: "u2", subject: "su2", tool: "bash", briefRevision: "r1", execution: null, audit: bash("npm test") },
    ],
    [],
  );
  expect(audit.partitions).toEqual([]);
  expect(audit.unlinked).toEqual({ calls: 2, attempts: 0, failedAttempts: 0, references: ["u1", "u2"] });
  expect(audit.totals).toMatchObject({ calls: 2, partitioned: 0, unlinked: 2 });
});

it("matches recovery on action and target, not on arguments", () => {
  const retry = { input: "@@:open a.ts\n@@:find\nother\n@@:rep\ny" };
  const other = { input: "@@:open b.ts\n@@:find\nx\n@@:rep\ny" };
  expect(run(["edit", edit, 1, 2, "failure"], ["edit", retry, 3, 4]).failures).toEqual([{ call: "c0", state: "recovered", laterSuccess: "c1" }]);
  expect(run(["edit", edit, 1, 2, "failure"], ["edit", other, 3, 4]).failures[0]!.state).toBe("unresolved");
  expect(run(["bash", test, 1, 2, "failure"], ["bash", { command: "npx vitest run a" }, 3, 4]).failures[0]!.state).toBe("recovered");
  expect(run(["bash", { command: "./x.sh" }, 1, 2, "failure"], ["bash", { command: "./x.sh" }, 3, 4]).failures[0]!.state).toBe("unknown");
});

it("reports loops only for identical calls without a change between", () => {
  const grep = (i: string): [string, object] => ["grep", { pattern: "x", i }];
  expect(run([...grep("a"), 1, 2], [...grep("b"), 3, 4], [...grep("c"), 5, 6]).loops).toEqual([{ call: "c2", tool: "grep", count: 3 }]);
  expect(run([...grep("a"), 1, 2], [...grep("b"), 3, 4], ["edit", edit, 5, 6], [...grep("c"), 7, 8]).loops).toEqual([]);
});

it("flags edits without an observed read only when no other reader could explain it", () => {
  const read = (...specs: Spec[]) => run(...specs).changes.files[0]!.read;
  expect(read(["edit", edit, 1, 2])).toBe("not_observed");
  expect(read(["read", { path: "a.ts:1-5" }, 1, 2], ["edit", edit, 3, 4])).toBe("observed");
  expect(read(["bash", { command: "cat a.ts" }, 1, 2], ["edit", edit, 3, 4])).toBe("unknown");
  expect(read(["write", { path: "new.ts", content: "" }, 1, 2])).toBe("new_file");
});
