import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { DatabaseSync } from "node:sqlite";
import extension from "../src/provider/omp-extension.js";
import type { HerdrControl } from "../src/provider/omp-herdr.js";
import { UnboundOmpLaunchError, type OwnedOmpLaunch } from "../src/provider/omp-herdr.js";
import * as ompHerdr from "../src/provider/omp-herdr.js";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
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
import { attachCoordinator } from "./coordinator-fixture.js";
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
const nextTick = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setImmediate(resolve);
  return promise;
};

async function fixture(dispatch = false, launcher = false) {
  const dir = mkdtempSync(join(tmpdir(), "kz-omp-"));
  const ctx = loadContext({ argv: ["--data-dir", dir], env: {}, home: dir });
  const daemon = dispatch && !launcher ? undefined : startDaemon({
    context: { ...ctx, config: { ...ctx.config, web: { port: 0 } } },
  });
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
  const contract = launcher ? { ...command, incarnation: "111" } : command;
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
      incarnation: { id: contract.incarnation, evidence: "owned" },
    },
    evidence,
  );
  registry.map("pane-terminal", pane.id, terminal.id, evidence);
  let bound = { ...contract, terminalId: terminal.id };
  register(ctx.paths.db, bound);
  if (dispatch && launcher) attachCoordinator(ctx.paths.db, bound.roomId, "fixture coordinator");
  const fence = dispatch ? (launcher ? (daemon!.enableOmpDispatch("verified isolated fixture reconciliation"), daemon!.acquireOmpCoordinator(bound.roomId, "fixture coordinator")) : activate(journal, ctx.paths.db)) : undefined;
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
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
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

it("records OMP response usage once with partial resume coverage and no invented attribution", async () => {
  const f = await fixture();
  try {
    const { bridge, begin, echo, admit, output } = wire(f);
    echo(begin());
    admit();
    emit(output, { type: "response", id: "verify", success: true,
      data: { sessionId: id } });
    await bridge.bound;
    emit(output, { type: "agent_start" });
    const response = { type: "message_end", messageId: "msg-1", message: {
      role: "assistant", responseId: "chatcmpl-keepalive",
      usage: { input: 3, output: 5, cacheRead: 7, cacheWrite: 11, totalTokens: 26, reasoningTokens: 2 },
    } };
    emit(output, response);
    emit(output, response);
    emit(output, { type: "turn_end", message: response.message });
    // Malformed cost must not discard the token counts.
    emit(output, { ...response, messageId: "msg-2", message: { ...response.message,
      provider: "kz", model: "room-peer", timestamp: 1798095561433,
      usage: { ...response.message.usage, cost: { total: "bad" } } } });
    await nextTick();
    const usage = f.journal.usage.rebuild();
    expect(usage.total).toMatchObject({ samples: 2, counters: {
      input: 6, output: 10, cacheRead: 14, cacheWrite: 22, reasoning: 4,
    } });
    expect(usage.shared.samples).toBe(2);
    expect(usage.tasks).toEqual({});
    expect(usage.total.gaps).toContain("omp:resume-dedup-unverified");
    const db = new DatabaseSync(f.paths.db);
    const records = db.prepare("SELECT record FROM usage_samples ORDER BY rowid").all();
    db.close();
    expect(records).toHaveLength(2);
    const recorded: unknown = JSON.parse(String(records[0]!.record));
    expect(recorded).toMatchObject({
      sourceSample: `${bridge.epoch}:msg-1`, sequence: 0, semantics: "delta",
      tokenContract: { cache: "disjoint", reasoning: "included-in-output" },
      coverage: "partial",
    });
    expect(recorded).not.toHaveProperty("cost");
    expect(recorded).not.toHaveProperty("attribution");
  } finally { await f.cleanup(); }
});

it("preserves unknown token counts when OMP reports tokens missing", async () => {
  const f = await fixture();
  try {
    const { bridge, begin, echo, admit, output } = wire(f);
    echo(begin());
    admit();
    emit(output, { type: "response", id: "verify", success: true,
      data: { sessionId: id } });
    await bridge.bound;
    emit(output, { type: "agent_start" });
    emit(output, { type: "message_end", message: {
      role: "assistant", usage: { input: 99, output: 99 },
    } });
    emit(output, { type: "message_end", messageId: "msg-1", message: {
      role: "assistant", usage: { tokensMissing: true, input: 0, output: 0 },
    } });
    await nextTick();
    const usage = f.journal.usage.rebuild();
    expect(usage.total.counters.input).toBeNull();
    expect(usage.total.samples).toBe(1);
    expect(usage.total.gaps).toContain("omp:unnormalized-message-usage");
  } finally { await f.cleanup(); }
});

it("flags historical OMP usage absent from the normalized ledger", async () => {
  const f = await fixture();
  try {
    f.journal.ingest({
      id: "old-omp-message", aggregateId: "old-omp-message", aggregateSequence: 1,
      sourceId: "omp-rpc-v1", connectionEpoch: "old", lifetime: id,
      observedAt: new Date().toISOString(), payloadVersion: 1,
      payload: { kind: "message_end", semantics: "unverified", usage: { input: 10 } },
    }, { version: 1, state: { kind: "message_end" } });
    const usage = f.journal.usage.rebuild();
    expect(usage.total.samples).toBe(0);
    expect(usage.total.counters.input).toBeNull();
    expect(usage.total.gaps).toContain("omp:unnormalized-message-usage");
  } finally { await f.cleanup(); }
});

it("commits journal event and usage sample atomically", async () => {
  const f = await fixture();
  try {
    const before = f.journal.highWatermark();
    expect(() => f.journal.ingest({
      id: "atomic-failure", aggregateId: "atomic-failure", aggregateSequence: 1,
      sourceId: "fixture", connectionEpoch: "epoch", lifetime: "session",
      observedAt: new Date().toISOString(), payloadVersion: 1, payload: { kind: "fixture" },
    }, { version: 1, state: { kind: "fixture" } }, undefined, undefined,
    () => {
      f.journal.usage.record({
        schemaVersion: 1, provider: "omp", nativeSession: id,
        sourceSample: "atomic-failure:msg-1", epoch: "atomic-failure", sequence: 0,
        observedAt: new Date().toISOString(), semantics: "delta",
        counters: { input: 1, output: 2, cacheRead: null, cacheWrite: null, reasoning: null },
        evidence: "atomic-failure", coverage: "partial",
      });
      throw Error("sample failed");
    })).toThrow("sample failed");
    expect(f.journal.highWatermark()).toBe(before);
    expect(f.journal.usage.rebuild().total.samples).toBe(0);
  } finally { await f.cleanup(); }
});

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

it("binds an owned App/Core receipt through the real daemon and policy journal", async () => {
  const f = await fixture(false, true);
  const sessionId = id;
  let split = false;
  let shutdown: (() => void) | undefined;
  let keyFile: string | undefined;
  const control: HerdrControl = {
    list: () => ({ spaces: [{ id: "space", tabs: [{ id: "tab", terminals: [
      { pane: "source", terminal: "main" }, ...(split ? [{ pane: "p", terminal: "t" }] : []),
    ] }] }] }),
    terminal: () => ({ address: "t", state: "live", pid: process.pid, created_ms: 111,
      foreground: { name: "omp", pid: process.pid, cwd: process.cwd() } }),
    split: (_source, argv) => {
      expect(_source).toBe("source");
      vi.stubEnv("KZ16_NATIVE_SOCKET", argv[5]);
      vi.stubEnv("KZ16_NATIVE_KEY_FILE", argv[6]);
      vi.stubEnv("HC_TERMINAL_ID", "t");
      keyFile = argv[6];
      const context = { sessionManager: { getSessionId: () => sessionId }, ui: { notify() {} },
        isIdle: () => true, hasPendingMessages: () => false };
      extension({ sendUserMessage() {}, registerCommand() {}, on(event, handler) {
        if (event === "session_start") handler({}, context);
        if (event === "session_shutdown") shutdown = () => handler({}, context);
      } });
      split = true;
      return { pane: "p", terminal: "t" };
    },
    close: vi.fn(),
  };
  let owned: OwnedOmpLaunch | undefined;
  try {
    owned = await f.daemon!.launchOmp({ control,
      sourceTerminal: "main", cwd: process.cwd(), ompBinary: "omp", extension: "extension.js", model: "offline",
      target: ({ incarnation }) => ({ ...f.target, incarnation }) });
    expect(await owned.bridge.bound).toMatchObject({ sessionId });
    expect(f.journal.snapshot(`omp:${owned.bridge.epoch}`)?.state).toMatchObject({ kind: "activation-ack" });
    expect(() => f.daemon!.dispatchOmp(owned!, { daemon: { owner: "untrusted", generation: 0, token: "none" }, room: "room", coordinator: "none", generation: 0 }, f.command, "must not deliver"))
      .toThrow(/Stale or disabled daemon fence/);
    attachCoordinator(f.paths.db, f.command.roomId, "test owner");
    const fence = f.daemon!.acquireOmpCoordinator(f.command.roomId, "test owner");
    expect(() => f.daemon!.dispatchOmp(owned!, fence, f.command, "must not deliver"))
      .toThrow(/Stale or disabled daemon fence/);
    await f.daemon!.shutdown("owned launch cleanup");
    expect(control.close).toHaveBeenCalledExactlyOnceWith("p");
    expect(existsSync(keyFile!)).toBe(false);
  } finally {
    if (owned) owned.close();
    shutdown?.();
    vi.unstubAllEnvs();
    await f.cleanup();
  }
});

it.each(["explicit retry", "shutdown retry"])("releases daemon ownership after a transient owned-pane close failure via %s", async (mode) => {
  const f = await fixture(false, true);
  let split = false;
  let shutdown: (() => void) | undefined;
  const control: HerdrControl = {
    list: () => ({ spaces: [{ id: "space", tabs: [{ id: "tab", terminals: [
      { pane: "source", terminal: "main" }, ...(split ? [{ pane: "p", terminal: "t" }] : []),
    ] }] }] }),
    terminal: () => ({ address: "t", state: "live", pid: process.pid, created_ms: 111,
      foreground: { name: "omp", pid: process.pid, cwd: process.cwd() } }),
    split: (_source, argv) => {
      vi.stubEnv("KZ16_NATIVE_SOCKET", argv[5]);
      vi.stubEnv("KZ16_NATIVE_KEY_FILE", argv[6]);
      vi.stubEnv("HC_TERMINAL_ID", "t");
      const ctx = { sessionManager: { getSessionId: () => id }, ui: { notify() {} },
        isIdle: () => true, hasPendingMessages: () => false };
      extension({ sendUserMessage() {}, registerCommand() {}, on(event, handler) {
        if (event === "session_start") handler({}, ctx);
        if (event === "session_shutdown") shutdown = () => handler({}, ctx);
      } });
      split = true;
      return { pane: "p", terminal: "t" };
    },
    close: vi.fn().mockImplementationOnce(() => { throw new Error("App temporarily unavailable"); }),
  };
  try {
    const owned = await f.daemon!.launchOmp({ control, sourceTerminal: "main", cwd: process.cwd(),
      ompBinary: "omp", extension: "extension.js", model: "offline", target: () => f.target });
    expect(() => owned.close()).toThrow("App temporarily unavailable");
    if (mode === "explicit retry") owned.close();
    await f.daemon!.shutdown("verified close retry");
    expect(control.close).toHaveBeenCalledTimes(2);
    expect(await f.daemon!.stopped).toMatchObject({ failed: false });
    const inspect = new Journal({ file: f.paths.db, busyTimeoutMs: 1000 });
    try { expect(inspect.ownership.acquireDaemon("next owner")).toBeDefined(); }
    finally { inspect.close(); }
  } finally {
    shutdown?.();
    vi.unstubAllEnvs();
    await f.cleanup();
  }
});

it("retains ownership after App split loses its receipt", async () => {
  const f = await fixture(false, true);
  const control: HerdrControl = {
    list: () => ({ spaces: [{ id: "space", tabs: [{ id: "tab", terminals: [{ pane: "source", terminal: "main" }] }] }] }),
    terminal: () => { throw new Error("unexpected terminal query"); },
    split: () => { throw new Error("split response lost"); },
    close: vi.fn(),
  };
  try {
    await expect(f.daemon!.launchOmp({ control, sourceTerminal: "main", cwd: process.cwd(),
      ompBinary: "omp", extension: "extension.js", model: "offline", target: () => f.target }))
      .rejects.toThrow(/pane=unknown terminal=unknown/);
    await f.daemon!.shutdown("uncertain split");
    expect(await f.daemon!.stopped).toMatchObject({ failed: true });
    const inspect = new Journal({ file: f.paths.db, busyTimeoutMs: 1000 });
    try { expect(() => inspect.ownership.acquireDaemon("next owner")).toThrow(/disposition/); }
    finally { inspect.close(); }
    expect(control.close).not.toHaveBeenCalled();
  } finally { await f.cleanup(); }
});

it.each(["explicit close", "daemon shutdown"])("retains daemon ownership when an owned pane cannot be safely closed by %s", async (mode) => {
  const f = await fixture(false, true);
  let split = false;
  let pane = "p";
  let shutdown: (() => void) | undefined;
  const control: HerdrControl = {
    list: () => ({ spaces: [{ id: "space", tabs: [{ id: "tab", terminals: [
      { pane: "source", terminal: "main" }, ...(split ? [{ pane, terminal: "t" }] : []),
    ] }] }] }),
    terminal: () => ({ address: "t", state: "live", pid: process.pid, created_ms: 111,
      foreground: { name: "omp", pid: process.pid, cwd: process.cwd() } }),
    split: (_source, argv) => {
      vi.stubEnv("KZ16_NATIVE_SOCKET", argv[5]);
      vi.stubEnv("KZ16_NATIVE_KEY_FILE", argv[6]);
      vi.stubEnv("HC_TERMINAL_ID", "t");
      const ctx = { sessionManager: { getSessionId: () => id }, ui: { notify() {} },
        isIdle: () => true, hasPendingMessages: () => false };
      extension({ sendUserMessage() {}, registerCommand() {}, on(event, handler) {
        if (event === "session_start") handler({}, ctx);
        if (event === "session_shutdown") shutdown = () => handler({}, ctx);
      } });
      split = true;
      return { pane: "p", terminal: "t" };
    },
    close: vi.fn(),
  };
  try {
    const owned = await f.daemon!.launchOmp({ control, sourceTerminal: "main", cwd: process.cwd(),
      ompBinary: "omp", extension: "extension.js", model: "offline", target: () => f.target });
    pane = "other";
    if (mode === "explicit close") expect(() => owned.close()).toThrow(/mapping changed/);
    await f.daemon!.shutdown("identity drift");
    expect(await f.daemon!.stopped).toMatchObject({ failed: true });
    const failures = readFileSync(f.paths.logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line))
      .filter((entry) => entry.event === "omp.close_failed");
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ paneId: "p", terminalId: "t" });
    expect(JSON.stringify(failures[0])).toContain("mapping changed");
    expect(control.close).not.toHaveBeenCalled();
    const inspect = new Journal({ file: f.paths.db, busyTimeoutMs: 1000 });
    try { expect(() => inspect.ownership.acquireDaemon("next owner")).toThrow(/disposition/); }
    finally { inspect.close(); }
  } finally {
    shutdown?.();
    vi.unstubAllEnvs();
    await f.cleanup();
  }
});

it.each(["late close", "close before shutdown wait"])("releases ownership after verified %s", async (ordering) => {
  const f = await fixture(false, true);
  const launched = Promise.withResolvers<OwnedOmpLaunch>();
  const close = vi.fn();
  const spy = vi.spyOn(ompHerdr, "launchOwnedOmp").mockReturnValue(launched.promise);
  try {
    const launch = f.daemon!.launchOmp({ control: {} as HerdrControl, sourceTerminal: "main", cwd: process.cwd(),
      ompBinary: "omp", extension: "extension.js", model: "offline", target: () => f.target });
    const rejected = expect(launch).rejects.toThrow("Daemon stopped during OMP launch");
    const binding = { bridge: {} as OwnedOmpLaunch["bridge"], paneId: "p", terminalId: "t", close };
    if (ordering === "close before shutdown wait") launched.resolve(binding);
    const stopping = f.daemon!.shutdown("in-flight launch");
    if (ordering === "late close") launched.resolve(binding);
    await rejected;
    await stopping;
    expect(close).toHaveBeenCalledOnce();
    expect(await f.daemon!.stopped).toMatchObject({ failed: false });
    const inspect = new Journal({ file: f.paths.db, busyTimeoutMs: 1000 });
    try { expect(() => inspect.ownership.acquireDaemon("next owner")).not.toThrow(); }
    finally { inspect.close(); }
  } finally {
    spy.mockRestore();
    await f.cleanup();
  }
});

it.each(["ambiguous split", "ambiguous close"])("retains ownership after %s during shutdown", async (failure) => {
  const f = await fixture(false, true);
  const launched = Promise.withResolvers<OwnedOmpLaunch>();
  const spy = vi.spyOn(ompHerdr, "launchOwnedOmp").mockReturnValue(launched.promise);
  try {
    const launch = f.daemon!.launchOmp({ control: {} as HerdrControl, sourceTerminal: "main", cwd: process.cwd(),
      ompBinary: "omp", extension: "extension.js", model: "offline", target: () => f.target });
    const rejected = expect(launch).rejects.toThrow();
    const stopping = f.daemon!.shutdown("in-flight launch");
    if (failure === "ambiguous split") launched.reject(new UnboundOmpLaunchError("p", "t", new Error("split failed")));
    else launched.resolve({ bridge: {} as OwnedOmpLaunch["bridge"], paneId: "p", terminalId: "t",
      close() { throw new Error("close failed"); } });
    await rejected;
    await stopping;
    expect(await f.daemon!.stopped).toMatchObject({ failed: true });
    const inspect = new Journal({ file: f.paths.db, busyTimeoutMs: 1000 });
    try { expect(() => inspect.ownership.acquireDaemon("next owner")).toThrow(/disposition/); }
    finally { inspect.close(); }
  } finally {
    spy.mockRestore();
    await f.cleanup();
  }
});

it("dispatches once through the owned daemon binding after explicit reconciliation", async () => {
  const f = await fixture(true, true);
  const daemon = f.daemon!;
  let split = false;
  let shutdown: (() => void) | undefined;
  let accepted: (() => void) | undefined;
  const sent = vi.fn();
  const control: HerdrControl = {
    list: () => ({ spaces: [{ id: "space", tabs: [{ id: "tab", terminals: [
      { pane: "source", terminal: "main" }, ...(split ? [{ pane: "p", terminal: "t" }] : []),
    ] }] }] }),
    terminal: () => ({ address: "t", state: "live", pid: process.pid, created_ms: 111,
      foreground: { name: "omp", pid: process.pid, cwd: process.cwd() } }),
    split: (_source, argv) => {
      vi.stubEnv("KZ16_NATIVE_SOCKET", argv[5]);
      vi.stubEnv("KZ16_NATIVE_KEY_FILE", argv[6]);
      vi.stubEnv("HC_TERMINAL_ID", "t");
      const context = { sessionManager: { getSessionId: () => id }, ui: { notify() {} },
        isIdle: () => true, hasPendingMessages: () => false };
      extension({ sendUserMessage: sent, registerCommand() {}, on(event, handler) {
        if (event === "session_start") handler({}, context);
        if (event === "message_start") accepted = () => handler({ message: {
          role: "user", attribution: "agent", content: [{ type: "text", text: sent.mock.calls[0][0] }],
        } }, context);
        if (event === "session_shutdown") shutdown = () => handler({}, context);
      } });
      split = true;
      return { pane: "p", terminal: "t" };
    },
    close: vi.fn(),
  };
  let owned: OwnedOmpLaunch | undefined;
  try {
    owned = await daemon.launchOmp({ control, sourceTerminal: "main", cwd: process.cwd(),
      ompBinary: "omp", extension: "extension.js", model: "offline", target: () => f.target });
    const command = f.command;
    const fence = f.fence!;
    const attempt = daemon.dispatchOmp(owned, fence, command, "synthetic task");
    expect(attempt).toBe(`KZ-OMP-${command.id}`);
    expect(() => daemon.dispatchOmp(owned!, fence, command, "duplicate task"))
      .toThrow(/not eligible/);
    expect(() => daemon.dispatchOmp({ ...owned! }, fence, command, "foreign binding"))
      .toThrow(/not owned by this daemon/);
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
    expect(f.journal.commands.state(command.id)?.delivery).toBe("submitted");
    accepted!();
    await vi.waitFor(() => expect(f.journal.commands.state(command.id)).toMatchObject({ delivery: "acknowledged" }));
    expect(sent.mock.calls[0][0]).toMatch(/^synthetic task\n\n\[kz-suv delivery [0-9a-f-]{36}\]$/);
    expect(sent.mock.calls[0][1]).toEqual({ attribution: "agent" });
    f.journal.policy.stop(f.target.grant, "human", "revoke owned dispatch");
    expect(() => daemon.dispatchOmp(owned!, fence, command, "after revocation"))
      .toThrow(/not eligible/);
  } finally {
    shutdown?.();
    vi.unstubAllEnvs();
    await f.cleanup();
  }
});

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
  const keyFile = join(realpathSync(f.dir), "key");
  writeFileSync(keyFile, key, { mode: 0o600 });
  vi.stubEnv("KZ16_NATIVE_KEY_FILE", keyFile);
  vi.stubEnv("HC_TERMINAL_ID", "owned-native");
  let verified = true;
  const identity = {
    sessionId: id,
    terminal: "owned-native",
    pid: process.pid,
    cwd: process.cwd(),
  };
  const handlers = new Map<string, () => void>();
  let observedMessage: { role: string; attribution: string; content: { type: string; text: string }[] } | undefined;
  let usageMessage: unknown;
  let endEvent: object = {};
  let toolEvent: object = {};
  const input = vi.fn();
  let currentSessionId = id;
  const ctx = {
    sessionManager: { getSessionId: () => currentSessionId },
    ui: { notify() {} },
    isIdle: () => true,
    hasPendingMessages: () => false,
  };
  let socket: ReturnType<typeof createConnection> | undefined;
  let bridge: OmpBridge | undefined;
  let bridgeError: unknown;
  try {
    extension({
      sendUserMessage: input,
      registerCommand() {},
      on(event, handler) {
        handlers.set(event, () => handler(event === "message_start" ? { message: observedMessage } : event === "message_end" ? { message: usageMessage } : event === "agent_end" ? endEvent : event.startsWith("tool_execution_") ? toolEvent : {}, ctx));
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
      (error) => { bridgeError = error; socket!.destroy(); },
      5000,
      channel,
    );
    if (mode === "wrong key") {
      await expect(bridge.bound).rejects.toThrow(/receiver rejected/);
    } else {
      const binding = await bridge.bound;
      if (mode === "accept") {
        const writes = vi.spyOn(socket, "write");
        const guide = join(realpathSync(f.dir), "guide.md");
        const guideText = "# Guide\n\nsecret-guide-line\n";
        writeFileSync(guide, guideText);
        const pin = { subject: "instruction:guide", path: guide, hash: createHash("sha256").update(guideText).digest("hex") };
        f.journal.executionProvenance.record({ kind: "source", subject: pin.subject, instructionKind: "rule", reference: guide, hash: pin.hash, scope: f.dir,
          task: f.command.taskId, source: "test", evidence: "pinned", observedAt: new Date().toISOString(), coverage: "partial" });
        bridge.dispatch(f.fence!, f.command, "synthetic task", [pin]);
        await vi.waitFor(() => expect(input).toHaveBeenCalledOnce());
        expect(writes).toHaveBeenCalledOnce();
        // The worker's first assistant text is its acknowledgment; the bridge stores it once per actor and revision.
        // The fixture launches without a task contract, so register the one the dispatched command names.
        const ackText = "Task KZ-DEMO, revision r1, scope in worktree.";
        const contractDb = new DatabaseSync(f.paths.db);
        try {
          contractDb.prepare("INSERT INTO task_contracts(task_id,revision,contract,created_at) VALUES(?,?,?,?)").run(f.command.taskId, f.command.revision, JSON.stringify({ task: f.command.taskId, workflow: "workflow", room: f.command.roomId, revision: f.command.revision, objective: "o", scope: "s", constraints: "c", dependencies: [], artifacts: [], acceptance: "a", completion: "d", capabilities: [], retryLimit: 0, author: "a", source: "t" }), new Date().toISOString());
        } finally { contractDb.close(); }
        // Real OMP order: agent_start, then the user's assignment message_start, then the assistant reply.
        handlers.get("agent_start")?.();
        const delivered = input.mock.calls[0]![0] as string;
        observedMessage = { role: "user", attribution: "agent", content: [{ type: "text", text: delivered }] };
        handlers.get("message_start")!();
        usageMessage = { role: "assistant", content: [{ type: "text", text: ackText }] };
        handlers.get("message_end")!();
        await vi.waitFor(() => expect(f.journal.workflow.hasAcknowledgment(f.command.taskId, f.command.revision, `worker:${id}`)).toBe(true));
        usageMessage = { role: "assistant", responseId: "native-response-1", usage: { input: 4, output: 9, reasoningTokens: 3 }, content: [{ type: "text", text: "must not be sent" }] };
        expect(handlers.has("message_end")).toBe(true);
        handlers.get("message_end")!();
        await nextTick();
        await vi.waitFor(() => { if (bridgeError) throw bridgeError; expect(f.journal.usage.rebuild().total.samples).toBe(1); });
        handlers.get("message_end")!();
        await nextTick();
        expect(f.journal.usage.rebuild().total).toMatchObject({ samples: 1, counters: { input: 4, output: 9, reasoning: 3 } });
        expect(f.journal.usage.rebuild().total.gaps).toContain("omp:native-message-id-unverified");
        usageMessage = { role: "assistant", usage: { input: "unsupported", output: 2 } };
        handlers.get("message_end")!();
        await vi.waitFor(() => expect(f.journal.usage.rebuild().total.gaps).toContain("omp:unnormalized-message-usage"));
        expect(f.journal.usage.rebuild().total.samples).toBe(1);
        const frame = Buffer.from(writes.mock.calls[0]![0] as Uint8Array);
        expect(JSON.parse(frame.toString())).toMatchObject({
          type: "native_dispatch", payload: { attemptId: `KZ-OMP-${f.command.id}`, text: "synthetic task" },
        });
        expect(f.journal.commands.state(f.command.id)?.delivery).toBe("acknowledged");
        const checkDb = new DatabaseSync(f.paths.db);
        try {
          const prepared = checkDb.prepare("SELECT json_extract(contract,'$[14]') AS payload_hash FROM command_records WHERE command_id=?").get(f.command.id)!;
          const attempts = checkDb.prepare("SELECT payload_hash FROM command_attempts WHERE command_id=?").all(f.command.id);
          expect(prepared.payload_hash).toBe(createHash("sha256").update(frame).digest("hex"));
          expect(attempts).toEqual([{ payload_hash: prepared.payload_hash }]);
          expect(checkDb.prepare("SELECT count(*) AS n FROM commands WHERE room_id=? AND idempotency_key=?").get(f.command.roomId, f.command.idempotencyKey)?.n).toBe(1);
        } finally { checkDb.close(); }
        handlers.get("message_start")?.();
        expect(f.journal.commands.state(f.command.id)?.delivery).toBe("acknowledged");
        observedMessage = { role: "user", attribution: "user", content: [{ type: "text", text: "synthetic task" }] };
        handlers.get("message_start")!();
        observedMessage = { role: "user", attribution: "agent", content: [{ type: "text", text: "unrelated task" }] };
        handlers.get("message_start")!();
        expect(f.journal.commands.state(f.command.id)?.delivery).toBe("acknowledged");
        observedMessage = { role: "user", attribution: "agent", content: [{ type: "text", text: "synthetic task" }] };
        handlers.get("message_start")!();
        expect(f.journal.commands.state(f.command.id)?.delivery).toBe("acknowledged");
        handlers.get("agent_end")!();
        expect(f.journal.commands.state(f.command.id)?.execution).toBe("unknown");
        const tool = (phase: "start" | "end", toolCallId: string, extra: object = {}) => {
          toolEvent = { toolCallId, toolName: "read", ...extra };
          handlers.get(`tool_execution_${phase}`)!();
        };
        const provenance = () => f.journal.executionProvenance.project(f.command.taskId);
        tool("start", "before-accept");
        tool("end", "before-accept");
        expect(provenance().exposures.map((e) => e.level)).toEqual(["available"]);
        const deliveredText = input.mock.calls[0]?.[0] as string;
        expect(deliveredText).toMatch(/^synthetic task\n\n\[kz-suv delivery [0-9a-f-]{36}\]$/);
        // Real OMP order: agent_start, user message_start, assistant message_end, agent_end.
        handlers.get("agent_start")?.();
        observedMessage = { role: "user", attribution: "agent", content: [{ type: "text", text: deliveredText }] };
        handlers.get("message_start")!();
        expect(() =>
          bridge!.dispatch(f.fence!, f.command, "synthetic task"),
        ).toThrow(/not eligible/);
        await vi.waitFor(() =>
          expect(f.journal.commands.state(f.command.id)).toEqual({
            delivery: "acknowledged",
            execution: "unknown",
          }),
        );
        expect(provenance().exposures).toMatchObject([{ instruction: pin.subject, level: "available", execution: `KZ-OMP-${f.command.id}` }]);
        currentSessionId = "other-session";
        handlers.get("agent_end")!();
        expect(f.journal.commands.state(f.command.id)?.execution).toBe("unknown");
        currentSessionId = id;
        const priced = { role: "assistant", provider: "kz", model: "room-peer", timestamp: 1798095561433 };
        usageMessage = { ...priced, usage: { input: 11, output: 4, cost: { input: 0.002, total: 0.0022868999999999997 } } };
        handlers.get("message_end")!();
        await vi.waitFor(() => expect(f.journal.usage.rebuild().total.samples).toBe(2));
        expect(f.journal.usage.rebuild().tasks[f.command.taskId]?.counters).toMatchObject({ input: 11, output: 4 });
        // Parallel calls finish out of order; a reused provider ID is still a separate call.
        tool("start", "a", { args: { path: "secret-argument" } });
        tool("start", "b");
        tool("end", "b", { isError: true, result: "secret-result" });
        tool("end", "a", { isError: false });
        tool("start", "a");
        tool("end", "a", { isError: false });
        await vi.waitFor(() => { if (bridgeError) throw bridgeError; expect(provenance().attempts).toHaveLength(3); });
        expect(provenance().attempts.map((a) => [a.nativeCorrelation, a.outcome])).toEqual([["b", "failure"], ["a", "success"], ["a", "success"]]);
        expect(f.journal.webSnapshot().details.acknowledgments).toEqual([expect.objectContaining({ task_id: f.command.taskId, actor: `worker:${id}`, evidence: expect.stringContaining(ackText) })]);
        expect(provenance().exposures).toHaveLength(1);
        const read = (toolCallId: string, path: string, text: string, isError = false, toolName = "read") => {
          tool("start", toolCallId, { toolName, args: { path } });
          tool("end", toolCallId, { toolName, isError, result: { content: [{ type: "text", text }] } });
        };
        read("whole", `${guide}:raw`, guideText);
        read("excerpt", `${guide}:1-1`, "# Guide");
        read("failed", guide, guideText, true);
        read("sibling", `${guide}.bak`, guideText);
        read("not-read", guide, guideText, false, "write");
        writeFileSync(guide, "changed after pinning");
        read("drifted", guide, "changed after pinning");
        tool("start", "unfinished", { args: { path: guide } });
        await vi.waitFor(() => { if (bridgeError) throw bridgeError; expect(provenance().attempts).toHaveLength(9); });
        const loads = provenance().exposures.filter((e) => e.level === "loaded");
        expect(loads.map((e) => [String(e.subject).split(":").at(-2), e.instruction, e.coverage])).toEqual([
          ["whole", pin.subject, "observed"], ["excerpt", pin.subject, "partial"],
        ]);
        expect(provenance().calls[0]).toMatchObject({ tool: "read", task: f.command.taskId, execution: `KZ-OMP-${f.command.id}`, coverage: "observed" });
        expect(JSON.stringify(f.journal.snapshot(binding.aggregateId)) + JSON.stringify(provenance())).not.toContain("secret-");
        // A paused run is not a turn end; usage after it resumes still belongs to the task.
        endEvent = { willContinue: true };
        handlers.get("agent_end")!();
        endEvent = {};
        handlers.get("agent_start")?.();
        expect(f.journal.usage.rebuild().tasks[f.command.taskId]).toMatchObject({ estimate: { USD: 2287 }, billed: {} });
        expect(f.journal.usage.rebuild().tasks[f.command.taskId]?.gaps).not.toContain("missing:cost");
        // Zero is ambiguous (free or no known price), so it must stay a gap.
        usageMessage = { ...priced, usage: { input: 5, output: 2, cost: { total: 0 } } };
        handlers.get("message_end")!();
        await vi.waitFor(() => expect(f.journal.usage.rebuild().total.samples).toBe(3));
        expect(f.journal.usage.rebuild().tasks[f.command.taskId]?.counters).toMatchObject({ input: 16, output: 6 });
        expect(f.journal.commands.state(f.command.id)?.execution).toBe("unknown");
        // Other user input joining the run makes the remaining usage shared.
        observedMessage = { role: "user", attribution: "user", content: [{ type: "text", text: "typed into the pane" }] };
        handlers.get("message_start")!();
        tool("start", "shared-run");
        tool("end", "shared-run");
        usageMessage = { role: "assistant", usage: { input: 2, output: 1 } };
        handlers.get("message_end")!();
        await vi.waitFor(() => expect(f.journal.usage.rebuild().shared.samples).toBe(2));
        const usageDb = new DatabaseSync(f.paths.db);
        try {
          const samples = usageDb.prepare("SELECT record FROM usage_samples").all().map(row => JSON.parse(String(row.record)));
          expect(samples.filter(sample => sample.attribution)).toHaveLength(2);
          expect(samples.find(sample => sample.attribution)?.attribution).toMatchObject({ taskId: f.command.taskId, executionId: `KZ-OMP-${f.command.id}`, briefRevision: f.command.revision });
          expect(samples.filter(sample => sample.attribution).map(sample => sample.cost)).toEqual([
            expect.objectContaining({ kind: "estimate", amountMicros: 2287, currency: "USD", model: "kz/room-peer", effectiveAt: new Date(1798095561433).toISOString() }),
            undefined,
          ]);
          expect(f.journal.usage.rebuild().tasks[f.command.taskId]?.gaps).toContain("missing:cost");
        } finally { usageDb.close(); }
        handlers.get("agent_end")!();
        await vi.waitFor(() =>
          expect(f.journal.commands.state(f.command.id)).toEqual({
            delivery: "acknowledged",
            execution: "execution_observed",
          }),
        );
        expect(provenance().attempts).toHaveLength(10);
        expect(provenance().attempts.at(-1)).toMatchObject({ nativeCorrelation: "unfinished", outcome: "uncertain" });
        expect(provenance().exposures).toHaveLength(3);
        expect(f.journal.webSnapshot().tasks).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: f.command.taskId, state: "active" }),
        ]));
        // A later unrelated run is neither attributed nor reported as this task's turn.
        handlers.get("agent_start")?.();
        handlers.get("message_start")!();
        usageMessage = { role: "assistant", usage: { input: 7, output: 3 } };
        handlers.get("message_end")!();
        handlers.get("agent_end")!();
        await vi.waitFor(() => expect(f.journal.usage.rebuild().shared.samples).toBe(3));
        await nextTick();
        expect(f.journal.usage.rebuild().tasks[f.command.taskId]?.counters).toMatchObject({ input: 16, output: 6 });
        const progressDb = new DatabaseSync(f.paths.db);
        try {
          expect(progressDb.prepare("SELECT state FROM task_progress WHERE task_id=? AND state='turn_ended'").all(f.command.taskId)).toHaveLength(1);
        } finally { progressDb.close(); }
        handlers.get("agent_end")!();
        expect(f.journal.commands.state(f.command.id)?.execution).toBe("execution_observed");
        expect(input.mock.calls).toEqual([
          [deliveredText, { attribution: "agent" }],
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
      const deadline = setTimeout(() => child.kill("SIGKILL"), 15000);
      try {
        const bridge = new OmpBridge(
          f.journal,
          f.target,
          child.stdout,
          child.stdin,
          () => f.journal.ownership.assertDaemon(f.fence!.daemon),
          () => {},
          12000,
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
  18000,
);
