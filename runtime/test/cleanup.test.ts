import * as fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { loadContext } from "../src/config/load.js";
import { startDaemon, type DaemonHandle } from "../src/daemon.js";
import { OwnershipError } from "../src/errors.js";
import { readLock } from "../src/lifecycle/lock.js";
import * as state from "../src/lifecycle/state.js";
import * as logging from "../src/logging/logger.js";
import { createLogger } from "../src/logging/logger.js";
import { freePort } from "./port-fixture.js";

vi.mock("../src/logging/logger.js", async (original) => {
  const actual = await original<typeof logging>();
  return { ...actual, createLogger: vi.fn(actual.createLogger) };
});

const roots: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(createLogger).mockReset();
  for (const root of roots.splice(0))
    fs.rmSync(root, { recursive: true, force: true });
});
function context() {
  const root = fs.mkdtempSync(path.join(tmpdir(), "kz05-cleanup-"));
  roots.push(root);
  const ctx = loadContext({
    argv: ["--data-dir", root, "--heartbeat-ms", "100"],
    env: {},
    home: root,
  });
  return { ...ctx, config: { ...ctx.config, web: { port: 0 } } };
}

describe("CLI logger cleanup ownership", () => {
  it.each(["resolve", "reject"] as const)(
    "retains ownership through pending logger.close (%s) after heartbeat failure",
    async (closeResult) => {
      vi.resetModules();
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const ctx = context();
      const actualLogger = await vi.importActual<typeof logging>(
        "../src/logging/logger.js",
      );
      const { writeState } = await vi.importActual<typeof state>(
        "../src/lifecycle/state.js",
      );
      const contenderLogger = actualLogger.createLogger({
        level: "info",
        destination: { write() {} },
      });
      const closeGate = Promise.withResolvers<void>();
      const closing = Promise.withResolvers<void>();
      let close: Mock<() => Promise<void>> | undefined;
      let failHeartbeat = false;
      vi.mocked(createLogger).mockImplementation((options) => {
        const logger = actualLogger.createLogger(options);
        const finish = logger.close.bind(logger);
        close = vi.fn(async () => {
          closing.resolve();
          await closeGate.promise;
          await finish();
          if (closeResult === "reject") throw new Error("mock close failure");
        });
        logger.close = close;
        return logger;
      });
      // Module-loading test: fresh instances are required after resetModules, matching the CLI entrypoint.
      const cliState = await import("../src/lifecycle/state.js");
      vi.spyOn(cliState, "writeState").mockImplementation((file, value) => {
        if (failHeartbeat)
          throw new Error("mock heartbeat storage unavailable");
        writeState(file, value);
      });
      const argv = process.argv;
      const exitCode = process.exitCode;
      const events = [
        "SIGTERM",
        "SIGINT",
        "uncaughtException",
        "unhandledRejection",
      ] as const;
      const listeners = events.map((event) => process.listenerCount(event));
      const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
      let successor: DaemonHandle | undefined;
      const webPort = await freePort();
      process.argv = [
        process.execPath,
        "cli.js",
        "__daemon",
        "--data-dir",
        ctx.paths.dataDir,
        "--heartbeat-ms",
        "100",
        "--web-port",
        String(webPort),
        "--no-enforce-node-version",
      ];
      process.exitCode = 0;
      try {
        // Static import would execute the CLI before argv and the storage/close gates are installed.
        await import("../src/cli.js");
        // The ready state is written before the heartbeat timer exists; only a beat proves it is installed.
        await vi.waitFor(() => {
          const current = state.readState(ctx.paths.state);
          expect(current).toMatchObject({
            kind: "valid",
            state: { daemon: { phase: "ready" } },
          });
          expect(current.kind === "valid" && current.state.heartbeat.seq).toBeGreaterThan(0);
        });
        const originalLock = fs.readFileSync(ctx.paths.lock, "utf8");
        failHeartbeat = true;
        await vi.advanceTimersByTimeAsync(100);
        await closing.promise;
        expect(process.exitCode).toBe(0);
        try {
          successor = startDaemon({ context: ctx, logger: contenderLogger });
          await successor.ready;
        } catch (error) {
          expect(error).toBeInstanceOf(OwnershipError);
          expect((error as OwnershipError).inspectionKind).toBe("held");
        }
        expect(
          successor,
          "successor acquired ownership while CLI logger.close was pending",
        ).toBeUndefined();
        expect(fs.readFileSync(ctx.paths.lock, "utf8")).toBe(originalLock);
        closeGate.resolve();
        await vi.waitFor(() => expect(process.exitCode).toBe(1));
        expect(close).toHaveBeenCalledTimes(1);
        expect(state.readState(ctx.paths.state).kind).toBe("absent");
        expect(readLock(ctx.paths.lock).kind).toBe("absent");
        expect(vi.getTimerCount()).toBe(0);
        expect(events.map((event) => process.listenerCount(event))).toEqual(
          listeners,
        );
        failHeartbeat = false;
        successor = startDaemon({ context: ctx, logger: contenderLogger });
        await successor.ready;
        expect(state.readState(ctx.paths.state)).toMatchObject({
          kind: "valid",
          state: { daemon: { phase: "ready" } },
        });
      } finally {
        closeGate.resolve();
        await successor?.shutdown("test_cleanup");
        await contenderLogger.close();
        await vi.waitFor(() => expect(process.exitCode).toBe(1));
        process.argv = argv;
        process.exitCode = exitCode;
        stderr.mockRestore();
      }
    },
  );

  it("leaves an externally supplied logger open for its caller", async () => {
    const ctx = context();
    const actual = await vi.importActual<typeof logging>(
      "../src/logging/logger.js",
    );
    const logger = actual.createLogger({
      level: "info",
      destination: { write() {} },
    });
    const close = vi.spyOn(logger, "close");
    const handle = startDaemon({ context: ctx, logger });
    try {
      await handle.ready;
      await handle.shutdown("test");
      expect(close).not.toHaveBeenCalled();
      expect(await handle.stopped).toEqual({ reason: "test", failed: false });
      expect(readLock(ctx.paths.lock).kind).toBe("absent");
    } finally {
      await handle.shutdown("test_cleanup");
      await logger.close();
    }
    expect(close).toHaveBeenCalledTimes(1);
  });
});
