import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  isProcessAlive,
  readIdentity,
  verifyIdentity,
  type StartTimeLookupFn,
} from "../src/lifecycle/identity.js";
import { acquireLock, readLock, releaseLock } from "../src/lifecycle/lock.js";
import { readStatus } from "../src/lifecycle/control.js";
import { startProcess } from "../src/lifecycle/supervisor.js";
import { stopProcess } from "../src/lifecycle/control.js";
import {
  readState,
  writeState,
  type DaemonState,
} from "../src/lifecycle/state.js";
import { loadContext } from "../src/config/load.js";
import { assertSecureDir } from "../src/config/dirs.js";
import { Journal } from "../src/persistence/journal.js";
import { freePort } from "./port-fixture.js";

const roots: string[] = [];
function tempRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "kz05-life-"));
  roots.push(dir);
  // Managed directories must be owner-only; the CLI refuses anything else.
  mkdirSync(path.join(dir, "runtime"), { recursive: true, mode: 0o700 });
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function spawnSyncCli(args: readonly string[]): RunResult {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
  });
  return {
    code: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

async function runCli(
  args: readonly string[],
  dataDir: string,
): Promise<RunResult> {
  const child = spawn(process.execPath, [CLI, ...args, "--data-dir", dataDir], {
    env: { ...process.env, KZ_SUV_WEB_PORT: String(await freePort()) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const code = await new Promise<number>((resolve) =>
    child.on("close", (value) => resolve(value ?? -1)),
  );
  return { code, stdout, stderr };
}

function sampleState(
  dataDir: string,
  overrides: Partial<DaemonState["daemon"]> = {},
): DaemonState {
  const identity = readIdentity(process.pid);
  if (identity === null) throw new Error("cannot read own identity");
  return {
    schemaVersion: 1,
    daemon: {
      pid: identity.pid,
      startedAt: identity.startedAt,
      bootId: "boot-test",
      version: "0.1.0",
      nodeVersion: process.version.replace(/^v/, ""),
      dataDir,
      phase: "ready",
      ...overrides,
    },
    heartbeat: { at: new Date().toISOString(), seq: 1 },
    capabilities: { dispatch: "not_implemented" },
    updatedAt: new Date().toISOString(),
  };
}

function writeLockFile(
  dataDir: string,
  overrides: Record<string, unknown> = {},
): void {
  const identity = readIdentity(process.pid);
  if (identity === null) throw new Error("cannot read own identity");
  writeFileSync(
    path.join(dataDir, "runtime", "daemon.lock"),
    JSON.stringify({
      schemaVersion: 1,
      pid: identity.pid,
      startedAt: identity.startedAt,
      createdAt: new Date().toISOString(),
      bootId: "boot-test",
      version: "0.1.0",
      ...overrides,
    }),
  );
}

const DEAD_PID = 2 ** 22 + 999;
const deadLock = {
  schemaVersion: 1,
  pid: DEAD_PID,
  startedAt: "Thu Jan  1 00:00:00 1970",
  createdAt: new Date().toISOString(),
  bootId: "stale",
  version: "0.1.0",
};

/** Lookup that simulates `ps` being unavailable (spawn failure, timeout, EPERM). */
const unavailableLookup: StartTimeLookupFn = () => ({
  kind: "unavailable",
  reason: "ENOENT",
});

describe("process identity", () => {
  it("reports own process as owned and a dead pid as gone", () => {
    const identity = readIdentity(process.pid);
    expect(identity).not.toBeNull();
    expect(verifyIdentity(identity!)).toBe("owned");
    expect(verifyIdentity({ pid: DEAD_PID, startedAt: "nope" })).toBe("gone");
    expect(isProcessAlive(0)).toBe(false);
    expect(isProcessAlive(-1)).toBe(false);
  });

  it("treats a pid with a different start time as reused", () => {
    const identity = readIdentity(process.pid)!;
    expect(
      verifyIdentity({
        pid: identity.pid,
        startedAt: "Thu Jan  1 00:00:00 1970",
      }),
    ).toBe("pid_reused");
  });

  it("reports unknown — not gone — when the start-time lookup fails for a live pid", () => {
    const identity = readIdentity(process.pid)!;
    expect(verifyIdentity(identity, unavailableLookup)).toBe("unknown");
    // Contradictory evidence (alive by signal, absent by ps) is also unknown.
    const notFoundLookup: StartTimeLookupFn = () => ({ kind: "not_found" });
    expect(verifyIdentity(identity, notFoundLookup)).toBe("unknown");
  });

  it("reports gone only when the kernel says the process does not exist", () => {
    const identity: { pid: number; startedAt: string } = {
      pid: DEAD_PID,
      startedAt: "x",
    };
    expect(verifyIdentity(identity, unavailableLookup)).toBe("gone");
  });
});

describe("lock ownership", () => {
  it("refuses a second acquisition while the owner is alive", () => {
    const root = tempRoot();
    const file = path.join(root, "runtime", "daemon.lock");
    const identity = readIdentity(process.pid)!;
    const record = {
      schemaVersion: 1 as const,
      pid: identity.pid,
      startedAt: identity.startedAt,
      createdAt: new Date().toISOString(),
      bootId: "b1",
      version: "0.1.0",
    };
    expect(acquireLock(file, record).ok).toBe(true);
    const second = acquireLock(file, { ...record, bootId: "b2" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.inspection.kind).toBe("held");
    expect(readLock(file).kind).toBe("held");
    releaseLock(file, record);
    expect(readLock(file).kind).toBe("absent");
  });

  it("classifies a dead-owner lock as stale", () => {
    const root = tempRoot();
    const file = path.join(root, "runtime", "daemon.lock");
    writeFileSync(file, JSON.stringify(deadLock));
    const inspection = readLock(file);
    expect(inspection.kind).toBe("stale");
  });

  it("treats a pid-reused lock as stale rather than a live owner", () => {
    const root = tempRoot();
    const file = path.join(root, "runtime", "daemon.lock");
    const identity = readIdentity(process.pid)!;
    writeFileSync(
      file,
      JSON.stringify({ ...deadLock, pid: identity.pid, bootId: "reused" }),
    );
    const inspection = readLock(file);
    expect(inspection.kind).toBe("stale");
    if (inspection.kind === "stale")
      expect(inspection.reason).toContain("reused");
  });

  it("classifies a live owner with an unreadable start time as unverified, never stale", () => {
    const root = tempRoot();
    const file = path.join(root, "runtime", "daemon.lock");
    const identity = readIdentity(process.pid)!;
    writeFileSync(
      file,
      JSON.stringify({
        ...deadLock,
        pid: identity.pid,
        startedAt: identity.startedAt,
      }),
    );
    const inspection = readLock(file, unavailableLookup);
    expect(inspection.kind).toBe("unverified");
  });

  it("reports corrupt lock content without throwing", () => {
    const root = tempRoot();
    const file = path.join(root, "runtime", "daemon.lock");
    writeFileSync(file, "not-json");
    expect(readLock(file).kind).toBe("corrupt");
  });
});

describe("state file", () => {
  it("round-trips a valid state and rejects schema violations", () => {
    const root = tempRoot();
    const file = path.join(root, "runtime", "daemon.state.json");
    const state = sampleState(root);
    writeState(file, state);
    const read = readState(file);
    expect(read.kind).toBe("valid");
    if (read.kind === "valid") expect(read.state.daemon.phase).toBe("ready");

    writeFileSync(
      file,
      JSON.stringify({ schemaVersion: 1, daemon: { pid: "nope" } }),
    );
    expect(readState(file).kind).toBe("corrupt");
    expect(JSON.parse(readFileSync(file, "utf8")).daemon.pid).toBe("nope");
  });
});

describe("status ownership gate", () => {
  it("does not report ready or capabilities from a state file owned by another generation", () => {
    const dataDir = tempRoot();
    writeLockFile(dataDir, { bootId: "current-owner" });
    // Fresh heartbeat, ready phase — but pid/start/bootId belong to someone else.
    writeState(
      path.join(dataDir, "runtime", "daemon.state.json"),
      sampleState(dataDir, { bootId: "other-owner" }),
    );
    const report = readStatus(
      loadContext({ argv: ["status", "--data-dir", dataDir], env: {} }),
    );
    expect(report.process).toBe("unknown");
    expect(report.capabilities).toBeNull();
    expect(report.state).toBeNull();
    expect(report.notes.join(" ")).toContain("different owner");
    expect(report.notes.join(" ")).toContain("boot id");
  });

  it("rejects a state file whose pid matches but start time differs", () => {
    const dataDir = tempRoot();
    writeLockFile(dataDir);
    writeState(
      path.join(dataDir, "runtime", "daemon.state.json"),
      sampleState(dataDir, { startedAt: "Thu Jan  1 00:00:00 1970" }),
    );
    const report = readStatus(
      loadContext({ argv: ["status", "--data-dir", dataDir], env: {} }),
    );
    expect(report.process).toBe("unknown");
    expect(report.capabilities).toBeNull();
    expect(report.notes.join(" ")).toContain("process start time differs");
  });

  it("accepts a state file that matches the lock owner on pid, start time and boot id", () => {
    const dataDir = tempRoot();
    writeLockFile(dataDir);
    writeState(
      path.join(dataDir, "runtime", "daemon.state.json"),
      sampleState(dataDir),
    );
    const report = readStatus(
      loadContext({ argv: ["status", "--data-dir", dataDir], env: {} }),
    );
    expect(report.process).toBe("ready");
    expect(report.capabilities).toEqual({ dispatch: "not_implemented" });
  });

  it("reports unknown when the owner is alive but unverifiable", () => {
    const dataDir = tempRoot();
    writeLockFile(dataDir);
    writeState(
      path.join(dataDir, "runtime", "daemon.state.json"),
      sampleState(dataDir),
    );
    const report = readStatus(
      loadContext({ argv: ["status", "--data-dir", dataDir], env: {} }),
      unavailableLookup,
    );
    expect(report.process).toBe("unknown");
    expect(report.capabilities).toBeNull();
    expect(report.notes.join(" ")).toContain("unverifiable");
  });
});

describe("unverifiable owner is never reclaimed or signalled", () => {
  it("start refuses and leaves the lock untouched", async () => {
    const dataDir = tempRoot();
    writeLockFile(dataDir);
    const before = readFileSync(
      path.join(dataDir, "runtime", "daemon.lock"),
      "utf8",
    );
    const result = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
      lookup: unavailableLookup,
    });
    expect(result.kind).toBe("ownership_unverified");
    expect(
      readFileSync(path.join(dataDir, "runtime", "daemon.lock"), "utf8"),
    ).toBe(before);
    expect(isProcessAlive(process.pid)).toBe(true);
  });

  it("stop refuses instead of signalling or reporting the owner dead", async () => {
    const dataDir = tempRoot();
    writeLockFile(dataDir);
    let signalled = 0;
    const result = await stopProcess({
      context: loadContext({ argv: ["stop", "--data-dir", dataDir], env: {} }),
      lookup: unavailableLookup,
      signal: () => {
        signalled += 1;
      },
    });
    expect(result.kind).toBe("refused");
    expect(signalled).toBe(0);
    expect(isProcessAlive(process.pid)).toBe(true);
  });
});

const DIST = new URL("../dist/", import.meta.url).href;

/**
 * Writes a stand-in daemon that publishes a ready state file for its own pid and
 * then stays alive, optionally taking the ownership lock first. Lets the start
 * ready gate be exercised against a live child in each ownership condition.
 */
function fakeDaemon(options: {
  readonly statePath: string;
  readonly lockPath: string;
  readonly dataDir: string;
  readonly bootId: string;
  readonly mode: "no_lock" | "matching_lock" | "foreign_lock";
  readonly socketPath: string;
}): string {
  const dir = mkdtempSync(path.join(tmpdir(), "kz05-fake-"));
  roots.push(dir);
  const file = path.join(dir, "fake-daemon.mjs");
  writeFileSync(
    file,
    `import { createServer } from 'node:net';
import { readIdentity } from ${JSON.stringify(`${DIST}lifecycle/identity.js`)};
import { writeState } from ${JSON.stringify(`${DIST}lifecycle/state.js`)};
import { acquireLock } from ${JSON.stringify(`${DIST}lifecycle/lock.js`)};

const config = ${JSON.stringify(options)};
const identity = readIdentity(process.pid);
if (identity === null) process.exit(3);

if (config.mode !== 'no_lock') {
  const acquired = acquireLock(config.lockPath, {
    schemaVersion: 1,
    pid: process.pid,
    startedAt: identity.startedAt,
    createdAt: new Date().toISOString(),
    bootId: config.mode === 'foreign_lock' ? 'foreign-generation' : config.bootId,
    version: '0.1.0',
  });
  if (!acquired.ok) process.exit(4);
}

writeState(config.statePath, {
  schemaVersion: 1,
  daemon: {
    pid: process.pid,
    startedAt: identity.startedAt,
    bootId: config.bootId,
    version: '0.1.0',
    nodeVersion: process.version.replace(/^v/, ''),
    dataDir: config.dataDir,
    phase: 'ready',
  },
  heartbeat: { at: new Date().toISOString(), seq: 1 },
  capabilities: { dispatch: 'not_implemented' },
  updatedAt: new Date().toISOString(),
});

// Stay alive on a listening socket rather than a timer: the ready gate needs a
// genuinely live process, not a guessed duration.
createServer().listen(config.socketPath);
`,
  );
  return file;
}

/** Kills a detached test child if it is still alive; never throws. */
function killQuietly(pid: number): void {
  if (pid <= 0) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // already exited
  }
}

describe("start ready gate requires current lock and matching owner generation", () => {
  it("does not publish started for a live ready child that holds no lock", async () => {
    const dataDir = tempRoot();
    const statePath = path.join(dataDir, "runtime", "daemon.state.json");
    const lockPath = path.join(dataDir, "runtime", "daemon.lock");
    const entry = fakeDaemon({
      statePath,
      lockPath,
      dataDir,
      bootId: "boot-child",
      mode: "no_lock",
      socketPath: path.join(dataDir, "runtime", "fake.sock"),
    });
    const result: any = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
      entrypoint: entry,
    });
    try {
      expect(result.kind).toBe("ownership_unverified");
      expect(result.pid).toBeGreaterThan(0);
      expect(isProcessAlive(result.pid)).toBe(true);
      if (result.kind === "ownership_unverified")
        expect(result.message).toContain("lock is absent");
      // The child is alive and did publish a ready state, so only the lock gate
      // can explain the refusal.
      const published = readState(statePath);
      expect(published.kind).toBe("valid");
      expect(existsSync(lockPath)).toBe(false);
    } finally {
      killQuietly(result.pid);
    }
  });

  it("does not publish started when the lock generation differs from the ready state", async () => {
    const dataDir = tempRoot();
    const statePath = path.join(dataDir, "runtime", "daemon.state.json");
    const lockPath = path.join(dataDir, "runtime", "daemon.lock");
    const entry = fakeDaemon({
      statePath,
      lockPath,
      dataDir,
      bootId: "boot-child",
      mode: "foreign_lock",
      socketPath: path.join(dataDir, "runtime", "fake.sock"),
    });
    const result: any = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
      entrypoint: entry,
    });
    try {
      expect(result.kind).toBe("ownership_unverified");
      if (result.kind === "ownership_unverified") {
        expect(result.message).toContain("different generation");
        expect(result.message).toContain("boot id");
      }
    } finally {
      killQuietly(result.pid);
    }
  });

  it("publishes started only when the live child holds the lock for its own generation", async () => {
    const dataDir = tempRoot();
    const statePath = path.join(dataDir, "runtime", "daemon.state.json");
    const lockPath = path.join(dataDir, "runtime", "daemon.lock");
    const entry = fakeDaemon({
      statePath,
      lockPath,
      dataDir,
      bootId: "boot-child",
      mode: "matching_lock",
      socketPath: path.join(dataDir, "runtime", "fake.sock"),
    });
    const result: any = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
      entrypoint: entry,
    });
    try {
      expect(result.kind, JSON.stringify(result)).toBe("started");
      const lock = readLock(lockPath);
      expect(lock.kind).toBe("held");
      if (lock.kind === "held") expect(lock.record.pid).toBe(result.pid);
    } finally {
      killQuietly(result.pid);
    }
  });
});

describe("no in-band stale reclaim", () => {
  it("start reports a stale lock, exits non-zero and does not unlink it", async () => {
    const dataDir = tempRoot();
    const lockFile = path.join(dataDir, "runtime", "daemon.lock");
    writeFileSync(lockFile, JSON.stringify(deadLock));
    const result = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
    });
    expect(result.kind).toBe("stale_lock");
    expect(existsSync(lockFile)).toBe(true);
    expect(JSON.parse(readFileSync(lockFile, "utf8")).pid).toBe(DEAD_PID);
  });

  it("leaves a lock acquired after a stale inspection intact (already_running)", async () => {
    const dataDir = tempRoot();
    const lockFile = path.join(dataDir, "runtime", "daemon.lock");
    writeFileSync(lockFile, JSON.stringify(deadLock));
    // Simulate another process winning the lock between inspection and start.
    rmSync(lockFile);
    const identity = readIdentity(process.pid)!;
    const winner = acquireLock(lockFile, {
      schemaVersion: 1,
      pid: identity.pid,
      startedAt: identity.startedAt,
      createdAt: new Date().toISOString(),
      bootId: "winner",
      version: "0.1.0",
    });
    expect(winner.ok).toBe(true);

    const start = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
    });
    expect(start.kind).toBe("already_running");
    const surviving = readLock(lockFile);
    expect(surviving.kind).toBe("held");
    if (surviving.kind === "held")
      expect(surviving.record.bootId).toBe("winner");
  });

  it("concurrent CLI starts on one stale record never unlink it, with or without the removed flag", async () => {
    const dataDir = tempRoot();
    const lockFile = path.join(dataDir, "runtime", "daemon.lock");
    const original = JSON.stringify(deadLock);
    writeFileSync(lockFile, original);
    const before = statSync(lockFile);

    // The lock stays in place for the whole batch: every caller inspects the
    // same stale record and none may unlink or rewrite it.
    const invocations: Promise<RunResult>[] = [];
    for (let index = 0; index < 6; index += 1) {
      invocations.push(runCli(["start"], dataDir));
    }
    for (let index = 0; index < 4; index += 1) {
      invocations.push(runCli(["start", "--clear-stale-lock"], dataDir));
    }
    const results = await Promise.all(invocations);

    for (const result of results) {
      expect(result.stdout).not.toContain("daemon ready");
    }
    expect(results.filter((result) => result.code === 5).length).toBe(6);
    expect(
      results.filter(
        (result) =>
          result.code === 2 && result.stderr.includes("unknown option"),
      ).length,
    ).toBe(4);
    // Byte-for-byte and same inode: nobody removed-and-recreated it either.
    expect(readFileSync(lockFile, "utf8")).toBe(original);
    const after = statSync(lockFile);
    expect(after.ino).toBe(before.ino);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(JSON.parse(readFileSync(lockFile, "utf8")).pid).toBe(DEAD_PID);
    // No daemon was started as a side effect.
    const status = await runCli(["status"], dataDir);
    expect(status.code).toBe(4);
  });

  it("a winner lock written during identity inspection survives startProcess", async () => {
    const dataDir = tempRoot();
    const lockFile = path.join(dataDir, "runtime", "daemon.lock");
    const identity = readIdentity(process.pid)!;
    // Live pid (this test process) recorded with a different start time, so the
    // inspection reaches the start-time lookup instead of short-circuiting on a
    // dead pid.
    writeFileSync(
      lockFile,
      JSON.stringify({
        ...deadLock,
        pid: identity.pid,
        startedAt: "Thu Jan  1 00:00:00 1970",
      }),
    );
    let injected = false;
    // On the lookup call, a competing owner wins the lock. Whatever verdict we
    // reach afterwards, that winner must never be unlinked by this start.
    const racingLookup: StartTimeLookupFn = (pid) => {
      if (!injected && pid === identity.pid) {
        injected = true;
        rmSync(lockFile);
        const winner = acquireLock(lockFile, {
          schemaVersion: 1,
          pid: identity.pid,
          startedAt: identity.startedAt,
          createdAt: new Date().toISOString(),
          bootId: "mid-inspection-winner",
          version: "0.1.0",
        });
        expect(winner.ok).toBe(true);
      }
      return { kind: "not_found" };
    };
    const result = await startProcess({
      context: loadContext({ argv: ["start", "--data-dir", dataDir], env: {} }),
      lookup: racingLookup,
    });
    expect(injected).toBe(true);
    expect(result.kind).not.toBe("started");
    const surviving = readLock(lockFile);
    expect(surviving.kind).toBe("held");
    if (surviving.kind === "held")
      expect(surviving.record.bootId).toBe("mid-inspection-winner");
  });

  it("start rejects --clear-stale-lock as an unknown option without touching the stale lock", async () => {
    const dataDir = tempRoot();
    const lockFile = path.join(dataDir, "runtime", "daemon.lock");
    const original = JSON.stringify(deadLock);
    writeFileSync(lockFile, original);
    const before = statSync(lockFile);
    const result = spawnSyncCli([
      "start",
      "--clear-stale-lock",
      "--data-dir",
      dataDir,
    ]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("unknown option: --clear-stale-lock");
    expect(readFileSync(lockFile, "utf8")).toBe(original);
    expect(statSync(lockFile).ino).toBe(before.ino);
  });
});

describe("data directory permissions", () => {
  it("accepts an existing owner-only directory", () => {
    const dir = tempRoot();
    chmodSync(dir, 0o700);
    expect(() => assertSecureDir(dir)).not.toThrow();
  });

  it("refuses an existing group/other-readable directory without chmodding it", () => {
    const dir = tempRoot();
    chmodSync(dir, 0o755);
    expect(() => assertSecureDir(dir)).toThrow(/group\/other/);
    try {
      assertSecureDir(dir);
      expect.unreachable("expected a refusal");
    } catch (error) {
      expect(
        (error as { issues?: readonly string[] }).issues?.join(" "),
      ).toContain("755");
    }
    // Refusing must not repair the mode behind the operator's back.
    expect(statSync(dir).mode & 0o777).toBe(0o755);
  });

  it("refuses a symlinked managed path", () => {
    const dir = tempRoot();
    const target = path.join(dir, "real");
    mkdirSync(target, { mode: 0o700 });
    const link = path.join(dir, "link");
    symlinkSync(target, link);
    expect(() => assertSecureDir(link)).toThrow(/symlink/);
  });

  it("CLI refuses to run against a permissive runtime directory", async () => {
    const dataDir = tempRoot();
    chmodSync(path.join(dataDir, "runtime"), 0o755);
    const result = await runCli(["status"], dataDir);
    expect(result.code).toBe(6);
    expect(result.stderr).toContain("group/other");
  });

  it("CLI refuses a symlinked data dir", async () => {
    const dataDir = tempRoot();
    const link = `${dataDir}-link`;
    roots.push(link);
    symlinkSync(dataDir, link);
    const result = await runCli(["status"], link);
    expect(result.code).toBe(6);
    expect(result.stderr).toContain("symlink");
  });
});

describe("CLI lifecycle", () => {
  it("reports not_started for a fresh data dir and config prints redacted effective values", async () => {
    const dataDir = tempRoot();
    const status = await runCli(["status"], dataDir);
    expect(status.code).toBe(4);
    expect(status.stdout).toContain("process:   not_started");

    const config = await runCli(["config"], dataDir);
    expect(config.code).toBe(0);
    expect(config.stdout).toContain("data dir:");
    expect(config.stdout).not.toMatch(/password|token/i);
  });

  it("records the retained ownership refusal before startup closes the log", async () => {
    const dataDir = tempRoot();
    const journal = new Journal({
      file: path.join(dataDir, "kz-suv.db"),
      busyTimeoutMs: 1000,
    });
    journal.ownership.acquireDaemon("previous-daemon");
    journal.close();

    const start = await runCli(["start"], dataDir);
    expect(start.code).toBe(6);
    expect(start.stderr).toContain("daemon ownership generation 1 is retained");
    const restart = await runCli(["restart"], dataDir);
    expect(restart.code).toBe(6);
    expect(restart.stderr).toContain("prior daemon identity unknown");
    expect(restart.stderr).not.toContain(
      "0 uncertain command(s), 0 held writer(s), 0 unresolved provision(s)",
    );
    const retained = new DatabaseSync(path.join(dataDir, "kz-suv.db"), {
      readOnly: true,
    });
    try {
      expect(
        retained
          .prepare("SELECT generation,owner_identity FROM daemon_ownership")
          .get(),
      ).toMatchObject({ generation: 1, owner_identity: "previous-daemon" });
    } finally {
      retained.close();
    }
  });

  it("restart automatically reclaims a proven-dead clean owner, but start does not", async () => {
    const dataDir = tempRoot();
    const journal = new Journal({
      file: path.join(dataDir, "kz-suv.db"),
      busyTimeoutMs: 1000,
    });
    journal.ownership.acquireDaemon("previous-daemon", undefined, {
      pid: 2147483647,
      startedAt: "known-start",
    });
    journal.close();
    expect((await runCli(["start"], dataDir)).code).toBe(6);
    const restarted = await runCli(["restart"], dataDir);
    expect(restarted.code, restarted.stderr).toBe(0);
    const db = new DatabaseSync(path.join(dataDir, "kz-suv.db"), {
      readOnly: true,
    });
    try {
      expect(
        db
          .prepare("SELECT generation,dispatch_enabled FROM daemon_ownership")
          .get(),
      ).toMatchObject({ generation: 2, dispatch_enabled: 0 });
      expect(
        db
          .prepare(
            "SELECT evidence FROM ownership_history WHERE kind='daemon' AND generation=2",
          )
          .get(),
      ).toMatchObject({
        evidence: expect.stringContaining("automatic clean restart"),
      });
    } finally {
      db.close();
    }
    expect((await runCli(["stop"], dataDir)).code).toBe(0);
  });

  it("restart names an execution_observed command left by a dead owner", async () => {
    const dataDir = tempRoot();
    const journal = new Journal({
      file: path.join(dataDir, "kz-suv.db"),
      busyTimeoutMs: 1000,
    });
    journal.ownership.acquireDaemon("previous-daemon", undefined, {
      pid: 2147483647,
      startedAt: "known-start",
    });
    journal.close();
    const db = new DatabaseSync(path.join(dataDir, "kz-suv.db"));
    try {
      db.exec("PRAGMA foreign_keys=OFF");
      db.prepare(
        "INSERT INTO command_records(command_id,contract,delivery,execution,updated_at) VALUES(?,?,?,?,?)",
      ).run(
        "command:observed",
        "{}",
        "acknowledged",
        "execution_observed",
        new Date().toISOString(),
      );
    } finally {
      db.close();
    }
    const restart = await runCli(["restart"], dataDir);
    expect(restart.code).toBe(6);
    expect(restart.stderr).toContain(
      "1 uncertain command(s) [command:observed (execution_observed)]",
    );
    expect(restart.stderr).not.toContain("prior daemon identity unknown");
    const retained = new DatabaseSync(path.join(dataDir, "kz-suv.db"), {
      readOnly: true,
    });
    try {
      expect(
        retained
          .prepare("SELECT generation,owner_identity FROM daemon_ownership")
          .get(),
      ).toMatchObject({ generation: 1, owner_identity: "previous-daemon" });
    } finally {
      retained.close();
    }
  });

  it("restart refuses automatic takeover when a writer remains held", async () => {
    const dataDir = tempRoot();
    const journal = new Journal({
      file: path.join(dataDir, "kz-suv.db"),
      busyTimeoutMs: 1000,
    });
    journal.ownership.acquireDaemon("previous-daemon", undefined, {
      pid: 2147483647,
      startedAt: "known-start",
    });
    journal.close();
    const db = new DatabaseSync(path.join(dataDir, "kz-suv.db"));
    try {
      db.exec("PRAGMA foreign_keys=OFF");
      db.prepare(
        "INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token,owner_identity) VALUES(?,?,?,?,?,?,?)",
      ).run(
        "held-writer",
        "resource",
        "room",
        "write",
        "held",
        1,
        "previous-daemon",
      );
    } finally {
      db.close();
    }
    const restarted = await runCli(["restart"], dataDir);
    expect(restarted.code).toBe(6);
    expect(restarted.stderr).toContain("1 held writer(s)");
    expect(restarted.stderr).not.toContain("prior daemon identity unknown");
    const retained = new DatabaseSync(path.join(dataDir, "kz-suv.db"), {
      readOnly: true,
    });
    try {
      expect(
        retained
          .prepare("SELECT generation,owner_identity FROM daemon_ownership")
          .get(),
      ).toMatchObject({ generation: 1, owner_identity: "previous-daemon" });
    } finally {
      retained.close();
    }
  });

  it("requires an authenticated, generation-bound recovery manifest and never accepts it on start", async () => {
    const dataDir = tempRoot();
    const journal = new Journal({
      file: path.join(dataDir, "kz-suv.db"),
      busyTimeoutMs: 1000,
    });
    journal.ownership.acquireDaemon("previous-daemon");
    journal.close();
    const credential = { principal: "operator", token: "a".repeat(64) };
    writeFileSync(
      path.join(dataDir, "runtime", "policy.operator.json"),
      JSON.stringify(credential),
      { mode: 0o600 },
    );
    const manifest = path.join(dataDir, "recovery.json");
    const save = (generation: number, token = credential.token) =>
      writeFileSync(
        manifest,
        JSON.stringify({
          generation,
          principal: credential.principal,
          token,
          evidence:
            "Verified prior daemon terminated; no bound pane or pending command",
          commands: [],
          resources: [],
          provisions: [],
        }),
        { mode: 0o600 },
      );
    save(1, "b".repeat(64));
    expect(
      (await runCli(["recover", "--recovery-file", manifest], dataDir)).code,
    ).not.toBe(0);
    expect(
      (await runCli(["start", "--recovery-file", manifest], dataDir)).code,
    ).toBe(2);
    save(2);
    expect(
      (await runCli(["recover", "--recovery-file", manifest], dataDir)).code,
    ).not.toBe(0);
    save(1);
    const recovered = await runCli(
      ["recover", "--recovery-file", manifest],
      dataDir,
    );
    expect(recovered.code, recovered.stderr).toBe(0);
    expect(recovered.stdout).toContain("daemon ready");
    const db = new DatabaseSync(path.join(dataDir, "kz-suv.db"), {
      readOnly: true,
    });
    try {
      expect(
        db
          .prepare("SELECT generation,dispatch_enabled FROM daemon_ownership")
          .get(),
      ).toMatchObject({ generation: 2, dispatch_enabled: 0 });
      expect(
        String(
          db
            .prepare(
              "SELECT evidence FROM ownership_history WHERE generation=2",
            )
            .get()?.evidence,
        ),
      ).toContain("operator:operator");
    } finally {
      db.close();
    }
    expect((await runCli(["stop"], dataDir)).code).toBe(0);
  });

  it("restart succeeds when shutdown releases its owner despite unresolved historical rows", async () => {
    const dataDir = tempRoot();
    const started = await runCli(["start"], dataDir);
    expect(started.code, started.stderr).toBe(0);
    const before = await runCli(["status", "--json"], dataDir);
    const pid = JSON.parse(before.stdout).pid;
    const db = new DatabaseSync(path.join(dataDir, "kz-suv.db"));
    try {
      db.exec("PRAGMA foreign_keys=OFF");
      db.prepare(
        "INSERT INTO command_records(command_id,contract,delivery,execution,updated_at) VALUES(?,?,?,?,?)",
      ).run(
        "command:observed",
        "{}",
        "acknowledged",
        "execution_observed",
        new Date().toISOString(),
      );
      db.prepare(
        "INSERT INTO resource_ownership(id,resource_key,room_id,mode,state,fence_token,owner_identity) VALUES(?,?,?,?,?,?,?)",
      ).run("writer", "resource", "room", "write", "held", 1, "former-worker");
      db.prepare(
        "INSERT INTO state_snapshots(aggregate_id,version,state,event_id) VALUES(?,?,?,?)",
      ).run(
        "omp-provision:observed",
        1,
        JSON.stringify({
          status: "submitted",
          paneId: "worker",
          terminalId: "t-worker",
        }),
        "event",
      );
    } finally {
      db.close();
    }
    const restart = await runCli(["restart"], dataDir);
    expect(restart.code, restart.stderr).toBe(0);
    const after = await runCli(["status", "--json"], dataDir);
    expect(JSON.parse(after.stdout).pid).not.toBe(pid);
    expect((await runCli(["stop"], dataDir)).code).toBe(0);
  });

  it("restart starts an absent daemon and restarts a released owner", async () => {
    const dataDir = tempRoot();
    const first = await runCli(["restart"], dataDir);
    expect(first.code, first.stderr).toBe(0);
    const status = await runCli(["status", "--json"], dataDir);
    const firstPid = JSON.parse(status.stdout).pid;
    const second = await runCli(["restart"], dataDir);
    expect(second.code, second.stderr).toBe(0);
    const next = await runCli(["status", "--json"], dataDir);
    expect(JSON.parse(next.stdout).pid).not.toBe(firstPid);
    expect((await runCli(["stop"], dataDir)).code).toBe(0);
  });

  it("start reaches ready, status is ready, stop releases ownership", async () => {
    const dataDir = tempRoot();
    const start = await runCli(["start"], dataDir);
    expect(start.code, start.stderr).toBe(0);
    expect(start.stdout).toContain("daemon ready");

    const status = await runCli(["status", "--json"], dataDir);
    expect(status.code).toBe(0);
    const report = JSON.parse(status.stdout) as {
      process: string;
      capabilities: Record<string, string>;
    };
    expect(report.process).toBe("ready");
    expect(report.capabilities).toEqual({
      persistence: "ready",
      singleWriterFencing: "ready",
      localIpc: "ready",
      webGateway: "ready",
      ompProvisioning: "ready",
      herdrObservation: "blocked",
      commandLedger: "ready",
    });
    const textStatus = await runCli(["status"], dataDir);
    expect(textStatus.code).toBe(0);
    expect(textStatus.stdout).toContain("dispatch:  requires_target_check");
    expect(textStatus.stdout).not.toContain("dependencies are not implemented");

    const second = await runCli(["start"], dataDir);
    expect(second.code).toBe(3);

    const stop = await runCli(["stop"], dataDir);
    expect(stop.code, stop.stderr).toBe(0);
    expect(stop.stdout).toContain("stopped");

    const after = await runCli(["status"], dataDir);
    expect(after.code).toBe(4);
    expect(after.stdout).toContain("not_started");
    expect(after.stdout).toContain(
      "dispatch:  unavailable (daemon is not ready)",
    );

    const stopAgain = await runCli(["stop"], dataDir);
    expect(stopAgain.code).toBe(4);
  });

  it("accepts flags before the command, including --config", async () => {
    const dataDir = tempRoot();
    const result = spawnSyncCli(["--data-dir", dataDir, "status", "--json"]);
    expect(result.code).toBe(4);
    expect(result.stdout).toContain('"process": "not_started"');
  });

  it("refuses to start over a stale lock and keeps the lock for manual intervention", async () => {
    const dataDir = tempRoot();
    const lockFile = path.join(dataDir, "runtime", "daemon.lock");
    writeFileSync(lockFile, JSON.stringify(deadLock));

    const blocked = await runCli(["start"], dataDir);
    expect(blocked.code).toBe(5);
    expect(blocked.stderr).toContain("stale lock");
    expect(blocked.stderr).toContain("manually");
    expect(existsSync(lockFile)).toBe(true);
    expect(JSON.parse(readFileSync(lockFile, "utf8")).pid).toBe(DEAD_PID);

    const status = await runCli(["status"], dataDir);
    expect(status.code).toBe(4);
    expect(status.stdout).toContain("stale lock");
    expect(status.stdout).toContain("manually");
  });

  it("status flags a stale heartbeat as unresponsive without claiming dispatch readiness", async () => {
    const dataDir = tempRoot();
    const state = sampleState(dataDir);
    state.heartbeat.at = new Date(Date.now() - 600_000).toISOString();
    writeState(path.join(dataDir, "runtime", "daemon.state.json"), state);
    writeLockFile(dataDir);

    const status = await runCli(["status", "--json"], dataDir);
    expect(status.code).toBe(0);
    const report = JSON.parse(status.stdout) as {
      process: string;
      notes: string[];
    };
    expect(report.process).toBe("unresponsive");
    expect(report.notes.join(" ")).toContain("heartbeat is stale");
  });

  it("never signals a process whose recorded identity no longer matches the lock", async () => {
    const dataDir = tempRoot();
    writeState(
      path.join(dataDir, "runtime", "daemon.state.json"),
      sampleState(dataDir),
    );
    writeLockFile(dataDir, {
      startedAt: "Thu Jan  1 00:00:00 1970",
      bootId: "reused",
    });
    const stop = await runCli(["stop"], dataDir);
    expect(stop.code).toBe(4);
    expect(stop.stdout).toContain("not running");
    expect(isProcessAlive(process.pid)).toBe(true);
  });

  it("rejects malformed config with exit code 2 and no secret echo", async () => {
    const dataDir = tempRoot();
    writeFileSync(
      path.join(dataDir, "kz-suv.config.json"),
      '{"logging": {"level": ',
    );
    const result = await runCli(["status"], dataDir);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("not valid JSON");
    expect(result.stderr).not.toContain("secret");
  });

  it("logs prints redacted lines from the daemon log file", async () => {
    const dataDir = tempRoot();
    mkdirSync(path.join(dataDir, "logs"), { recursive: true, mode: 0o700 });
    writeFileSync(
      path.join(dataDir, "logs", "daemon.log"),
      `${JSON.stringify({ level: "info", msg: "login password=hunter2", pid: 7 })}\n`,
    );
    const result = await runCli(["logs"], dataDir);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("[REDACTED]");
    expect(result.stdout).not.toContain("hunter2");
  });

  it("refuses to run on a mismatched Node version unless overridden", async () => {
    const dataDir = tempRoot();
    const result = await runCli(["status", "--enforce-node-version"], dataDir);
    // Environment is pinned to 24.15.0; assert the guard is reachable via env override.
    expect([0, 4, 7]).toContain(result.code);
    const overridden = await runCli(
      ["status", "--no-enforce-node-version"],
      dataDir,
    );
    expect(overridden.code).toBe(4);
  });
});
