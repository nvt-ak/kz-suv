export type AuditExperimentArm = "candidate" | "baseline";
export type AuditExperimentCoverage = "complete" | "partial" | "unknown";

export interface AuditExperimentUnit {
  id: string;
  arm: AuditExperimentArm;
  task: string;
  briefId: string;
  briefRevision: string;
  matchKey: string;
  checkpoint: string;
  evidence: readonly string[];
  /** Explicitly observed confounders; an empty list asserts none were identified. */
  confounders: readonly string[];
  firstPass?: {
    orderingComplete: boolean;
    candidates: readonly {
      ordinal: number;
      decision?: "accepted" | "rejected";
      acceptedAtMs?: number;
      evidence: readonly string[];
    }[];
  };
  followup?: {
    coverage: AuditExperimentCoverage;
    fromMs: number;
    throughMs: number;
    evidence: readonly string[];
    defects: readonly { observedAtMs: number; evidence: readonly string[] }[];
  };
  costUsd?: AuditExperimentMeasurement;
  humanReviewMinutes?: AuditExperimentMeasurement;
}

export interface AuditExperimentMeasurement {
  value: number;
  coverage: AuditExperimentCoverage;
  evidence: readonly string[];
}

export interface AuditExperimentInput {
  checkpoint: string;
  followupHorizonMs: number;
  allowPartialMeasurements?: boolean;
  units: readonly AuditExperimentUnit[];
}

export interface AuditExperimentOmission {
  unitId: string;
  reason: string;
}

export interface AuditExperimentMetric {
  /** Successes for rates, observed sum for costs/effort; null when unobserved. */
  numerator: number | null;
  denominator: number;
  /** Fraction for rates, mean per observed unit for costs/effort. */
  value: number | null;
  coverage: AuditExperimentCoverage;
  unitIds: string[];
  omissions: AuditExperimentOmission[];
}

export interface AuditExperimentResult {
  checkpoint: string;
  followupHorizonMs: number;
  interpretation: "descriptive-only";
  causalEffect: null;
  policyChange: null;
  arms: Record<
    AuditExperimentArm,
    {
      submitted: number;
      eligible: number;
      eligibleUnitIds: string[];
      omissions: AuditExperimentOmission[];
      firstPassAcceptance: AuditExperimentMetric;
      followupEscapedDefect: AuditExperimentMetric;
      costUsd: AuditExperimentMetric;
      humanReviewMinutes: AuditExperimentMetric;
    }
  >;
}

type Observation = { value: number; partial?: boolean } | { reason: string };
const hasEvidence = (refs: readonly string[]): boolean =>
  refs.length > 0 && refs.every((ref) => ref.trim().length > 0);

function firstPass(unit: AuditExperimentUnit): Observation {
  const history = unit.firstPass;
  if (!history?.orderingComplete || history.candidates.length === 0)
    return { reason: "incomplete-candidate-ordering" };
  // Ordinals, not input array order, are authoritative. Never mutate caller evidence.
  const candidates = [...history.candidates].sort(
    (a, b) => a.ordinal - b.ordinal,
  );
  for (const [index, candidate] of candidates.entries()) {
    if (candidate.ordinal !== index + 1)
      return { reason: "incomplete-candidate-ordering" };
    if (candidate.decision !== "accepted" && candidate.decision !== "rejected")
      return { reason: "missing-candidate-decision" };
    if (!hasEvidence(candidate.evidence))
      return { reason: "missing-candidate-evidence" };
    if (candidate.decision === "accepted" && index !== candidates.length - 1)
      return { reason: "nonterminal-acceptance" };
  }
  return { value: candidates[0]!.decision === "accepted" ? 1 : 0 };
}

function escapedDefect(
  unit: AuditExperimentUnit,
  horizon: number,
): Observation {
  const first = firstPass(unit);
  if ("reason" in first) return first;
  const accepted = unit.firstPass!.candidates.find(
    (candidate) => candidate.decision === "accepted",
  );
  if (!accepted) return { reason: "no-accepted-candidate" };
  const start = accepted.acceptedAtMs;
  if (
    start === undefined ||
    !Number.isFinite(start) ||
    !Number.isFinite(start + horizon)
  )
    return { reason: "missing-acceptance-time" };
  const followup = unit.followup;
  if (
    !followup ||
    followup.coverage !== "complete" ||
    !hasEvidence(followup.evidence)
  )
    return { reason: "incomplete-followup" };
  // Earlier surveillance cannot stand in for an explicit acceptance-aligned window.
  if (
    !Number.isFinite(followup.fromMs) ||
    !Number.isFinite(followup.throughMs) ||
    followup.fromMs !== start ||
    followup.throughMs < start + horizon
  ) {
    return { reason: "insufficient-review-horizon" };
  }
  if (
    followup.defects.some(
      (defect) =>
        !Number.isFinite(defect.observedAtMs) ||
        !hasEvidence(defect.evidence) ||
        defect.observedAtMs < start ||
        defect.observedAtMs > followup.throughMs,
    )
  )
    return { reason: "invalid-defect-evidence" };
  return {
    value: followup.defects.some(
      (defect) => defect.observedAtMs <= start + horizon,
    )
      ? 1
      : 0,
  };
}

function measurement(
  value: AuditExperimentMeasurement | undefined,
  allowPartial: boolean,
): Observation {
  if (!value || value.coverage === "unknown")
    return { reason: "unobserved-measurement" };
  if (
    !Number.isFinite(value.value) ||
    value.value < 0 ||
    !hasEvidence(value.evidence)
  )
    return { reason: "invalid-measurement" };
  if (value.coverage === "partial" && !allowPartial)
    return { reason: "partial-measurement-not-enabled" };
  return { value: value.value, partial: value.coverage === "partial" };
}

function metric(
  units: readonly AuditExperimentUnit[],
  excluded: ReadonlyMap<string, string>,
  observe: (unit: AuditExperimentUnit) => Observation,
): AuditExperimentMetric {
  const unitIds: string[] = [];
  const omissions: AuditExperimentOmission[] = [];
  let sum = 0;
  let partial = false;
  for (const unit of units) {
    const reason = excluded.get(unit.id);
    const observation = reason ? { reason } : observe(unit);
    if ("reason" in observation)
      omissions.push({ unitId: unit.id, reason: observation.reason });
    else {
      unitIds.push(unit.id);
      sum += observation.value;
      partial ||= observation.partial === true;
    }
  }
  return {
    numerator: unitIds.length ? sum : null,
    denominator: unitIds.length,
    value: unitIds.length ? sum / unitIds.length : null,
    coverage:
      unitIds.length === 0
        ? "unknown"
        : partial || omissions.length > 0
          ? "partial"
          : "complete",
    unitIds,
    omissions,
  };
}

/** Evaluate only supplied observations. No I/O, inferred baseline, causal estimate, or policy mutation. */
export function evaluateAuditExperiment(
  input: AuditExperimentInput,
): AuditExperimentResult {
  if (
    !input.checkpoint.trim() ||
    !Number.isFinite(input.followupHorizonMs) ||
    input.followupHorizonMs <= 0
  ) {
    throw new Error(
      "A checkpoint and positive finite follow-up horizon are required",
    );
  }
  const ids = new Set<string>();
  const groups = new Map<string, AuditExperimentUnit[]>();
  const excluded = new Map<string, string>();
  const units = [...input.units].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  for (const unit of units) {
    if (!unit.id.trim() || ids.has(unit.id))
      throw new Error("Evidence unit IDs must be nonempty and unique");
    if (unit.arm !== "candidate" && unit.arm !== "baseline")
      throw new Error("Unknown experiment arm");
    ids.add(unit.id);
    const group = groups.get(unit.matchKey);
    if (group) group.push(unit);
    else groups.set(unit.matchKey, [unit]);
  }
  for (const group of groups.values()) {
    let reason: string | undefined;
    if (
      group.some(
        (unit) =>
          !unit.matchKey.trim() ||
          !unit.task.trim() ||
          !unit.briefId.trim() ||
          !unit.briefRevision.trim() ||
          !hasEvidence(unit.evidence),
      )
    )
      reason = "missing-unit-evidence-or-identity";
    else if (group.some((unit) => unit.checkpoint !== input.checkpoint))
      reason = "checkpoint-mismatch";
    else if (group.some((unit) => unit.confounders.length > 0))
      reason = "observed-confounding";
    else if (
      !group.some((unit) => unit.arm === "candidate") ||
      !group.some((unit) => unit.arm === "baseline")
    )
      reason = "no-observed-counterpart";
    else if (group.length !== 2) reason = "ambiguous-match";
    else if (
      group[0]!.briefId !== group[1]!.briefId ||
      group[0]!.briefRevision !== group[1]!.briefRevision
    )
      reason = "brief-mismatch";
    if (reason) for (const unit of group) excluded.set(unit.id, reason);
  }
  const arm = (
    name: AuditExperimentArm,
  ): AuditExperimentResult["arms"][AuditExperimentArm] => {
    const selected = units.filter((unit) => unit.arm === name);
    const eligibleUnitIds = selected
      .filter((unit) => !excluded.has(unit.id))
      .map((unit) => unit.id);
    return {
      submitted: selected.length,
      eligible: eligibleUnitIds.length,
      eligibleUnitIds,
      omissions: selected
        .filter((unit) => excluded.has(unit.id))
        .map((unit) => ({ unitId: unit.id, reason: excluded.get(unit.id)! })),
      firstPassAcceptance: metric(selected, excluded, firstPass),
      followupEscapedDefect: metric(selected, excluded, (unit) =>
        escapedDefect(unit, input.followupHorizonMs),
      ),
      costUsd: metric(selected, excluded, (unit) =>
        measurement(unit.costUsd, input.allowPartialMeasurements === true),
      ),
      humanReviewMinutes: metric(selected, excluded, (unit) =>
        measurement(
          unit.humanReviewMinutes,
          input.allowPartialMeasurements === true,
        ),
      ),
    };
  };
  return {
    checkpoint: input.checkpoint,
    followupHorizonMs: input.followupHorizonMs,
    interpretation: "descriptive-only",
    causalEffect: null,
    policyChange: null,
    arms: { candidate: arm("candidate"), baseline: arm("baseline") },
  };
}
