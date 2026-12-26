import { expect, it } from "vitest";
import { evaluateAuditExperiment, type AuditExperimentInput, type AuditExperimentUnit } from "../src/persistence/audit-experiment.js";

function unit(arm: "candidate" | "baseline", matchKey = "brief-1"): AuditExperimentUnit {
  return {
    id: `${arm}:${matchKey}`, arm, matchKey, task: `${arm}-task`, briefId: matchKey,
    briefRevision: "r1", checkpoint: "workflow-review", evidence: ["audit:unit"], confounders: [],
    firstPass: { orderingComplete: true, candidates: [
      { ordinal: 1, decision: "accepted", acceptedAtMs: 100, evidence: ["audit:acceptance"] },
    ] },
    followup: { coverage: "complete", fromMs: 100, throughMs: 200, evidence: ["audit:review"], defects: [] },
    costUsd: { value: 2, coverage: "complete", evidence: ["audit:cost"] },
    humanReviewMinutes: { value: 5, coverage: "complete", evidence: ["audit:effort"] },
  };
}
function trial(units: AuditExperimentUnit[], allowPartialMeasurements = false): AuditExperimentInput {
  return { checkpoint: "workflow-review", followupHorizonMs: 100, allowPartialMeasurements, units };
}

it("does not manufacture a baseline or results from 44 unreviewed tasks", () => {
  const units = Array.from({ length: 44 }, (_, index) => {
    const observed = unit("candidate", `brief-${index}`);
    delete observed.firstPass;
    delete observed.followup;
    delete observed.costUsd;
    delete observed.humanReviewMinutes;
    return observed;
  });
  const result = evaluateAuditExperiment(trial(units));
  expect(result.arms.baseline).toMatchObject({ submitted: 0, eligible: 0,
    firstPassAcceptance: { numerator: null, denominator: 0, value: null, coverage: "unknown" } });
  expect(result.arms.candidate).toMatchObject({ submitted: 44, eligible: 0,
    firstPassAcceptance: { value: null, denominator: 0 }, followupEscapedDefect: { value: null } });
  expect(result.arms.candidate.omissions).toHaveLength(44);
  expect(result.arms.candidate.omissions.every(item => item.reason === "no-observed-counterpart")).toBe(true);
  expect(result).toMatchObject({ interpretation: "descriptive-only", causalEffect: null, policyChange: null });
  expect(evaluateAuditExperiment(trial([])).arms.candidate.costUsd.value).toBeNull();
});

it("measures observed first-pass acceptance, fixed-horizon defects, costs and review effort per arm", () => {
  const candidate1 = unit("candidate");
  const baseline1 = unit("baseline");
  baseline1.firstPass!.candidates = [
    { ordinal: 2, decision: "accepted", acceptedAtMs: 100, evidence: ["accept"] },
    { ordinal: 1, decision: "rejected", evidence: ["reject"] },
  ];
  baseline1.followup!.defects = [{ observedAtMs: 200, evidence: ["defect"] }];
  baseline1.costUsd!.value = 8;
  baseline1.humanReviewMinutes!.value = 20;
  const candidate2 = unit("candidate", "brief-2");
  candidate2.costUsd!.value = 4;
  candidate2.humanReviewMinutes!.value = 7;
  // Later surveillance does not expand the predefined defect horizon.
  candidate2.followup!.throughMs = 400;
  candidate2.followup!.defects = [{ observedAtMs: 201, evidence: ["late-defect"] }];
  const result = evaluateAuditExperiment(trial([baseline1, candidate2, candidate1, unit("baseline", "brief-2")]));
  expect(result.arms.candidate).toMatchObject({ submitted: 2, eligible: 2,
    firstPassAcceptance: { numerator: 2, denominator: 2, value: 1, coverage: "complete" },
    followupEscapedDefect: { numerator: 0, denominator: 2, value: 0, coverage: "complete" },
    costUsd: { numerator: 6, denominator: 2, value: 3, coverage: "complete" },
    humanReviewMinutes: { numerator: 12, denominator: 2, value: 6, coverage: "complete" } });
  expect(result.arms.baseline).toMatchObject({ firstPassAcceptance: { numerator: 1, denominator: 2, value: 0.5 },
    followupEscapedDefect: { numerator: 1, denominator: 2, value: 0.5 },
    costUsd: { value: 5 }, humanReviewMinutes: { value: 12.5 } });
});

it.each([
  ["incomplete-candidate-ordering", { orderingComplete: false, candidates: [] }],
  ["incomplete-candidate-ordering", { orderingComplete: true, candidates: [] }],
  ["incomplete-candidate-ordering", { orderingComplete: true, candidates: [{ ordinal: 2, decision: "accepted", evidence: ["x"] }] }],
  ["incomplete-candidate-ordering", { orderingComplete: true, candidates: [
    { ordinal: 1, decision: "rejected", evidence: ["x"] }, { ordinal: 1, decision: "accepted", evidence: ["x"] },
  ] }],
  ["missing-candidate-decision", { orderingComplete: true, candidates: [{ ordinal: 1, evidence: ["x"] }] }],
  ["missing-candidate-evidence", { orderingComplete: true, candidates: [{ ordinal: 1, decision: "accepted", evidence: [] }] }],
  ["nonterminal-acceptance", { orderingComplete: true, candidates: [
    { ordinal: 1, decision: "accepted", evidence: ["x"] }, { ordinal: 2, decision: "rejected", evidence: ["x"] },
  ] }],
] satisfies [string, AuditExperimentUnit["firstPass"]][])("omits invalid first-pass history: %s", (reason, history) => {
  const candidate = unit("candidate");
  candidate.firstPass = history;
  const result = evaluateAuditExperiment(trial([candidate, unit("baseline")]));
  expect(result.arms.candidate.firstPassAcceptance).toMatchObject({ denominator: 0, value: null,
    omissions: [{ unitId: candidate.id, reason }] });
  expect(result.arms.baseline.firstPassAcceptance.denominator).toBe(1);
});

it("counts explicit rejection as first-pass failure but never as an accepted defect denominator", () => {
  const candidate = unit("candidate");
  candidate.firstPass!.candidates = [{ ordinal: 1, decision: "rejected", evidence: ["rejection"] }];
  const result = evaluateAuditExperiment(trial([candidate, unit("baseline")]));
  expect(result.arms.candidate.firstPassAcceptance).toMatchObject({ denominator: 1, numerator: 0, value: 0 });
  expect(result.arms.candidate.followupEscapedDefect).toMatchObject({ denominator: 0, value: null,
    omissions: [{ reason: "no-accepted-candidate" }] });
});

it.each([
  ["missing-acceptance-time", (u: AuditExperimentUnit) => { delete u.firstPass!.candidates[0]!.acceptedAtMs; }],
  ["incomplete-followup", (u: AuditExperimentUnit) => { delete u.followup; }],
  ["incomplete-followup", (u: AuditExperimentUnit) => { u.followup!.coverage = "partial"; }],
  ["insufficient-review-horizon", (u: AuditExperimentUnit) => { u.followup!.throughMs = 199; }],
  ["insufficient-review-horizon", (u: AuditExperimentUnit) => { u.followup!.fromMs = 101; }],
  ["invalid-defect-evidence", (u: AuditExperimentUnit) => { u.followup!.defects = [{ observedAtMs: 150, evidence: [] }]; }],
] as const)("guards escaped-defect rates: %s", (reason, change) => {
  const candidate = unit("candidate");
  change(candidate);
  const result = evaluateAuditExperiment(trial([candidate, unit("baseline")], true));
  expect(result.arms.candidate.followupEscapedDefect).toMatchObject({ denominator: 0, value: null, omissions: [{ reason }] });
});

it.each([
  ["observed-confounding", (u: AuditExperimentUnit) => { u.confounders = ["different-model-and-reviewer"]; }],
  ["brief-mismatch", (u: AuditExperimentUnit) => { u.briefRevision = "r2"; }],
  ["checkpoint-mismatch", (u: AuditExperimentUnit) => { u.checkpoint = "other"; }],
  ["missing-unit-evidence-or-identity", (u: AuditExperimentUnit) => { u.evidence = []; }],
] as const)("excludes both matched arms for %s", (reason, change) => {
  const baseline = unit("baseline");
  change(baseline);
  const result = evaluateAuditExperiment(trial([unit("candidate"), baseline]));
  for (const arm of [result.arms.baseline, result.arms.candidate]) {
    expect(arm.eligible).toBe(0);
    expect(arm.omissions).toMatchObject([{ reason }]);
    expect(arm.firstPassAcceptance.value).toBeNull();
  }
});

it("excludes ambiguous matching and rejects duplicate evidence identities", () => {
  const extra = unit("baseline");
  extra.id = "baseline-extra";
  const result = evaluateAuditExperiment(trial([unit("candidate"), unit("baseline"), extra]));
  expect(result.arms.baseline.eligible).toBe(0);
  expect(result.arms.candidate.omissions).toMatchObject([{ reason: "ambiguous-match" }]);
  expect(() => evaluateAuditExperiment(trial([unit("candidate"), unit("candidate")]))).toThrow("unique");
});

it("labels missing and explicitly partial measurements without inventing zero cost or effort", () => {
  const candidate1 = unit("candidate");
  delete candidate1.costUsd;
  candidate1.humanReviewMinutes!.coverage = "partial";
  const candidate2 = unit("candidate", "brief-2");
  candidate2.costUsd!.value = 0;
  delete candidate2.humanReviewMinutes;
  const units = [candidate1, candidate2, unit("baseline"), unit("baseline", "brief-2")];
  const strict = evaluateAuditExperiment(trial(units));
  expect(strict.arms.candidate.costUsd).toMatchObject({ numerator: 0, denominator: 1, value: 0, coverage: "partial" });
  expect(strict.arms.candidate.humanReviewMinutes).toMatchObject({ denominator: 0, value: null, coverage: "unknown" });
  const partial = evaluateAuditExperiment(trial(units, true));
  expect(partial.arms.candidate.humanReviewMinutes).toMatchObject({ numerator: 5, denominator: 1, value: 5, coverage: "partial" });
});

it.each([NaN, Infinity, -1])("omits invalid measurement %s even with partial reporting enabled", value => {
  const candidate = unit("candidate");
  candidate.costUsd!.value = value;
  candidate.humanReviewMinutes!.evidence = [];
  const result = evaluateAuditExperiment(trial([candidate, unit("baseline")], true));
  expect(result.arms.candidate.costUsd).toMatchObject({ denominator: 0, value: null });
  expect(result.arms.candidate.humanReviewMinutes).toMatchObject({ denominator: 0, value: null });
});

it("is deterministic without mutating the supplied evidence", () => {
  const input = trial([unit("candidate", "z"), unit("baseline", "a"), unit("baseline", "z"), unit("candidate", "a")]);
  const before = structuredClone(input);
  const result = evaluateAuditExperiment(input);
  expect(input).toEqual(before);
  expect(evaluateAuditExperiment({ ...input, units: [...input.units].reverse() })).toEqual(result);
  expect(result.arms.candidate.eligibleUnitIds).toEqual(["candidate:a", "candidate:z"]);
});

it.each([0, -1, NaN, Infinity])("requires a finite positive horizon: %s", followupHorizonMs => {
  expect(() => evaluateAuditExperiment({ ...trial([]), followupHorizonMs })).toThrow("horizon");
});
