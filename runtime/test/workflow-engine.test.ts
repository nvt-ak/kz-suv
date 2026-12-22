import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import {
  buildContext,
  type TaskContract,
} from "../src/persistence/workflow.js";

const dirs: string[] = [];
afterEach(() =>
  dirs
    .splice(0)
    .forEach((dir) => rmSync(dir, { recursive: true, force: true })),
);
const contract = (task: string, deps: string[] = []): TaskContract => ({
  task,
  workflow: "workflow",
  room: `${task}-room`,
  revision: "r1",
  objective: "Deliver artifact",
  scope: "repo",
  constraints: "read/write grant required",
  dependencies: deps,
  artifacts: ["build"],
  acceptance: "verified",
  completion: "report result",
  capabilities: ["execute"],
  retryLimit: 0,
  author: "author",
  source: "Human instruction",
});
function open() {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-workflow-engine-"));
  dirs.push(dir);
  const file = path.join(dir, "db");
  return { file, journal: new Journal({ file, busyTimeoutMs: 100 }) };
}
function plan(j: Journal, task: string, revision = "r1") {
  j.policy.recordPlan({
    taskId: task,
    revision,
    candidate: "candidate",
    author: "author",
    acceptingLead: "lead",
    source: "project policy",
    reason: "independent review required",
    authorityEvidence: "policy",
    obligations: [
      {
        id: "peer",
        role: "peer",
        independent: true,
        actions: ["task.dispatch"],
      },
    ],
  });
}

it("keeps revision-specific DAG gates and evidence across restart without inventing Human acceptance", () => {
  const { file, journal: j } = open();
  j.workflow.register(contract("base"));
  j.workflow.register(contract("child", ["base"]));
  expect(() => j.workflow.register(contract("missing", ["unknown"]))).toThrow();
  plan(j, "base");
  plan(j, "child");
  expect(() =>
    j.policy.recordPlan({
      taskId: "base",
      revision: "r1",
      candidate: "fake",
      author: "reviewer",
      source: "policy",
      reason: "claim",
      authorityEvidence: "claim",
      obligations: [],
    }),
  ).toThrow("author mismatch");
  expect(() => plan(j, "base")).toThrow("new revision");
  j.workflow.acknowledge("child", "r1", "worker", "acknowledged task scope");
  expect(j.workflow.ready("child", "worker", ["execute"])).toBe(false);
  expect(() =>
    j.workflow.record(
      "base",
      "r1",
      "artifact_verified",
      "author",
      "artifact",
      "candidate",
    ),
  ).toThrow("Missing result_received");
  for (const stage of [
    "turn_ended",
    "result_received",
    "artifact_verified",
  ] as const)
    j.workflow.record("base", "r1", stage, "author", stage, "candidate");
  expect(() =>
    j.policy.recordReview(
      "base",
      "r1",
      "candidate",
      "peer",
      "author",
      "pass",
      "claim",
    ),
  ).toThrow();
  expect(() =>
    j.workflow.record(
      "base",
      "r1",
      "technical_accepted",
      "author",
      "claim",
      "candidate",
    ),
  ).toThrow();
  j.policy.recordReview(
    "base",
    "r1",
    "candidate",
    "peer",
    "reviewer",
    "pass",
    "review",
  );
  j.workflow.record(
    "base",
    "r1",
    "technical_accepted",
    "lead",
    "accepted",
    "candidate",
  );
  expect(j.workflow.ready("child", "worker", ["execute"])).toBe(true);
  expect(() =>
    j.workflow.record(
      "base",
      "r1",
      "human_accepted",
      "lead",
      "claim",
      "candidate",
    ),
  ).toThrow("Human");
  j.close();
  const reopened = new Journal({ file, busyTimeoutMs: 100 });
  expect(reopened.workflow.status("base").stages).toEqual([
    "turn_ended",
    "result_received",
    "artifact_verified",
    "technical_accepted",
  ]);
  expect(reopened.workflow.ready("child", "worker", ["execute"])).toBe(true);
  reopened.workflow.revise(
    "base",
    "r2",
    { ...contract("base"), revision: "r2" },
    "scope updated",
    "Human message",
  );
  expect(() => plan(reopened, "base", "r2")).toThrow("recorded authority");
  expect(reopened.workflow.ready("child", "worker", ["execute"])).toBe(false);
  expect(() =>
    reopened.workflow.acknowledge("base", "r1", "worker", "old"),
  ).toThrow("Stale");
  expect(reopened.workflow.status("base").stages).toEqual([]);
  reopened.close();
});

it("invalidates accepted dependencies after an independent reviewer dissents", () => {
  const { journal: j } = open();
  try {
    j.workflow.register(contract("base"));
    j.workflow.register(contract("child", ["base"]));
    plan(j, "base");
    plan(j, "child");
    j.workflow.acknowledge("child", "r1", "worker", "brief r1");
    expect(() => j.rooms.lifecycle("base-room", "active")).not.toThrow();
    expect(() => j.rooms.lifecycle("base-room", "completed")).toThrow(
      "acceptance",
    );
    expect(() =>
      j.workflow.adjudicate("base", "r1", "author", "reject", "finding"),
    ).toThrow("Lead");
    j.workflow.adjudicate("base", "r1", "lead", "request changes", "finding");
    expect(() => j.workflow.retry("base", "r1", "failed", "attempt")).toThrow(
      "budget",
    );
    for (const stage of [
      "turn_ended",
      "result_received",
      "artifact_verified",
    ] as const)
      j.workflow.record("base", "r1", stage, "author", stage, "candidate");
    j.policy.recordReview(
      "base",
      "r1",
      "candidate",
      "peer",
      "reviewer",
      "pass",
      "evidence",
    );
    j.workflow.record(
      "base",
      "r1",
      "technical_accepted",
      "lead",
      "evidence",
      "candidate",
    );
    expect(j.workflow.ready("child", "worker", ["execute"])).toBe(true);
    j.policy.recordReview(
      "base",
      "r1",
      "candidate",
      "peer",
      "reviewer",
      "fail",
      "new finding",
    );
    expect(() => j.rooms.lifecycle("base-room", "completed")).toThrow(
      "acceptance",
    );
    expect(j.workflow.ready("child", "worker", ["execute"])).toBe(false);
    expect(j.workflow.status("base").stages).not.toContain(
      "technical_accepted",
    );
  } finally {
    j.close();
  }
});

it("bounds scoped facts by encoded bytes and priority, rejects oversized intent", () => {
  const facts = [
    {
      source: "inventory" as const,
      key: "other",
      value: "secret",
      task: "other",
      observedAt: "2026-01-01",
    },
    {
      source: "inventory" as const,
      key: "pane",
      value: "x".repeat(1000),
      task: "t",
      observedAt: "2026-01-01",
    },
    {
      source: "policy" as const,
      key: "grant",
      value: "read-only",
      task: "t",
      observedAt: "2026-01-01",
    },
  ];
  const result = buildContext({
    task: "t",
    repository: "repo",
    intent: "do task",
    facts,
    maxBytes: 230,
    maxFacts: 2,
  });
  expect(result.facts.map((f) => f.key)).toEqual(["grant"]);
  expect(result.omitted).toBe(2);
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(230);
  expect(
    buildContext({
      task: "t",
      repository: "repo",
      intent: "do task",
      facts: [
        {
          source: "policy",
          key: "unscoped",
          value: "unrelated",
          observedAt: "2026-01-01",
        },
      ],
      maxBytes: 230,
      maxFacts: 2,
    }).facts,
  ).toEqual([]);
  expect(() =>
    buildContext({
      task: "t",
      repository: "repo",
      intent: "x".repeat(300),
      facts,
      maxBytes: 128,
      maxFacts: 1,
    }),
  ).toThrow("Intent");
});

it("bounds retries and rejects unresolved commands", () => {
  const { file, journal: j } = open();
  try {
    j.workflow.register({ ...contract("retry"), retryLimit: 1 });
    expect(() =>
      j.workflow.retry("retry", "r1", "uncertain" as "failed", "guess"),
    ).toThrow("Uncertain");
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO commands(id,room_id,idempotency_key,state,authority_revision) VALUES(?,?,?,?,?)",
      ).run("cmd", "retry-room", "once", "queued", "r1");
      expect(() =>
        j.workflow.retry("retry", "r1", "known_unsent", "inspected"),
      ).toThrow("Unresolved");
      db.prepare("UPDATE commands SET state='failed' WHERE id='cmd'").run();
    } finally {
      db.close();
    }
    expect(j.workflow.retry("retry", "r1", "failed", "bounded attempt")).toBe(
      1,
    );
    expect(() =>
      j.workflow.retry("retry", "r1", "failed", "duplicate"),
    ).toThrow("budget");
  } finally {
    j.close();
  }
});
