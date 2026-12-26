export const CHECK_KINDS = ["test", "build", "lint", "typecheck"] as const;
export const TOOL_RISKS = ["destructive", "deploy", "git_push"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
export type ToolRisk = (typeof TOOL_RISKS)[number];
/** `hidden:<keyed hash>` replaces a path outside the repository. */
export type ToolTarget = { path: string; location: "cwd" | "repo" | "outside"; existed: boolean };
export type ToolAudit = {
  action: "read" | "search" | "edit" | "shell" | "other";
  effect: "none" | "write" | "unknown";
  fingerprint: string;
  targets?: ToolTarget[] | undefined;
  targetsTruncated?: boolean | undefined;
  checks?: CheckKind[] | undefined;
  /** Directory the checks ran in; absent when the command does not show it. */
  checkScope?: Pick<ToolTarget, "path" | "location"> | undefined;
  /** False when the exit code may belong to another command, e.g. `npm test | tail`. */
  conclusive?: boolean | undefined;
  risks?: ToolRisk[] | undefined;
  exitCode?: number | undefined;
  background?: boolean | undefined;
};

type Call = { id: string; subject: string; tool: string; briefRevision: string | null; execution: string | null; audit?: ToolAudit };
export type Attempt = { call: string; attempt: number; startedAt?: string; endedAt?: string; outcome: "success" | "failure" | "uncertain";
  briefRevision: string | null; execution: string | null };
type Step = { call: Call; audit: ToolAudit | undefined; start: number; end: number; result: "pass" | "fail" | "unknown" };

export type VerificationStatus = "verified" | "failing" | "stale" | "none" | "unknown" | "no_edits";
export type Verification = { status: VerificationStatus; reason: string; lastEditAt: string | null; lastPassAt: string | null; checks: CheckKind[] };
export type FailureState = "recovered" | "unresolved" | "unknown";

const LOOP_THRESHOLD = 3;

/** A failed outcome always fails; a pass needs an explicit zero exit from a conclusive foreground check. */
function resultOf(audit: ToolAudit | undefined, outcome: Attempt["outcome"]): Step["result"] {
  if (outcome === "failure") return "fail";
  if (outcome === "uncertain" || audit?.background) return "unknown";
  if (!audit?.checks?.length) return "pass";
  if (audit.exitCode !== undefined && audit.exitCode !== 0)
    // A non-conclusive exit code may belong to another command, e.g. `npm test | tail`.
    return audit.conclusive === true ? "fail" : "unknown";
  return audit.conclusive === true && audit.exitCode === 0 ? "pass" : "unknown";
}

/** Paths are relative to one working directory; hashed outside paths cannot prove containment. */
function covers(scope: ToolAudit["checkScope"], file: ToolTarget): boolean {
  if (!scope || scope.path.startsWith("hidden:") || file.path.startsWith("hidden:")) return false;
  const directory = scope.path === "." ? [] : scope.path.split("/");
  const target = file.path.split("/");
  let shared = 0;
  while (shared < directory.length && directory[shared] === target[shared]) shared++;
  return directory.slice(shared).every((part) => part === "..") && target[shared] !== "..";
}

function verify(steps: Step[]) {
  const known = steps.every((step) => step.audit && Number.isFinite(step.start) && Number.isFinite(step.end));
  // A rejected edit changes nothing; a failed shell command may still have written before failing.
  const edits = steps.filter((s) => s.audit?.effect === "write" && !(s.audit.action === "edit" && s.result === "fail"));
  const opaque = steps.filter((s) => s.audit?.effect === "unknown");
  const checks = steps.filter((s) => s.audit?.checks?.length);
  const lastEdit = edits.reduce<Step | undefined>((last, s) => (!last || s.end > last.end ? s : last), undefined);
  const files = edits.flatMap((s) => s.audit!.targets ?? []);
  const unlisted = edits.some((s) => !s.audit!.targets || s.audit!.targetsTruncated);
  const passes = checks.filter((s) => s.result === "pass");
  const lastPass = passes.findLast((s) => files.some((file) => covers(s.audit!.checkScope, file)));
  const base = {
    lastEditAt: lastEdit && Number.isFinite(lastEdit.end) ? new Date(lastEdit.end).toISOString() : null,
    lastPassAt: lastPass && Number.isFinite(lastPass.start) ? new Date(lastPass.start).toISOString() : null,
    checks: [] as CheckKind[],
  };
  const as = (status: VerificationStatus, reason: string, kinds: CheckKind[] = []) =>
    ({ ...base, status, reason, checks: kinds });
  if (!steps.length) return as("unknown", "No tool calls retained");
  if (!known) return as("unknown", "Some calls lack audit metadata or timing");
  if (!lastEdit)
    return opaque.length ? as("unknown", "Some calls may have changed files") : as("no_edits", "No edits observed");

  const latest = new Map<string, { kind: CheckKind; step: Step }>();
  for (const step of checks)
    if (step.start >= lastEdit.end && step.result !== "unknown" && files.some((file) => covers(step.audit!.checkScope, file)))
      for (const kind of step.audit!.checks!) latest.set(`${kind}:${step.audit!.checkScope!.path}`, { kind, step });
  const kinds = (result: Step["result"]) =>
    [...new Set([...latest.values()].filter(({ step }) => step.result === result).map(({ kind }) => kind))];
  const failing = kinds("fail");
  if (failing.length) return as("failing", "Latest check command after the last edit failed", failing);
  const passing = kinds("pass");
  if (passing.length) {
    if (unlisted || !files.every((file) => [...latest.values()].some(({ step }) => covers(step.audit!.checkScope, file))))
      return as("unknown", "The passing check is not known to cover every edited file", passing);
    const since = Math.max(...[...latest.values()].map(({ step }) => step.start));
    return opaque.some((s) => s.end > since)
      ? as("unknown", "An unclassified call ran after the passing check", passing)
      : as("verified", "Check passed after the last edit", passing);
  }
  const after = checks.filter((s) => s.start >= lastEdit.end);
  if (after.some((s) => s.result !== "unknown"))
    return as("unknown", "A check ran after the last edit but is not known to cover the edited files");
  if (after.length) return as("unknown", "A check ran after the last edit but its result is not visible");
  if (lastEdit.audit?.checks?.length) return as("unknown", "The last edit and a check ran in the same command; their order is not visible");
  if (opaque.some((s) => s.end > lastEdit.end)) return as("unknown", "An unclassified call after the last edit may have been a check");
  if (lastPass) return as("stale", "Last passing check started before the last edit ended", lastPass.audit!.checks!);
  return passes.length
    ? as("unknown", "A check passed before the last edit but is not known to cover the edited files")
    : as("none", "Files were edited but no passing check was observed");
}

/** What a later success must cover to count as following up a failure. */
function recoveryKeys(audit: ToolAudit | undefined): string[] {
  if (!audit) return [];
  if (audit.checks) return audit.checkScope ? audit.checks.map((kind) => `check:${kind}:${audit.checkScope!.path}`) : [];
  if (audit.action !== "read" && audit.action !== "edit") return [];
  if (audit.targetsTruncated) return [];
  return (audit.targets ?? []).map((file) => `${audit.action}:${file.path}`);
}

function trackFailures(steps: Step[]) {
  const successes = new Map<string, Step[]>();
  for (const step of steps)
    if (step.result === "pass")
      for (const key of recoveryKeys(step.audit)) successes.set(key, [...(successes.get(key) ?? []), step]);
  return steps
    .filter((step) => step.result === "fail")
    .map((step) => {
      const keys = recoveryKeys(step.audit);
      const later = keys.map((key) => successes.get(key)?.find((s) => s.start >= step.end));
      // A later pass of the same kind in an unknown directory may or may not be the follow-up.
      const ambiguous = steps.some(
        (s) => s.result === "pass" && s.start >= step.end && s.audit?.checks?.length && !s.audit.checkScope &&
          s.audit.checks.some((kind) => step.audit?.checks?.includes(kind)),
      );
      const state: FailureState = !keys.length
        ? "unknown"
        : later.every(Boolean) ? "recovered" : ambiguous ? "unknown" : "unresolved";
      return { call: step.call.id, state, laterSuccess: state === "recovered" ? later.at(-1)!.call.id : null };
    });
}

function trackLoops(steps: Step[]) {
  const loops = new Map<string, { call: string; tool: string; count: number }>();
  let counts = new Map<string, number>();
  for (const step of steps) {
    // Re-running the same command after an edit is normal iteration, not a loop.
    if (!step.audit || step.call.tool === "wait") continue;
    const key = step.audit.fingerprint;
    if (step.audit.effect === "write" && step.result === "pass") counts = new Map([[key, counts.get(key) ?? 0]]);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count >= LOOP_THRESHOLD && count > (loops.get(key)?.count ?? 0))
      loops.set(key, { call: step.call.id, tool: step.call.tool, count });
  }
  return [...loops.values()];
}

function trackChanges(steps: Step[]) {
  const files = new Map<string, { path: string; location: ToolTarget["location"]; read: "observed" | "not_observed" | "unknown" | "new_file" }>();
  const seen = new Set<string>();
  let otherReader = false;
  let untracked = 0;
  for (const { audit, result } of steps) {
    if (!audit || audit.action === "shell" || audit.action === "search" || audit.effect === "unknown") otherReader = true;
    if (audit?.action === "read" && result === "pass") for (const file of audit.targets ?? []) seen.add(file.path);
    if (audit?.effect !== "write" || (audit.action === "edit" && result === "fail")) continue;
    if (!audit.targets || audit.targetsTruncated) untracked++;
    for (const file of audit.targets ?? []) {
      if (!files.has(file.path))
        files.set(file.path, {
          path: file.path, location: file.location,
          read: !file.existed ? "new_file" : seen.has(file.path) ? "observed" : otherReader ? "unknown" : "not_observed",
        });
      seen.add(file.path);
    }
  }
  return { files: [...files.values()], untracked };
}

/** Review signals for one (briefRevision, execution) partition. */
export type ExecutionAssessment = {
  classified: number;
  total: number;
  results: Record<string, Step["result"]>;
  verification: Verification;
  failures: { call: string; state: FailureState; laterSuccess: string | null }[];
  changes: { files: { path: string; location: ToolTarget["location"]; read: "observed" | "not_observed" | "unknown" | "new_file" }[]; untracked: number };
  risks: { call: string; risk: ToolRisk }[];
  loops: { call: string; tool: string; count: number }[];
  time: { tools: { tool: string; calls: number; ms: number }[]; slowest: { call: string; tool: string; ms: number } | null };
};

function assess(calls: Call[], attempts: Attempt[]): ExecutionAssessment {
  const latest = new Map<string, Attempt>();
  for (const attempt of attempts)
    if (attempt.attempt >= (latest.get(attempt.call)?.attempt ?? 0)) latest.set(attempt.call, attempt);
  const steps = calls
    .map((call): Step => {
      const attempt = latest.get(call.subject);
      return {
        call, audit: call.audit,
        start: Date.parse(attempt?.startedAt ?? ""), end: Date.parse(attempt?.endedAt ?? ""),
        result: attempt ? resultOf(call.audit, attempt.outcome) : "unknown",
      };
    })
    .sort((a, b) => (a.start || 0) - (b.start || 0));
  const tools = new Map<string, { tool: string; calls: number; ms: number }>();
  let slowest: { call: string; tool: string; ms: number } | null = null;
  for (const { call, start, end } of steps) {
    const ms = end - start;
    if (!(ms >= 0)) continue;
    const total = tools.get(call.tool) ?? { tool: call.tool, calls: 0, ms: 0 };
    total.calls++;
    total.ms += ms;
    tools.set(call.tool, total);
    if (!slowest || ms > slowest.ms) slowest = { call: call.id, tool: call.tool, ms };
  }
  return {
    classified: steps.filter((step) => step.audit).length,
    total: steps.length,
    results: Object.fromEntries(steps.map((step) => [step.call.id, step.result])),
    verification: verify(steps),
    failures: trackFailures(steps),
    changes: trackChanges(steps),
    risks: steps.flatMap(({ call, audit }) => (audit?.risks ?? []).map((risk) => ({ call: call.id, risk }))),
    loops: trackLoops(steps),
    time: { tools: [...tools.values()].sort((a, b) => b.ms - a.ms), slowest },
  };
}

export type ExecutionAudit = {
  /** One assessment per explicit (briefRevision, execution) pair, in first-seen call order. */
  partitions: (ExecutionAssessment & { briefRevision: string; execution: string })[];
  /** Calls missing a revision or execution; they are counted and referenced but never assessed. */
  unlinked: { calls: number; attempts: number; failedAttempts: number; references: string[] };
  totals: { calls: number; classified: number; partitioned: number; unlinked: number };
};

/** Derives review signals per explicit revision and execution. These point a reviewer at evidence; they are not a verdict. */
export function auditExecution(calls: Call[], attempts: Attempt[]): ExecutionAudit {
  const groups = new Map<string, { briefRevision: string; execution: string; calls: Call[] }>();
  const unlinked: Call[] = [];
  for (const call of calls) {
    if (!call.briefRevision || !call.execution) {
      unlinked.push(call);
      continue;
    }
    const key = JSON.stringify([call.briefRevision, call.execution]);
    const group = groups.get(key) ?? { briefRevision: call.briefRevision, execution: call.execution, calls: [] };
    group.calls.push(call);
    groups.set(key, group);
  }
  const linked = new Set<Attempt>();
  const partitions = [...groups.values()].map((group) => {
    const subjects = new Set(group.calls.map((call) => call.subject));
    const scoped = attempts.filter((a) => a.briefRevision === group.briefRevision && a.execution === group.execution && subjects.has(a.call));
    for (const attempt of scoped) linked.add(attempt);
    return { briefRevision: group.briefRevision, execution: group.execution, ...assess(group.calls, scoped) };
  });
  const orphaned = attempts.filter((a) => !linked.has(a));
  return {
    partitions,
    unlinked: { calls: unlinked.length, attempts: orphaned.length, failedAttempts: orphaned.filter((a) => a.outcome === "failure").length, references: unlinked.map((call) => call.id) },
    totals: { calls: calls.length, classified: calls.filter((call) => call.audit).length, partitioned: calls.length - unlinked.length, unlinked: unlinked.length },
  };
}
