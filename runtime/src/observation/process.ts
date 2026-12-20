import { spawnSync } from "node:child_process";
import type { CanonicalRegistry, Evidence } from "../persistence/canonical.js";
import {
  psStartTimeLookup,
  type ProcessIdentity,
} from "../lifecycle/identity.js";

/** Explicit local PID only; no signals, discovery, or mapping to a terminal. */
export function readLocalProcess(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0)
    throw new Error("Positive PID required");
  const result = psStartTimeLookup(pid);
  return result.kind === "ok"
    ? {
        kind: "observed" as const,
        identity: { pid, startedAt: result.startedAt },
      }
    : result;
}

/** Second-resolution start time is limited continuity evidence, not a dispatch identity. */
export function verifyLocalProcess(prior: ProcessIdentity) {
  if (!prior.startedAt.trim())
    throw new Error("Prior process start time required");
  const current = readLocalProcess(prior.pid);
  const evidence = [
    "local ps (PID and start time; seconds resolution; no terminal binding)",
  ];
  if (current.kind === "unavailable")
    return {
      state: "manual_required",
      continuity: "unknown",
      confidence: "unknown",
      evidence,
    } as const;
  if (current.kind === "not_found")
    return {
      state: "degraded",
      continuity: "not-found",
      confidence: "limited",
      evidence,
    } as const;
  return prior.startedAt === current.identity.startedAt
    ? ({
        state: "healthy",
        continuity: "matching-pid-start",
        confidence: "limited",
        evidence,
      } as const)
    : ({
        state: "degraded",
        continuity: "different-process",
        confidence: "limited",
        evidence,
      } as const);
}

/** Bounded explicit PID observation, not process discovery, agent detection or session identity. */
export function observeProcess(
  registry: CanonicalRegistry,
  machineId: string,
  pid: number,
  evidence: Evidence,
): { health: "healthy" | "unknown"; entityId: string | null } {
  if (!Number.isSafeInteger(pid) || pid <= 0)
    throw new Error("Positive PID required");
  const result = spawnSync(
    "ps",
    ["-p", String(pid), "-o", "lstart=", "-o", "ppid="],
    {
      encoding: "utf8",
      timeout: 1000,
      maxBuffer: 4096,
      env: { PATH: "/bin:/usr/bin", LC_ALL: "C" },
    },
  );
  if (result.error || result.status !== 0)
    return { health: "unknown", entityId: null };
  const match = result.stdout.trim().match(/^(.+?)\s+(\d+)$/);
  if (!match) return { health: "unknown", entityId: null };
  const startedAt = match[1]!;
  const entity = registry.identify(
    {
      kind: "process",
      scope: machineId,
      externalId: `${pid}:${startedAt}`,
      identityEvidence: evidence.evidence,
    },
    evidence,
  );
  registry.recordFact(entity.id, "process", {
    ...evidence,
    value: { pid, startedAt, ppid: Number(match[2]), resolution: "seconds" },
  });
  return { health: "healthy", entityId: entity.id };
}
