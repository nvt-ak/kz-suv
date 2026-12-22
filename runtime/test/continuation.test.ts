import * as fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTimeout as delay } from "node:timers/promises";
import { loadContext } from "../src/config/load.js";
import type { Context } from "../src/config/load.js";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ensureDataLayout, ensurePrivateDir } from "../src/config/dirs.js";
import { startDaemon, type DaemonHandle } from "../src/daemon.js";
import { ConfigError, OwnershipError } from "../src/errors.js";
import { readIdentity } from "../src/lifecycle/identity.js";
import { readLock, type LockRecord } from "../src/lifecycle/lock.js";
import * as state from "../src/lifecycle/state.js";
import { startProcess } from "../src/lifecycle/supervisor.js";
import { readLogs } from "../src/commands/logs.js";

vi.mock("node:fs", async (original) => {
  const actual = await original<typeof fs>();
  return {
    ...actual,
    mkdirSync: vi.fn(actual.mkdirSync),
    lstatSync: vi.fn(actual.lstatSync),
  };
});
vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn() }));

const actualFs = await vi.importActual<typeof fs>("node:fs");
const roots: string[] = [];
const handles: DaemonHandle[] = [];
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

beforeEach(() => {
  vi.mocked(fs.mkdirSync).mockImplementation(actualFs.mkdirSync);
  vi.mocked(fs.lstatSync).mockImplementation(actualFs.lstatSync);
});
afterEach(async () => {
  for (const handle of handles.splice(0)) await handle.shutdown("test_cleanup");
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const root of roots.splice(0))
    fs.rmSync(root, { recursive: true, force: true });
});
function context() {
  const root = fs.mkdtempSync(path.join(tmpdir(), "kz05-continuation-"));
  roots.push(root);
  const ctx = loadContext({
    argv: ["--data-dir", root, "--heartbeat-ms", "100"],
    env: {},
    home: root,
  });
  return { ...ctx, config: { ...ctx.config, web: { port: 0 } } };
}
function owner(ctx: Context): LockRecord {
  ensureDataLayout([ctx.paths.runtimeDir]);
  const identity = readIdentity(process.pid);
  if (!identity) throw new Error("test process identity unavailable");
  const record = {
    schemaVersion: 1 as const,
    ...identity,
    bootId: "current-generation",
    version: "0.1.0",
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(ctx.paths.lock, JSON.stringify(record));
  return record;
}
function writeOwnerState(
  ctx: Context,
  record: LockRecord,
  changes: Partial<state.DaemonState["daemon"]> = {},
) {
  const value: state.DaemonState = {
    schemaVersion: 1,
    daemon: {
      pid: record.pid,
      startedAt: record.startedAt,
      bootId: record.bootId,
      version: record.version,
      nodeVersion: process.version,
      dataDir: ctx.paths.dataDir,
      phase: "ready",
      ...changes,
    },
    heartbeat: { at: new Date().toISOString(), seq: 1 },
    capabilities: { dispatch: "ready" },
    updatedAt: new Date().toISOString(),
  };
  state.writeState(ctx.paths.state, value);
  return value;
}

describe("daemon CLI completion", () => {
  it("finishes with exit 1 after a heartbeat write failure, without a signal or orphan child", async () => {
    const ctx = context();
    // Test-only preload replaces storage writes, never signals/crashes the process.
    const preload = path.join(ctx.paths.dataDir, "storage-mock.mjs");
    fs.writeFileSync(
      preload,
      `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const write = fs.writeFileSync;
const rename = fs.renameSync;
let fail = false;
fs.writeFileSync = function(file, data, ...rest) {
  if (String(file).endsWith('.tmp') && fail) throw new Error('mock storage unavailable');
  return write.call(this, file, data, ...rest);
};
fs.renameSync = function(from, to) {
  const result = rename.call(this, from, to);
  if (String(to).endsWith('state.json')) {
    const value = JSON.parse(fs.readFileSync(to, 'utf8'));
    if (value.daemon.phase === 'ready' && !fail) process.send?.('ready');
  }
  return result;
};
process.once('message', () => { fail = true; process.disconnect(); });
syncBuiltinESMExports();
`,
    );
    const portProbe = createServer();
    const listening = Promise.withResolvers<void>();
    portProbe.once("error", listening.reject);
    portProbe.listen(0, "127.0.0.1", listening.resolve);
    await listening.promise;
    const webPort = (portProbe.address() as AddressInfo).port;
    const closed = Promise.withResolvers<void>();
    portProbe.close((error) => error ? closed.reject(error) : closed.resolve());
    await closed.promise;
    const child = spawn(
      process.execPath,
      [
        "--import",
        preload,
        CLI,
        "__daemon",
        "--data-dir",
        ctx.paths.dataDir,
        "--heartbeat-ms",
        "100",
        "--web-port",
        String(webPort),
      ],
      { stdio: ["ignore", "pipe", "pipe", "ipc"] },
    );
    const completion = Promise.withResolvers<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>();
    const readiness = Promise.withResolvers<void>();
    const exited = completion.promise;
    child.once("error", completion.reject);
    child.once("exit", (code, signal) => completion.resolve({ code, signal }));
    child.once("message", () => readiness.resolve());
    child.once("exit", () =>
      readiness.reject(new Error("daemon exited before readiness")),
    );
    try {
      await readiness.promise;
      expect((await startProcess({ context: ctx })).kind).toBe(
        "already_running",
      );
      child.send("fail-heartbeat");
      const deadline = Promise.withResolvers<never>();
      // Real child-process completion cannot be driven by Vitest's local clock.
      // This is a failure deadline, not a guessed sleep or success condition.
      const timer = setTimeout(
        () =>
          deadline.reject(
            new Error("daemon CLI did not complete after heartbeat failure"),
          ),
        1000,
      );
      timer.unref();
      void exited.finally(() => clearTimeout(timer));
      const result = await Promise.race([exited, deadline.promise]);
      expect(result).toEqual({ code: 1, signal: null });
      expect(state.readState(ctx.paths.state).kind).toBe("absent");
      expect(readLock(ctx.paths.lock).kind).toBe("absent");
      const successor = startDaemon({ context: ctx });
      handles.push(successor);
      await successor.ready;
    } finally {
      // Only the RED regression needs a graceful signal to avoid leaking its child.
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGTERM");
      await exited;
    }
  });

  it.each([
    ["held", 3],
    ["stale", 5],
    ["corrupt", 5],
    ["unverified", 6],
  ] as const)(
    "maps direct daemon %s ownership refusal to exit %i without altering the lock",
    async (kind, code) => {
      const ctx = context();
      const record = owner(ctx);
      if (kind === "stale")
        fs.writeFileSync(
          ctx.paths.lock,
          JSON.stringify({ ...record, startedAt: "different process start" }),
        );
      if (kind === "corrupt") fs.writeFileSync(ctx.paths.lock, "{invalid");
      const args: string[] = [];
      if (kind === "unverified") {
        const preload = path.join(ctx.paths.dataDir, "identity-mock.mjs");
        fs.writeFileSync(
          preload,
          `
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnSync = cp.spawnSync;
cp.spawnSync = function(command, args, ...rest) {
  if (command === 'ps' && args[1] === ${JSON.stringify(String(record.pid))}) {
    return { status: 1, stdout: '', stderr: 'mock ps unavailable' };
  }
  return spawnSync.call(this, command, args, ...rest);
};
syncBuiltinESMExports();
`,
        );
        args.push("--import", preload);
      }
      const before = fs.readFileSync(ctx.paths.lock, "utf8");
      const result = spawnSync(
        process.execPath,
        [...args, CLI, "__daemon", "--data-dir", ctx.paths.dataDir],
        { encoding: "utf8", timeout: 2000 },
      );
      expect(result.error).toBeUndefined();
      expect(result.signal).toBeNull();
      expect(result.status).toBe(code);
      expect(fs.readFileSync(ctx.paths.lock, "utf8")).toBe(before);
    },
  );
});

describe("log snapshot/follow boundary", () => {
  it("emits a line appended while the snapshot is being delivered exactly once", async () => {
    const ctx = context();
    ensureDataLayout([ctx.paths.logsDir]);
    fs.writeFileSync(ctx.paths.logFile, "snapshot\n");
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.mocked(delay).mockImplementation(async () => {
      now += 250;
    });
    const output: string[] = [];
    const result = await readLogs({
      context: ctx,
      follow: true,
      followForMs: 250,
      write(line) {
        output.push(line);
        if (line === "snapshot")
          fs.appendFileSync(ctx.paths.logFile, "handoff\n");
      },
    });
    expect(output).toEqual(["snapshot", "handoff"]);
    expect(result.emitted).toBe(2);
  });

  it("preserves split UTF-8 and incomplete lines across snapshot and successive follow reads", async () => {
    const ctx = context();
    ensureDataLayout([ctx.paths.logsDir]);
    const bytes = Buffer.from("日本語\n");
    fs.writeFileSync(
      ctx.paths.logFile,
      Buffer.concat([Buffer.from("snapshot\n"), bytes.subarray(0, 1)]),
    );
    let now = 0;
    let poll = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.mocked(delay).mockImplementation(async () => {
      now += 250;
      fs.appendFileSync(
        ctx.paths.logFile,
        ++poll === 1 ? bytes.subarray(1, 5) : bytes.subarray(5),
      );
    });
    const output: string[] = [];
    await readLogs({
      context: ctx,
      follow: true,
      followForMs: 500,
      write: (line) => output.push(line),
    });
    expect(output).toEqual(["snapshot", "日本語"]);
  });
});

describe("fresh directory creation race", () => {
  it.each(["private", "permissive", "symlink", "file", "foreign"] as const)(
    "revalidates a competing %s leaf and preserves safety gates",
    async (kind) => {
      const ctx = context();
      const target = path.join(ctx.paths.dataDir, "new-data");
      vi.mocked(fs.mkdirSync).mockImplementation(((
        dir: fs.PathLike,
        options: fs.MakeDirectoryOptions,
      ) => {
        if (String(dir) !== target) return actualFs.mkdirSync(dir, options);
        if (kind === "symlink") actualFs.symlinkSync(ctx.paths.dataDir, target);
        else if (kind === "file")
          actualFs.writeFileSync(target, "not a directory");
        else
          actualFs.mkdirSync(target, {
            mode: kind === "permissive" ? 0o755 : 0o700,
          });
        throw Object.assign(new Error("competing creator"), { code: "EEXIST" });
      }) as typeof fs.mkdirSync);
      if (kind === "foreign") {
        vi.mocked(fs.lstatSync).mockImplementation(((file: fs.PathLike) => {
          const stats = actualFs.lstatSync(file);
          if (String(file) === target)
            Object.defineProperty(stats, "uid", { value: stats.uid + 1 });
          return stats;
        }) as typeof fs.lstatSync);
      }
      if (kind !== "private") {
        expect(() => ensurePrivateDir(target)).toThrow(ConfigError);
        return;
      }
      expect(() => ensurePrivateDir(target)).not.toThrow();
      const nested = loadContext({
        argv: ["--data-dir", target],
        env: {},
        home: ctx.paths.dataDir,
      });
      const winner = startDaemon({ context: nested });
      handles.push(winner);
      await winner.ready;
      expect(() => startDaemon({ context: nested })).toThrow(OwnershipError);
      expect((await startProcess({ context: nested })).kind).toBe(
        "already_running",
      );
    },
  );
});

describe("already-running state admissibility", () => {
  it.each(["pid", "startedAt", "bootId", "matching"] as const)(
    "checks %s state against a competing held lock after the spawned child exits",
    async (field) => {
      const ctx = context();
      const record = owner(ctx);
      const competingState = writeOwnerState(
        ctx,
        record,
        field === "matching"
          ? {}
          : {
              [field]: field === "pid" ? 1 : "foreign-generation",
            },
      );
      // Stage fixture values, not an existing owner: only the spawned child publishes them.
      fs.unlinkSync(ctx.paths.lock);
      fs.unlinkSync(ctx.paths.state);
      const entrypoint = path.join(ctx.paths.dataDir, "competing-owner.mjs");
      fs.writeFileSync(
        entrypoint,
        `
import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(ctx.paths.lock)}, ${JSON.stringify(JSON.stringify(record))});
fs.writeFileSync(${JSON.stringify(ctx.paths.state)}, ${JSON.stringify(JSON.stringify(competingState))});
// Normal completion, no daemon activation, signal or process fault injection.
`,
      );
      expect(readLock(ctx.paths.lock).kind).toBe("absent");
      expect(state.readState(ctx.paths.state).kind).toBe("absent");
      const result = await startProcess({ context: ctx, entrypoint });
      // No lock existed at entry, and the state never names the spawned child.
      // Thus already_running can only come from its observed-exit/held-lock branch.
      expect(result).toEqual({
        kind: "already_running",
        pid: record.pid,
        state: field === "matching" ? competingState : null,
      });
      expect(readLock(ctx.paths.lock)).toMatchObject({ kind: "held", record });
      expect(state.readState(ctx.paths.state)).toEqual({
        kind: "valid",
        state: competingState,
      });
    },
  );

  it.each(["pid", "startedAt", "bootId"] as const)(
    "withholds state from a foreign %s generation",
    async (field) => {
      const ctx = context();
      const record = owner(ctx);
      writeOwnerState(ctx, record, {
        [field]: field === "pid" ? process.pid + 1 : "foreign-generation",
      });
      const result = await startProcess({ context: ctx });
      expect(result).toEqual({
        kind: "already_running",
        pid: process.pid,
        state: null,
      });
    },
  );

  it("retains admissible state belonging to the live owner", async () => {
    const ctx = context();
    const record = owner(ctx);
    const expected = writeOwnerState(ctx, record);
    expect(await startProcess({ context: ctx })).toEqual({
      kind: "already_running",
      pid: process.pid,
      state: expected,
    });
  });
});
