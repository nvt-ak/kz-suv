import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  launchOwnedOmp,
  UnboundOmpLaunchError,
  type HerdrControl,
} from "../src/provider/omp-herdr.js";
import extension from "../src/provider/omp-extension.js";
import type { DaemonHandle } from "../src/daemon.js";
import type { OmpTarget } from "../src/provider/omp.js";

it.each(["throws after split", "invalid receipt"]) ("quarantines %s as an unresolved OMP launch", async (mode) => {
  const dir = mkdtempSync(join(tmpdir(), "kz16-ambiguous-"));
  const control: HerdrControl = {
    list: () => ({ spaces: [{ id: "space", tabs: [{ id: "tab", terminals: [{ pane: "main", terminal: "main-terminal" }] }] }] }),
    terminal: () => { throw new Error("unexpected terminal query"); },
    split: () => {
      if (mode === "throws after split") throw new Error("split response lost");
      return { pane: "worker" };
    },
    close: vi.fn(),
  };
  try {
    await expect(launchOwnedOmp({ daemon: {} as DaemonHandle, registry: {} as Parameters<typeof launchOwnedOmp>[0]["registry"],
      control, sourceTerminal: "main-terminal", cwd: dir, ompBinary: "omp", extension: "extension.js",
      model: "offline", target: () => { throw new Error("unexpected target"); } }))
      .rejects.toBeInstanceOf(UnboundOmpLaunchError);
    expect(control.close).not.toHaveBeenCalled();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it.each(["bound", "finished", "finished moved", "gone", "gone but alive", "moved", "foreground", "incarnation", "source moved", "wrong canonical", "close retry"])(
  "validates owned launcher %s",
  async (scenario) => {
    const temp = mkdtempSync(join(tmpdir(), "kz16-launch-test-"));
    const cwd = process.cwd();
    const id = randomUUID();
    let pane = "worker";
    let source = "main";
    let split = false;
    let launchKeyFile: string | undefined;
    let foreground = process.pid;
    let created = 111;
    let onStart: (() => void) | undefined;
    let onShutdown: (() => void) | undefined;
    const sent = vi.fn();
    const control: HerdrControl = {
      list: () => ({
        spaces: [
          {
            id: "space",
            tabs: [
              {
                id: "tab",
                terminals: [
                  { pane: source, terminal: "main-terminal" },
                  ...(split ? [{ pane, terminal: "worker-terminal" }] : []),
                ],
              },
            ],
          },
        ],
      }),
      terminal: () => scenario.startsWith("finished") && foreground === -1
        ? { address: "worker-terminal", pid: process.pid, created_ms: created, state: "finished" }
        : ({
          address: "worker-terminal",
          pid: foreground,
          created_ms: created,
          state: "live",
          foreground: { pid: foreground, name: "omp", cwd },
        }),
      split: (_source, argv) => {
        expect(_source).toBe("main");
        expect(argv).not.toContain(expect.stringMatching(/^[0-9a-f]{64}$/));
        vi.stubEnv("KZ16_NATIVE_SOCKET", argv[5]);
        vi.stubEnv("KZ16_NATIVE_KEY_FILE", argv[6]);
        launchKeyFile = argv[6];
        vi.stubEnv("HC_TERMINAL_ID", "worker-terminal");
        const key = readFileSync(argv[6]!, "utf8");
        expect(key).toMatch(/^[0-9a-f]{64}$/);
        extension({
          sendUserMessage: sent,
          registerCommand() {},
          on(event, handler) {
            const fire = () =>
              handler(
                {},
                {
                  sessionManager: { getSessionId: () => id },
                  ui: { notify() {} },
                  isIdle: () => true,
                  hasPendingMessages: () => false,
                },
              );
            if (event === "session_start") onStart = fire;
            if (event === "session_shutdown") onShutdown = fire;
          },
        });
        onStart!();
        if (scenario === "source moved") source = "other";
        split = true;
        return { pane: "worker", terminal: "worker-terminal" };
      },
      close: vi.fn(),
    };
    let assertLive: (() => void) | undefined;
    const bridge = {
      bound: Promise.resolve({ sessionId: id, aggregateId: "test" }),
      close: vi.fn(),
    };
    const daemon = {
      attachNativeOmp: vi.fn((_target, socket, channel) => {
        assertLive = channel.assertLive;
        socket.destroy();
        return bridge;
      }),
    } as unknown as DaemonHandle;
    const target = ({ incarnation }: { incarnation: string }): OmpTarget => ({
      paneId: "canonical-pane",
      terminalId: "canonical-terminal",
      incarnation,
      runEvidence: "owned",
      taskRevision: "r1",
      grant: {
        id: "grant",
        revision: "g1",
        taskId: "task",
        resource: "docs",
        action: "task.dispatch.docs",
        candidate: "candidate",
        planRevision: "plan",
      },
    });
    const registry = {
      entity: (key: string) => key === "canonical-pane" ? { kind: "pane", identity: "verified", externalId: scenario === "wrong canonical" ? "other" : "worker", scope: "core" } :
        key === "canonical-terminal" ? { kind: "terminal", identity: "verified", externalId: "worker-terminal", scope: "core", incarnation: { id: "111" } } : undefined,
      mappingHistory: () => [{ relation: "pane-terminal", from: "canonical-pane", to: "canonical-terminal", freshness: "fresh" }],
    } as unknown as Parameters<typeof launchOwnedOmp>[0]["registry"];
    try {
      if (scenario === "source moved" || scenario === "wrong canonical") {
        await expect(
          launchOwnedOmp({
            daemon,
            registry,
            control,
            sourceTerminal: "main-terminal",
            cwd,
            ompBinary: "omp",
            extension: "extension.js",
            model: "offline",
            target,
          }),
        ).rejects.toThrow();
        expect(daemon.attachNativeOmp).not.toHaveBeenCalled();
        expect(existsSync(launchKeyFile!)).toBe(false);
      } else {
        const result = await launchOwnedOmp({
          daemon,
          registry,
          control,
          sourceTerminal: "main-terminal",
          cwd,
          ompBinary: "omp",
          extension: "extension.js",
          model: "offline",
          target,
        });
        expect(result.paneId).toBe("worker");
        if (scenario === "moved") pane = "elsewhere";
        if (scenario === "foreground") foreground++;
        if (scenario === "incarnation") created++;
        if (scenario.startsWith("finished")) foreground = -1;
        if (scenario === "finished moved") pane = "elsewhere";
        if (scenario.startsWith("gone")) split = false;
        if (scenario === "gone") {
          const kill = vi.spyOn(process, "kill").mockImplementation(() => {
            throw Object.assign(new Error("no such process"), { code: "ESRCH" });
          });
          try {
            result.close();
            result.close();
          } finally {
            kill.mockRestore();
          }
          expect(control.close).not.toHaveBeenCalled();
          expect(bridge.close).toHaveBeenCalledOnce();
          expect(existsSync(launchKeyFile!)).toBe(false);
          return;
        }
        if (scenario !== "bound" && scenario !== "close retry" && scenario !== "finished") {
          expect(assertLive).toThrow();
          expect(() => result.close()).toThrow();
          expect(control.close).not.toHaveBeenCalled();
          expect(bridge.close).toHaveBeenCalledOnce();
          expect(existsSync(launchKeyFile!)).toBe(false);
        } else {
          if (scenario !== "finished") expect(assertLive).not.toThrow();
          if (scenario === "close retry") {
            vi.mocked(control.close).mockImplementationOnce(() => { throw new Error("App unavailable"); });
            expect(() => result.close()).toThrow("App unavailable");
            expect(bridge.close).toHaveBeenCalledOnce();
            expect(existsSync(launchKeyFile!)).toBe(false);
          }
          result.close();
          expect(control.close).toHaveBeenCalledTimes(scenario === "close retry" ? 2 : 1);
          expect(control.close).toHaveBeenLastCalledWith("worker");
          expect(bridge.close).toHaveBeenCalledTimes(scenario === "close retry" ? 2 : 1);
          expect(existsSync(launchKeyFile!)).toBe(false);
        }
      }
    } finally {
      onShutdown?.();
      vi.unstubAllEnvs();
      rmSync(temp, { recursive: true, force: true });
    }
  },
);
