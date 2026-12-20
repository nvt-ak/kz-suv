import { spawnSync } from "node:child_process";

/**
 * Process identity is (pid, start time) — never pid alone. A recycled pid with a
 * different start time is a different process and must never be signalled.
 */
export interface ProcessIdentity {
  readonly pid: number;
  /** `ps -o lstart=` output; stable for the process lifetime, second resolution. */
  readonly startedAt: string;
}

/**
 * Result of reading a process start time. `not_found` and `unavailable` are
 * distinct on purpose: "ps says no such process" is evidence, "ps could not be
 * run" is not. Collapsing both to null would let an identity lookup failure be
 * mistaken for a dead owner and reclaim a lock held by a live process.
 */
export type StartTimeLookup =
  | { readonly kind: "ok"; readonly startedAt: string }
  | { readonly kind: "not_found" }
  | { readonly kind: "unavailable"; readonly reason: string };

export type StartTimeLookupFn = (pid: number) => StartTimeLookup;

/** Default lookup backed by `ps`. Locale-pinned: the string is persisted. */
export const psStartTimeLookup: StartTimeLookupFn = (pid) => {
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 5_000,
    // Locale-stable output: the daemon records this string and a later `stop`
    // compares it. A locale change must not read as "pid reused".
    env: { ...process.env, LC_ALL: "C", LANG: "C" },
  });
  if (result.error !== undefined) {
    const code = (result.error as NodeJS.ErrnoException).code;
    return { kind: "unavailable", reason: code ?? result.error.message };
  }
  const stdout = (result.stdout ?? "").trim();
  if (result.status === 0) {
    return stdout.length > 0
      ? { kind: "ok", startedAt: stdout }
      : { kind: "unavailable", reason: "ps returned no start time" };
  }
  const stderr = (result.stderr ?? "").trim().slice(0, 200);
  // An error on stderr is not evidence of an absent process.
  if (result.status === 1 && !stdout && !stderr) return { kind: "not_found" };
  return {
    kind: "unavailable",
    reason: `ps exited ${String(result.status)}${stderr.length > 0 ? `: ${stderr}` : ""}`,
  };
};

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: exists but owned by another user — alive, not ours to touch.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Reads current identity of `pid`, or null when it cannot be established. */
export function readIdentity(
  pid: number,
  lookup: StartTimeLookupFn = psStartTimeLookup,
): ProcessIdentity | null {
  if (!isProcessAlive(pid)) return null;
  const current = lookup(pid);
  return current.kind === "ok" ? { pid, startedAt: current.startedAt } : null;
}

export function ownIdentity(
  lookup: StartTimeLookupFn = psStartTimeLookup,
): ProcessIdentity | null {
  return readIdentity(process.pid, lookup);
}

/**
 * Verifies that `identity` still refers to the same running process.
 *
 * - `owned`: alive and start time matches.
 * - `pid_reused`: alive, but a different process now holds that pid — the
 *   recorded process is proven dead.
 * - `gone`: the kernel reports no such process.
 * - `unknown`: alive but identity could not be read. Never treated as dead.
 */
export type IdentityVerdict = "owned" | "pid_reused" | "gone" | "unknown";

export function verifyIdentity(
  identity: ProcessIdentity,
  lookup: StartTimeLookupFn = psStartTimeLookup,
): IdentityVerdict {
  if (!isProcessAlive(identity.pid)) return "gone";
  const current = lookup(identity.pid);
  if (current.kind === "unavailable") return "unknown";
  // kill(pid, 0) says alive while ps reports no such process: contradictory
  // evidence. Refuse to pick a side rather than declare the owner dead.
  if (current.kind === "not_found") return "unknown";
  return current.startedAt === identity.startedAt ? "owned" : "pid_reused";
}
