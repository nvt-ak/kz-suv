import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { DatabaseSync } from "node:sqlite";
import extension from "../src/provider/omp-extension.js";
import { once } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { loadContext } from "../src/config/load.js";
import { startDaemon } from "../src/daemon.js";
import { Journal } from "../src/persistence/journal.js";
import type { Evidence } from "../src/persistence/canonical.js";
import { OmpBridge } from "../src/provider/omp.js";
import {
  activate,
  command,
  recordAuthority,
  register,
} from "./policy-fixture.js";

const id = "01a2943f-7e16-745c-b8b0-33cea1d14b6f";
const emit = (output: PassThrough, data: object) =>
  output.write(JSON.stringify(data) + "\n");

async function fixture(dispatch = false) {
  const dir = mkdtempSync(join(tmpdir(), "kz-omp-"));
  const ctx = loadContext({ argv: ["--data-dir", dir], env: {}, home: dir });
  const daemon = dispatch ? undefined : startDaemon({ context: ctx });
  await daemon?.ready;
  const journal = new Journal({ file: ctx.paths.db, busyTimeoutMs: 1000 });
  const at = new Date().toISOString();
  const evidence: Evidence = {
    source: "isolated test",
    sourceIdentity: "owned target",
    observedAt: at,
    lastVerifiedAt: at,
    verificationMethod: "isolated fixture",
    freshness: "fresh",
    coverage: "complete",
    gap: null,
    evidence: ["owned stdio"],
  };
  const registry = journal.canonical;
  const m = registry.identify(
    {
      kind: "machine",
      scope: null,
      externalId: "m",
      identityEvidence: ["machine"],
    },
    evidence,
  );
  const c = registry.identify(
    { kind: "core", scope: m.id, externalId: "c", identityEvidence: ["core"] },
    evidence,
  );
  const pane = registry.identify(
    { kind: "pane", scope: c.id, externalId: "p", identityEvidence: ["pane"] },
    evidence,
  );
  const terminal = registry.identify(
    {
      kind: "terminal",
      scope: c.id,
      externalId: "t",
      identityEvidence: ["terminal"],
      incarnation: { id: command.incarnation, evidence: "owned" },
    },
    evidence,
  );
  registry.map("pane-terminal", pane.id, terminal.id, evidence);
  let bound = { ...command, terminalId: terminal.id };
  register(ctx.paths.db, bound);
  const fence = dispatch ? activate(journal) : undefined;
  if (fence) {
    const workspace = journal.resources.prepare(fence, {
      id: "docs",
      kind: "docs",
      taskRevision: bound.revision,
      worker: {
        writer: "owned",
        terminal: terminal.id,
        incarnation: bound.incarnation,
        runEvidence: bound.runEvidence,
      },
      repositories: [],
      resources: [],
      instructions: [],
      artifacts: join(dir, "artifacts"),
      setupEvidence: "isolated docs fixture",
      acknowledgment: "owned provider acknowledges r1",
    });
    bound = {
      ...bound,
      action: "task.dispatch.docs",
      resource: workspace.leases[0]!.key,
      candidate: workspace.candidate,
    };
  }
  const adoption = recordAuthority(
    journal,
    fence
      ? { ...bound, authorization: "adopt-grant", action: "pane.adopt" }
      : bound,
  );
  if (fence)
    journal.policy.recordGrant({
      ...adoption,
      id: bound.authorization,
      action: bound.action,
    });
  const {
    id: grantId,
    revision,
    taskId,
    resource,
    action,
    candidate,
    planRevision,
  } = adoption;
  const grant = {
    id: grantId,
    revision,
    taskId,
    resource,
    action,
    candidate,
    planRevision,
  };
  return {
    dir,
    paths: ctx.paths,
    daemon,
    journal,
    fence,
    command: bound,
    target: {
      paneId: pane.id,
      terminalId: terminal.id,
      incarnation: bound.incarnation,
      runEvidence: bound.runEvidence,
      taskRevision: bound.revision,
      grant,
    },
    cleanup: async () => {
      try {
        await daemon?.shutdown("test cleanup");
      } finally {
        journal.close();
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function wire(f: Awaited<ReturnType<typeof fixture>>) {
  const output = new PassThrough();
  const input = new PassThrough();
  const sent: Record<string, unknown>[] = [];
  input.on("data", (bytes) => sent.push(JSON.parse(String(bytes))));
  const bridge = f.daemon
    ? f.daemon.attachOmp(f.target, output, input)
    : new OmpBridge(
        f.journal,
        f.target,
        output,
        input,
        () => f.journal.ownership.assertDaemon(f.fence!.daemon),
        () => {},
      );
  function begin() {
    emit(output, { type: "ready", protocolVersion: 1 });
    emit(output, {
      type: "response",
      id: "commands",
      success: true,
      data: {
        commands: ["kz-suv-bind-v1", "kz-suv-dispatch-v1"].map((name) => ({
          name,
          source: "extension",
        })),
      },
    });
    emit(output, {
      type: "response",
      id: "state",
      success: true,
      data: { sessionId: id },
    });
    return JSON.parse(
      String(sent.at(-1)?.message).slice("/kz-suv-bind-v1 ".length),
    );
  }
  function echo(contract: object) {
    emit(output, {
      type: "extension_ui_request",
      method: "notify",
      message: "kz-suv.omp/v1:" + JSON.stringify(contract),
    });
  }
  function admit() {
    emit(output, { type: "response", id: "bind", success: true });
    emit(output, {
      type: "prompt_result",
      id: "bind",
      agentInvoked: false,
      status: "completed",
    });
  }
  return { bridge, sent, begin, echo, admit, output, input };
}

it("rejects mismatched pane and acknowledges only the exact task revision", async () => {
  const f = await fixture();
  try {
    expect(() =>
      f.daemon!.attachOmp(
        { ...f.target, paneId: "manual" },
        new PassThrough(),
        new PassThrough(),
      ),
    ).toThrow("pane binding");
    const { bridge, sent, begin, echo, admit } = wire(f);
    const contract = begin();
    admit();
    expect(sent.some((frame) => frame.id === "verify")).toBe(false);
    echo({ ...contract, revision: "old" });
    await expect(bridge.bound).rejects.toThrow("mismatch");
    expect(f.journal.snapshot(`omp:${bridge.epoch}`)).toBeUndefined();
  } finally {
    await f.cleanup();
  }
});

it("rechecks a revoked grant at the commit boundary", async () => {
  const f = await fixture();
  try {
    const { bridge, output, begin, echo, admit } = wire(f);
    echo(begin());
    admit();
    f.journal.policy.stop(
      f.target.grant,
      "human",
      "test revoked during activation",
    );
    emit(output, {
      type: "response",
      id: "verify",
      success: true,
      data: { sessionId: id },
    });
    await expect(bridge.bound).rejects.toThrow("not current");
  } finally {
    await f.cleanup();
  }
});

it("journals bounded native events without writing a tool approval response", async () => {
  const f = await fixture();
  try {
    const { bridge, output, sent, begin, echo, admit } = wire(f);
    echo(begin());
    admit();
    emit(output, {
      type: "response",
      id: "verify",
      success: true,
      data: { sessionId: id },
    });
    const { aggregateId } = await bridge.bound;
    emit(output, { type: "agent_start" });
    emit(output, {
      type: "extension_ui_request",
      id: "request",
      method: "select",
      approval: true,
      toolCallId: "call",
      title: "not journaled",
    });
    expect(f.journal.snapshot(aggregateId)?.state).toMatchObject({
      kind: "approval-requested",
      toolCallId: "call",
      status: "requested",
    });
    expect(f.journal.snapshot(aggregateId)?.state).not.toHaveProperty("title");
    emit(output, {
      type: "extension_ui_request",
      method: "notify",
      message: "kz-suv.omp/v1:switch",
    });
    expect(f.journal.snapshot(aggregateId)?.state).toMatchObject({
      kind: "binding-invalidated",
    });
    expect(sent.map((frame) => frame.type)).toEqual([
      "get_available_commands",
      "get_state",
      "prompt",
      "get_state",
    ]);
  } finally {
    await f.cleanup();
  }
});

it.each([true, false])(
  "fences isolated dispatch and resolves delivery only with exact receipt (%s)",
  async (acknowledge) => {
    const f = await fixture(true);
    const { bridge, begin, echo, admit, output, sent } = wire(f);
    try {
      const contract = begin();
      admit();
      echo(contract);
      emit(output, {
        type: "response",
        id: "verify",
        success: true,
        data: { sessionId: id },
      });
      await bridge.bound;
      const fence = f.fence!;
      expect(() =>
        bridge.dispatch(
          fence,
          { ...f.command, revision: "wrong" },
          "synthetic task",
        ),
      ).toThrow(/activation contract/);
      expect(() =>
        bridge.dispatch(
          { ...fence, generation: 0 },
          f.command,
          "synthetic task",
        ),
      ).toThrow(/coordinator fence/);
      expect(sent).toHaveLength(4);
      const attemptId = bridge.dispatch(fence, f.command, "synthetic task");
      expect(sent.at(-1)).toMatchObject({ type: "prompt", id: attemptId });
      expect(f.journal.commands.state(f.command.id)).toEqual({
        delivery: "submitted",
        execution: "unknown",
      });
      expect(() => bridge.dispatch(fence, f.command, "synthetic task")).toThrow(
        /not eligible/,
      );
      emit(output, { type: "response", id: attemptId, success: true });
      expect(f.journal.commands.state(f.command.id)?.delivery).toBe(
        "submitted",
      );
      if (acknowledge) {
        echo({ contract, attemptId });
        expect(f.journal.commands.state(f.command.id)).toEqual({
          delivery: "acknowledged",
          execution: "unknown",
        });
      } else {
        echo({ contract, attemptId: "unrelated" });
        f.journal.recoverAttempts();
        expect(f.journal.commands.state(f.command.id)).toEqual({
          delivery: "uncertain",
          execution: "unknown",
        });
      }
    } finally {
      bridge.close();
      await f.cleanup();
    }
  },
);

it.each([
  "accept",
  "wrong key",
  "session switch",
  "channel loss",
  "revoked inside admission",
  "foreground replaced",
  "daemon shutdown",
  "daemon lock loss",
  "daemon fence loss",
])("gates native OMP on %s", async (mode) => {
  const f = await fixture(!mode.startsWith("daemon "));
  const path = join(realpathSync(f.dir), "omp.sock");
  const key = randomBytes(32).toString("hex");
  vi.stubEnv("KZ16_NATIVE_SOCKET", path);
  vi.stubEnv("KZ16_NATIVE_KEY", key);
  vi.stubEnv("HC_TERMINAL_ID", "owned-native");
  let verified = true;
  const identity = {
    sessionId: id,
    terminal: "owned-native",
    pid: process.pid,
    cwd: process.cwd(),
  };
  const handlers = new Map<string, () => void>();
  const input = vi.fn();
  const ctx = {
    sessionManager: { getSessionId: () => id },
    ui: { notify() {} },
    isIdle: () => true,
    hasPendingMessages: () => false,
  };
  let socket: ReturnType<typeof createConnection> | undefined;
  let bridge: OmpBridge | undefined;
  try {
    extension({
      sendUserMessage: input,
      registerCommand() {},
      on(event, handler) {
        handlers.set(event, () => handler({}, ctx));
      },
    });
    handlers.get("session_start")!();
    socket = createConnection(path);
    await once(socket, "connect");
    const closed = once(socket, "close");
    const channel = {
      identity,
      key: mode === "wrong key" ? randomBytes(32).toString("hex") : key,
      assertLive() {
        if (!verified) throw new Error("foreground replaced");
      },
    };
    if (f.daemon) {
      const db = new DatabaseSync(f.paths.db);
      try {
        const owner = db.prepare(
          "SELECT dispatch_enabled FROM daemon_ownership WHERE singleton=1",
        );
        expect(owner.get()).toMatchObject({ dispatch_enabled: 0 });
        if (mode === "daemon lock loss") {
          const saved = `${f.paths.lock}.saved`;
          renameSync(f.paths.lock, saved);
          try {
            expect(() =>
              f.daemon!.attachNativeOmp(f.target, socket!, channel),
            ).toThrow(/lock ownership lost/);
          } finally {
            renameSync(saved, f.paths.lock);
          }
        } else if (mode === "daemon fence loss") {
          // Restore the generation before shutdown so the fixture still owns its lock and fence.
          const changeGeneration = db.prepare(
            "UPDATE daemon_ownership SET generation=generation+? WHERE singleton=1",
          );
          changeGeneration.run(1);
          try {
            expect(() =>
              f.daemon!.attachNativeOmp(f.target, socket!, channel),
            ).toThrow(/stale or disabled daemon fence/i);
          } finally {
            changeGeneration.run(-1);
          }
        }
        bridge = f.daemon.attachNativeOmp(f.target, socket, channel);
        const binding = await bridge.bound;
        expect(binding.sessionId).toBe(id);
        expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({
          kind: "activation-ack",
        });
        expect(owner.get()).toMatchObject({ dispatch_enabled: 0 });
        await f.daemon.shutdown("test native shutdown");
        expect(await closed).toEqual([false]);
        expect(socket.destroyed).toBe(true);
        expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({
          kind: "binding-invalidated",
        });
        expect(input).not.toHaveBeenCalled();
        return;
      } finally {
        db.close();
      }
    }
    bridge = new OmpBridge(
      f.journal,
      f.target,
      socket,
      socket,
      () => {},
      () => socket!.destroy(),
      5000,
      channel,
    );
    if (mode === "wrong key") {
      await expect(bridge.bound).rejects.toThrow(/receiver rejected/);
    } else {
      const binding = await bridge.bound;
      if (mode === "accept") {
        bridge.dispatch(f.fence!, f.command, "synthetic task");
        expect(() =>
          bridge!.dispatch(f.fence!, f.command, "synthetic task"),
        ).toThrow(/not eligible/);
        await vi.waitFor(() =>
          expect(f.journal.commands.state(f.command.id)).toEqual({
            delivery: "acknowledged",
            execution: "unknown",
          }),
        );
        expect(input.mock.calls).toEqual([
          ["synthetic task", { attribution: "agent" }],
        ]);
        return;
      }
      if (mode === "session switch" || mode === "channel loss") {
        if (mode === "session switch") handlers.get("session_before_switch")!();
        else socket.end();
        await closed;
        expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({
          kind: "binding-invalidated",
        });
        expect(() =>
          bridge!.dispatch(f.fence!, f.command, "synthetic task"),
        ).toThrow(/not eligible/);
      } else if (mode === "revoked inside admission") {
        const commit = f.journal.commitAttempt.bind(f.journal);
        vi.spyOn(f.journal, "commitAttempt").mockImplementation((...args) => {
          f.journal.policy.stop(
            f.target.grant,
            "human",
            "revoked before native write",
          );
          return commit(...args);
        });
        expect(() =>
          bridge!.dispatch(f.fence!, f.command, "synthetic task"),
        ).toThrow();
      } else {
        verified = false;
        expect(() =>
          bridge!.dispatch(f.fence!, f.command, "synthetic task"),
        ).toThrow(/foreground replaced/);
      }
    }
    expect(input).not.toHaveBeenCalled();
  } finally {
    bridge?.close();
    socket?.destroy();
    handlers.get("session_shutdown")?.();
    vi.unstubAllEnvs();
    await f.cleanup();
  }
});

it.skipIf(!process.env.KZ16_OMP_BINARY)(
  "exercises guarded dispatch against installed OMP with networking denied",
  async () => {
    const f = await fixture(true);
    try {
      for (const dir of ["profile", "sessions", "home"])
        mkdirSync(join(f.dir, dir));
      writeFileSync(
        join(f.dir, "profile/models.yml"),
        `providers:\n  offline-probe:\n    baseUrl: http://127.0.0.1:1/v1\n    apiKey: offline-placeholder\n    api: openai-completions\n    models:\n      - id: probe\n        name: Offline probe\n        input: [text]\n`,
      );
      const ext = fileURLToPath(
        new URL("../dist/provider/omp-extension.js", import.meta.url),
      );
      const child = spawn(
        "/usr/bin/sandbox-exec",
        [
          "-p",
          "(version 1) (allow default) (deny network*)",
          process.env.KZ16_OMP_BINARY!,
          "--mode",
          "rpc",
          "--model",
          "offline-probe/probe",
          "--no-extensions",
          "--tools",
          "read",
          "--no-context-files",
          "--no-rules",
          "--session-dir",
          join(f.dir, "sessions"),
          "--extension",
          ext,
        ],
        {
          cwd: f.dir,
          env: {
            HOME: join(f.dir, "home"),
            PI_CODING_AGENT_DIR: join(f.dir, "profile"),
            PATH: "/usr/bin:/bin",
          },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      const end = once(child, "close");
      let diagnostic = "";
      child.stderr.on("data", (chunk) => {
        diagnostic += String(chunk);
      });
      const deadline = setTimeout(() => child.kill("SIGKILL"), 8000);
      try {
        const bridge = new OmpBridge(
          f.journal,
          f.target,
          child.stdout,
          child.stdin,
          () => f.journal.ownership.assertDaemon(f.fence!.daemon),
          () => {},
        );
        const binding = await bridge.bound.catch(async (error) => {
          await end;
          throw new Error(diagnostic || String(error), { cause: error });
        });
        expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({
          kind: "activation-ack",
          sessionId: binding.sessionId,
          revision: f.target.taskRevision,
        });
        bridge.dispatch(
          f.fence!,
          f.command,
          "Synthetic task: do not use tools.",
        );
        while (
          f.journal.commands.state(f.command.id)?.delivery !== "acknowledged"
        ) {
          if (child.stdout.readableEnded)
            throw new Error(
              `OMP ended before its guarded receipt: ${diagnostic}`,
            );
          await Promise.race([
            once(child.stdout, "data", { signal: AbortSignal.timeout(5000) }),
            end.then(() => {
              throw new Error(diagnostic);
            }),
          ]);
        }
        expect(f.journal.commands.state(f.command.id)).toEqual({
          delivery: "acknowledged",
          execution: "unknown",
        });
        child.stdin.end();
        expect((await end)[0], diagnostic).toBe(0);
        expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({
          kind: "binding-invalidated",
        });
      } finally {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL");
        await end;
        clearTimeout(deadline);
      }
    } finally {
      await f.cleanup();
    }
  },
  10000,
);
