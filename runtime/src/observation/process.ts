import { spawnSync } from "node:child_process";
import type { CanonicalRegistry, Evidence } from "../persistence/canonical.js";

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
