import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startDaemon, type DaemonHandle } from "../src/daemon.js";
import { loadContext } from "../src/config/load.js";
import { createLogger } from "../src/logging/logger.js";
import { readLock } from "../src/lifecycle/lock.js";
import { readState, writeState } from "../src/lifecycle/state.js";
import { readStatus } from "../src/lifecycle/control.js";

const roots: string[] = [];
const handles: DaemonHandle[] = [];
afterEach(async () => {
  for (const handle of handles.splice(0))
    await handle.shutdown("test").catch(() => {});
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function context() {
  const root = mkdtempSync(path.join(tmpdir(), "kz05-r3-"));
  roots.push(root);
  const ctx = loadContext({
    argv: ["--data-dir", root, "--heartbeat-ms", "100"],
    env: {},
  });
  return { ...ctx, config: { ...ctx.config, web: { port: 0 } } };
}
function deferredLogger() {
  const gate = Promise.withResolvers<void>();
  const logger = createLogger({ level: "info", destination: { write() {} } });
  logger.flush = () => gate.promise;
  return { gate, logger };
}

describe("fix-r3 lifecycle fencing", () => {
  it("never publishes readiness after shutdown during startup and shares shutdown completion", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const ctx = context();
    const { logger, gate } = deferredLogger();
    const handle = startDaemon({ context: ctx, logger });
    handles.push(handle);
    const outcome = expect(handle.ready).rejects.toThrow("cancelled");
    const first = handle.shutdown("early");
    expect(handle.shutdown("again")).toBe(first);
    await first;
    gate.resolve();
    await outcome;
    await vi.advanceTimersByTimeAsync(130);
    expect(vi.getTimerCount()).toBe(0);
    expect(readState(ctx.paths.state).kind).toBe("absent");
    expect(readLock(ctx.paths.lock).kind).toBe("absent");
  });

  it("cleans up after sink startup failure and permits a fresh owner", async () => {
    const ctx = context();
    const { logger, gate } = deferredLogger();
    const handle = startDaemon({ context: ctx, logger });
    handles.push(handle);
    const outcome = expect(handle.ready).rejects.toThrow("sink unavailable");
    gate.reject(new Error("sink unavailable"));
    await outcome;
    expect(readLock(ctx.paths.lock).kind).toBe("absent");
    const successor = startDaemon({ context: ctx });
    handles.push(successor);
    await successor.ready;
    expect(readStatus(ctx).process).toBe("ready");
  });

  it("keeps the dashboard available but reports blocked observation when configured Core is unavailable", async () => {
    const ctx = context();
    const handle = startDaemon({ context: {
      ...ctx,
      config: { ...ctx.config, herdr: {
        endpoint: path.join(ctx.paths.runtimeDir, "missing-core.sock"),
        machineId: "test-local-machine",
        appSchema: "unknown-schema",
        evidence: ["explicit test source"],
      } },
    } });
    handles.push(handle);
    const state = await handle.ready;
    expect(state.capabilities.herdrObservation).toBe("blocked");
    expect(state.capabilities.webGateway).toBe("ready");
    expect(readStatus(ctx).process).toBe("ready");
  });

  it("removes its lock after state persistence fails", async () => {
    const ctx = context();
    const { logger, gate } = deferredLogger();
    const handle = startDaemon({ context: ctx, logger });
    handles.push(handle);
    const info = vi.spyOn(logger, "info");
    mkdirSync(ctx.paths.state);
    const outcome = expect(handle.ready).rejects.toThrow();
    gate.resolve();
    await outcome;
    expect(readLock(ctx.paths.lock).kind).toBe("absent");
    expect(
      info.mock.calls.some(([fields]) => fields.event === "daemon.ready"),
    ).toBe(false);
  });

  it("preserves replacement lock and state during shutdown", async () => {
    const ctx = context();
    const handle = startDaemon({ context: ctx });
    handles.push(handle);
    const state = await handle.ready;
    const lock = JSON.parse(readFileSync(ctx.paths.lock, "utf8"));
    const replacement = { ...lock, bootId: "successor-generation" };
    writeFileSync(ctx.paths.lock, JSON.stringify(replacement));
    const replacementState = {
      ...state,
      daemon: { ...state.daemon, bootId: replacement.bootId },
    };
    writeState(ctx.paths.state, replacementState);
    await handle.shutdown("replacement");
    expect(JSON.parse(readFileSync(ctx.paths.lock, "utf8"))).toEqual(
      replacement,
    );
    expect(readState(ctx.paths.state)).toEqual({
      kind: "valid",
      state: replacementState,
    });
  });
});

describe("fix-r3 configuration and sinks", () => {
  it("honors file dataDir once, then env and flags, relative to supplied cwd", () => {
    const ctx = context();
    const file = path.join(ctx.paths.dataDir, "config.json");
    writeFileSync(
      file,
      JSON.stringify({
        dataDir: "from-file",
        logging: { file: "~/chosen.log" },
      }),
    );
    const options = {
      cwd: ctx.paths.dataDir,
      home: ctx.paths.dataDir,
      env: {},
      argv: ["--config", file],
    };
    const fromFile = loadContext(options);
    expect(fromFile.paths.dataDir).toBe(
      path.join(ctx.paths.dataDir, "from-file"),
    );
    expect(fromFile.paths.logFile).toBe(
      path.join(ctx.paths.dataDir, "chosen.log"),
    );
    expect(fromFile.config.configFile).toBe(file);
    expect(
      loadContext({ ...options, env: { KZ_SUV_DATA_DIR: "from-env" } }).paths
        .dataDir,
    ).toBe(path.join(ctx.paths.dataDir, "from-env"));
    expect(
      loadContext({
        ...options,
        env: { KZ_SUV_DATA_DIR: "from-env" },
        argv: [
          ...options.argv,
          "--data-dir",
          "from-flag",
          "--log-file",
          "relative.log",
        ],
      }).paths.logFile,
    ).toBe(path.join(ctx.paths.dataDir, "relative.log"));
    expect(
      loadContext({
        ...options,
        argv: [...options.argv, "--data-dir", "from-flag"],
      }).paths.dataDir,
    ).toBe(path.join(ctx.paths.dataDir, "from-flag"));
  });

  it("does not relocate an explicit log path inside the data root", async () => {
    const ctx = context();
    const file = path.join(ctx.paths.dataDir, "my-custom.log");
    const explicit = loadContext({
      argv: ["--data-dir", ctx.paths.dataDir, "--log-file", file],
      env: {},
    });
    const handle = startDaemon({
      context: { ...explicit, config: { ...explicit.config, web: { port: 0 } } },
    });
    handles.push(handle);
    await handle.ready;
    expect(readStatus(explicit).process).toBe("ready");
    expect(
      readFileSync(path.join(explicit.paths.runtimeDir, "web.json"), "utf8"),
    ).toBeTruthy();
    await handle.shutdown("test");
    expect(readFileSync(file, "utf8")).toContain("daemon.ready");
  });

  it("reports sync sink failure once without leaking errors and rejects flush/close for all children", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const logger = createLogger({
      level: "info",
      destination: {
        write() {
          throw new Error("secret-token");
        },
      },
    });
    const child = logger.child({ scope: "child" });
    child.info("test");
    logger.info("again");
    expect((await logger.failure).message).toBe("secret-token");
    await expect(child.flush()).rejects.toThrow("secret-token");
    await expect(logger.close()).rejects.toThrow("secret-token");
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(stderr.mock.calls.flat().join("")).not.toContain("secret-token");
  });

  it("awaits async file open failures without uncaught errors and rejects close", async () => {
    const ctx = context();
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const logger = createLogger({
      level: "info",
      file: path.join(ctx.paths.dataDir, "missing", "daemon.log"),
    });
    await expect(logger.flush()).rejects.toThrow();
    await expect(logger.close()).rejects.toThrow();
    expect(stderr).toHaveBeenCalledTimes(1);
  });

  it("stops the owner when its sink fails after readiness", async () => {
    const ctx = context();
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    let fail = false;
    const logger = createLogger({
      level: "info",
      destination: {
        write() {
          if (fail) throw new Error("disk full");
        },
      },
    });
    const handle = startDaemon({ context: ctx, logger });
    handles.push(handle);
    await handle.ready;
    fail = true;
    logger.info("trigger");
    await logger.failure;
    await handle.shutdown("wait-for-failure");
    expect(readStatus(ctx).process).toBe("not_started");
    await expect(logger.close()).rejects.toThrow("disk full");
  });
});
