import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../src/persistence/journal.js";
import type { AuditRecord } from "../src/persistence/audit.js";

const dirs: string[] = [];
afterEach(() =>
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })),
);
function setup() {
  const d = mkdtempSync(join(tmpdir(), "kz-audit-"));
  dirs.push(d);
  const j = new Journal({ file: join(d, "db"), busyTimeoutMs: 100 });
  j.createDispatchTask("workflow", "task", "room", "r1", "lead");
  return j;
}
const base = {
  caseId: "incident-1",
  task: "task",
  briefRevision: "r1",
  candidate: "candidate-r1",
  source: "human",
  evidence: "incident report",
  observedAt: "2026-12-22T00:00:00Z",
  coverage: "observed" as const,
};
const opened: AuditRecord = {
  ...base,
  kind: "case",
  trigger: "human_request",
  policy: "audit-policy-r1",
  triggerEvidence: "human request",
  requestedBy: "human",
};
const action: AuditRecord = {
  ...base,
  kind: "action",
  actionId: "a1",
  owner: "lead",
  scope: "task",
  proposal: "Improve check coverage",
  successCriterion: "Known failure detected in later cohort",
};
const evaluated = {
  ...base,
  kind: "verification" as const,
  actionId: "a1",
  status: "evaluated" as const,
  assessor: "independent reviewer",
  evaluation: "Later cohort checked against criterion",
  outcome: "association" as const,
  cohort: {
    denominator: 12,
    sample: 8,
    complexity: "mixed",
    model: "mixed",
    reviewCoverage: "8/12",
  },
};
it("retains corrected audit timeline and action history without causal inference", () => {
  const j = setup();
  const c = j.audit.record(opened);
  const t = j.audit.record({
    ...base,
    kind: "timeline",
    phase: "check",
    reference: "test report",
    result: "FAIL",
  });
  j.audit.record({
    ...base,
    kind: "timeline",
    phase: "check",
    reference: "revised test report",
    result: "PASS",
    supersedes: t,
  });
  j.audit.record({
    ...base,
    kind: "analysis",
    hypothesis: "missing review",
    causes: ["review", "verification"],
    unknowns: ["provider visibility"],
  });
  const a = j.audit.record(action);
  expect(() =>
    j.audit.record({ ...action, proposal: "another proposal" }),
  ).toThrow("Duplicate audit action");
  j.audit.record({
    ...action,
    proposal: "Clarify check coverage",
    supersedes: a,
  });
  const v = j.audit.record({
    ...base,
    kind: "verification",
    actionId: "a1",
    status: "pending",
    assessor: "lead",
  });
  expect(j.audit.project("incident-1").actions[0].verification).toMatchObject({
    status: "pending",
  });
  j.audit.record({ ...evaluated, supersedes: v });
  const p = j.audit.project("incident-1");
  expect(p.actions[0]).toMatchObject({
    proposal: "Clarify check coverage",
    verification: {
      status: "evaluated",
      cohort: { denominator: 12, sample: 8 },
    },
  });
  expect(p.records.filter((r) => r.kind === "timeline")).toMatchObject([
    { result: "PASS" },
  ]);
  expect(p.causalImprovement).toBeNull();
  expect(j.audit.history("incident-1")).toHaveLength(8);
  j.close();
});
it("rejects unsupported evaluation, cross-case corrections and unattached evidence", () => {
  const j = setup();
  expect(() => j.audit.record(action)).toThrow("Audit case required");
  const c = j.audit.record(opened);
  expect(() =>
    j.audit.record({ ...opened, caseId: "other", supersedes: c }),
  ).toThrow("Invalid audit correction");
  expect(() =>
    j.audit.record({
      ...opened,
      caseId: "other",
      trigger: "unapproved" as "human_request",
    }),
  ).toThrow("Unsupported audit trigger");
  expect(() => j.audit.record({ ...action, task: "other" })).toThrow(
    "Audit task mismatch",
  );
  j.audit.record(action);
  expect(() =>
    j.audit.record({
      ...evaluated,
      cohort: { ...evaluated.cohort!, denominator: 2 },
    }),
  ).toThrow("Evaluation cohort required");
  expect(() =>
    j.audit.record({
      ...evaluated,
      outcome: "causal improvement" as "association",
    }),
  ).toThrow("Unsupported effectiveness outcome");
  expect(() =>
    j.audit.record({
      ...base,
      kind: "verification",
      actionId: "a1",
      status: "pending",
      assessor: "lead",
      outcome: "success",
    }),
  ).toThrow("Pending evaluation");
  expect(() =>
    j.audit.record({
      ...base,
      kind: "verification",
      actionId: "unknown",
      status: "pending",
      assessor: "lead",
    }),
  ).toThrow("Audit action required");
  expect(() =>
    j.audit.record({
      ...base,
      kind: "timeline",
      phase: "candidate",
      reference: "candidate evidence",
      candidate: undefined,
    }),
  ).toThrow();
  j.close();
});
it("redacts sensitive evidence and restores audit history after reopening journal", () => {
  const j = setup();
  j.audit.record({ ...opened, evidence: "Authorization: Bearer secret123" });
  expect(JSON.stringify(j.audit.history("incident-1"))).not.toContain(
    "secret123",
  );
  const file = join(dirs.at(-1)!, "db");
  j.close();
  const reopened = new Journal({ file, busyTimeoutMs: 100 });
  expect(reopened.audit.project("incident-1").records).toHaveLength(1);
  reopened.close();
});
