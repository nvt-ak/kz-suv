import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, afterEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import type { UsageSample } from "../src/persistence/usage.js";
let dir: string, journal: Journal;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz-usage-"));
  journal = new Journal({ file: path.join(dir, "db"), busyTimeoutMs: 100 });
});
afterEach(() => {
  journal.close();
  rmSync(dir, { recursive: true, force: true });
});
const sample = (
  id: string,
  sequence: number,
  input: number | null,
  overrides: Partial<UsageSample> = {},
): UsageSample => ({
  schemaVersion: 1,
  provider: "provider-a",
  nativeSession: "native-1",
  sourceSample: id,
  epoch: "run-1",
  sequence: sequence - 1,
  observedAt: "2026-12-22T00:00:00Z",
  semantics: "cumulative",
  counters: {
    input,
    output: null,
    cacheRead: null,
    cacheWrite: null,
    reasoning: null,
  },
  evidence: `event:${id}`,
  coverage: "partial",
  ...overrides,
});
it("deduplicates native resume and cumulative replay without inventing unknown fields", () => {
  expect(journal.usage.record(sample("one", 1, 20))).toBe(true);
  expect(journal.usage.record(sample("one", 1, 20))).toBe(false);
  journal.usage.record(sample("two", 2, 35));
  const p = journal.usage.rebuild();
  expect(p.total.counters).toMatchObject({ input: 35, output: null });
  expect(p.shared.counters.input).toBe(35);
  expect(p.total.samples).toBe(2);
  expect(p.total.gaps).toContain("unallocated");
  expect(journal.webSnapshot().usage).toMatchObject({ sourceRecords: 2 });
});
it("separates resets, attribution and billed versus estimated cost", () => {
  journal.usage.record(
    sample("first", 1, 40, {
      semantics: "delta",
      counters: {
        input: 40,
        output: 0,
        cacheRead: null,
        cacheWrite: null,
        reasoning: null,
      },
      cost: {
        kind: "estimate",
        amountMicros: 300,
        currency: "USD",
        model: "m1",
        priceRevision: "p1",
        effectiveAt: "2026-12-20",
        method: "tokens x rate",
        evidence: "price card",
      },
    }),
  );
  journal.usage.record(
    sample("reset", 1, 8, {
      semantics: "delta",
      counters: {
        input: 8,
        output: 0,
        cacheRead: null,
        cacheWrite: null,
        reasoning: null,
      },
      epoch: "run-2",
      attribution: {
        taskId: "task-a",
        assignmentId: "assign",
        executionId: "exec",
        briefRevision: "rev",
        evidence: "source:task-a",
      },
      cost: {
        kind: "billed",
        amountMicros: 200,
        currency: "USD",
        model: "m1",
        evidence: "invoice-line",
      },
    }),
  );
  const p = journal.usage.rebuild();
  expect(p.total.counters.input).toBe(48);
  expect(p.shared.counters.input).toBe(40);
  expect(p.tasks["task-a"]!.counters.input).toBe(8);
  expect(p.total.estimate.USD).toBe(300);
  expect(p.total.billed.USD).toBe(200);
});
it("rejects cumulative cost snapshots and delta cost without known usage", () => {
  const cost = {
    kind: "billed" as const,
    amountMicros: 200,
    currency: "USD",
    model: "m1",
    evidence: "invoice-line",
  };
  expect(() =>
    journal.usage.record(
      sample("running", 1, 20, {
        counters: {
          input: 20,
          output: 10,
          cacheRead: null,
          cacheWrite: null,
          reasoning: null,
        },
        cost,
      }),
    ),
  ).toThrow(/Cost requires delta usage/);
  expect(() =>
    journal.usage.record(sample("gap", 1, null, { semantics: "delta", cost })),
  ).toThrow(/Cost requires delta usage/);
  journal.usage.record(
    sample("valid", 1, 20, {
      semantics: "delta",
      counters: {
        input: 20,
        output: 10,
        cacheRead: null,
        cacheWrite: null,
        reasoning: null,
      },
      cost,
    }),
  );
  expect(journal.usage.rebuild().total.billed.USD).toBe(200);
  expect(journal.usage.rebuild().sourceRecords).toBe(1);
});
it("handles delta and cumulative transitions without counting cumulative history twice", () => {
  journal.usage.record(sample("c1", 1, 20));
  journal.usage.record(sample("d2", 2, 5, { semantics: "delta" }));
  journal.usage.record(sample("c3", 3, 35));
  expect(journal.usage.rebuild().total.counters.input).toBe(35);
  expect(() => journal.usage.record(sample("c1", 1, 99))).toThrow(
    /Conflicting/,
  );
  journal.usage.record(sample("bad", 4, 2));
  expect(() => journal.usage.rebuild()).toThrow(/reset requires new epoch/);
});
it("excludes parent summaries when child evidence is retained, preserving per-child ownership", () => {
  journal.usage.record(
    sample("parent", 1, 30, {
      aggregation: { group: "reply1", role: "parent" },
    }),
  );
  journal.usage.record(
    sample("child1", 2, 12, {
      aggregation: { group: "reply1", role: "child" },
      semantics: "delta",
    }),
  );
  journal.usage.record(
    sample("child2", 3, 18, {
      aggregation: { group: "reply1", role: "child" },
      semantics: "delta",
    }),
  );
  expect(journal.usage.rebuild().total.counters.input).toBe(30);
  expect(journal.usage.rebuild().total.samples).toBe(2);
});
it("does not mark an excluded parent sequence as a missing source", () => {
  journal.usage.record(sample("start", 1, 10));
  journal.usage.record(
    sample("parent", 2, 20, {
      aggregation: { group: "reply", role: "parent" },
    }),
  );
  journal.usage.record(
    sample("child", 3, 10, {
      aggregation: { group: "reply", role: "child" },
      semantics: "delta",
    }),
  );
  expect(journal.usage.rebuild().total.counters.input).toBe(20);
  expect(journal.usage.rebuild().total.gaps).not.toContain("sequence:missing");
});
it("keeps partially missing counters unknown and exposes unmigrated legacy observations", () => {
  journal.usage.record(sample("one", 1, null, { semantics: "delta" }));
  journal.usage.record(sample("two", 2, 4, { semantics: "delta" }));
  const db = new DatabaseSync(path.join(dir, "db"));
  db.prepare(
    `INSERT INTO usage_observations(id,provider,source_identity,observed_at,semantics,input_tokens)
    VALUES('legacy','provider-a','old','2026-12-22','unknown',10)`,
  ).run();
  db.close();
  const projection = journal.usage.rebuild();
  expect(projection.total.counters.input).toBeNull();
  expect(projection.sourceRecords).toBe(3);
  expect(projection.total.gaps).toContain("legacy:unmigrated");
});
it("does not claim a cumulative total when the first source sequence is missing", () => {
  journal.usage.record(sample("later", 2, 35));
  const p = journal.usage.rebuild();
  expect(p.total.counters.input).toBeNull();
  expect(p.total.gaps).toContain("baseline:unobserved");
});
it("does not allocate an unknown cumulative baseline to a later task", () => {
  journal.usage.record(sample("gap", 1, null));
  journal.usage.record(
    sample("next", 2, 35, {
      attribution: {
        taskId: "task-a",
        assignmentId: "assign",
        executionId: "exec",
        briefRevision: "rev",
        evidence: "source:task-a",
      },
    }),
  );
  const p = journal.usage.rebuild();
  expect(p.tasks["task-a"]!.counters.input).toBeNull();
  expect(p.total.counters.input).toBeNull();
  expect(p.tasks["task-a"]!.gaps).toContain("missing:input");
});
it("propagates missing sequence and source gaps into the overall projection", () => {
  journal.usage.record(
    sample("one", 1, 10, { semantics: "delta", coverage: "complete" }),
  );
  journal.usage.record(
    sample("three", 3, 4, { semantics: "delta", coverage: "partial" }),
  );
  const p = journal.usage.rebuild();
  expect(p.total.counters.input).toBe(14);
  expect(p.total.gaps).toEqual(
    expect.arrayContaining([
      "sequence:missing",
      "source:partial",
      "unallocated",
    ]),
  );
});
it("marks cache and reasoning overlap unknown without a provider contract", () => {
  journal.usage.record(
    sample("overlap", 1, 20, {
      semantics: "delta",
      counters: {
        input: 20,
        output: 10,
        cacheRead: 5,
        cacheWrite: 2,
        reasoning: 4,
      },
    }),
  );
  const p = journal.usage.rebuild();
  expect(p.total.gaps).toContain("overlap:unknown");
  expect(p.total.counters.input).toBe(20);
  expect(p.total.counters.output).toBe(10);
  expect(() =>
    journal.usage.record(
      sample("no-evidence", 2, 3, {
        attribution: {
          taskId: "x",
          assignmentId: "",
          executionId: "e",
          briefRevision: "r",
          evidence: "claim",
        },
      }),
    ),
  ).toThrow(/Incomplete attribution/);
});
it("supersedes corrections without erasing source history or accepting conflicting replay", () => {
  journal.usage.record(sample("one", 1, 10));
  const db = new DatabaseSync(path.join(dir, "db"));
  const prior = String(
    db.prepare("SELECT id FROM usage_samples WHERE source_sample='one'").get()!
      .id,
  );
  db.close();
  const correction = journal.usage.correct(
    prior,
    sample("one", 1, 12),
    "provider revised sample",
  );
  expect(journal.usage.rebuild().total.counters.input).toBe(12);
  expect(() =>
    journal.usage.correct(prior, sample("one", 1, 13), "second correction"),
  ).toThrow(/already superseded/);
  expect(() =>
    journal.usage.correct(correction, sample("one", 1, 13), "final correction"),
  ).not.toThrow();
  expect(journal.usage.rebuild().total.counters.input).toBe(13);
  expect(journal.usage.record(sample("one", 1, 10))).toBe(false);
  expect(() => journal.usage.record(sample("one", 1, 11))).toThrow(
    /Conflicting/,
  );
});
