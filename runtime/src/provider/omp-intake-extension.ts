import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { defaultDataDir, resolvePaths } from "../config/paths.js";
import { LocalClient } from "../ipc/client.js";
import { OPERATOR_CREDENTIAL_FILE, readOperator } from "../ipc/gateway.js";
import type { ToolAudit } from "../persistence/execution-audit.js";
import { checkoutCandidate } from "../persistence/workspaces.js";
import { classifyToolCall, completeToolAudit, findRepoRoot, type AuditScope } from "./tool-audit.js";

type Context = {
  sessionManager: {
    getSessionId(): string;
    getCwd?(): string | undefined;
  };
  ui: { notify(message: string, level: "info" | "warn" | "error"): void };
  isIdle(): boolean;
  hasPendingMessages(): boolean;
};

type Extension = {
  registerCommand?(name: string, command: { description: string; handler(args: string, ctx: Context): Promise<void> }): void;
  sendUserMessage?(text: string, options: { attribution: "agent" }): void | Promise<void>;
  on(
    event:
      | "input"
      | "message_end"
      | "tool_execution_start"
      | "tool_execution_end"
      | "agent_start"
      | "agent_end"
      | "session_start"
      | "session_before_switch"
      | "session_switch"
      | "session_clear"
      | "session_before_branch"
      | "session_before_tree"
      | "session_shutdown",
    handler: (event: unknown, ctx: Context) => void,
  ): void;
};

type InstructionPin = { path: string; hash: string; scope: string };
type ObservedBase = {
  sessionId: string;
  epoch: string;
  sequence: number;
  observedAt: string;
};
type ObservedEvent = ObservedBase &
  (
    | {
        kind: "session";
        cwd: string;
        run?: number;
        terminalId?: string;
        pid?: number;
        instructions?: { path: string; hash: string; scope?: string }[];
      }
    | {
        kind: "tool";
        toolCallId: string;
        toolName: string;
        startedAt: string;
        endedAt: string;
        outcome: "success" | "failure" | "uncertain";
        run?: number;
        audit?: ToolAudit;
        candidate?: string;
        instruction?: {
          path: string;
          scope: string;
          hash: string;
          coverage: "observed" | "partial";
        };
      }
    | {
        kind: "usage";
        sampleId: string;
        usageSequence: number;
        run?: number;
        provider?: string;
        model?: string;
        timestamp?: number;
        responseId?: string;
        costTotal?: number;
        usage: {
          input?: number;
          output?: number;
          cacheRead?: number;
          cacheWrite?: number;
          totalTokens?: number;
          reasoningTokens?: number;
          tokensMissing?: boolean;
        };
      }
    | { kind: "turn_end"; run: number }
  );

type RunningTool = {
  toolName: string;
  startedAt: string;
  audit: ToolAudit;
  candidate?: string;
  candidateCwd?: string;
  run?: number;
  instruction?: InstructionPin;
};

type SessionState = {
  sessionId: string;
  prompt: string;
  success: boolean;
  pending: boolean;
  epoch: string;
  sequence: number;
  usageSequence: number;
  run: number;
  activeRun: number;
  admitted: boolean;
  cwd: string;
  auditScope: AuditScope;
  instructions: InstructionPin[];
  queue: ObservedEvent[];
  flushing: boolean;
  retryTimer?: NodeJS.Timeout;
  refusalNotified: boolean;
  overflowNotified: boolean;
  runningTools: Map<string, RunningTool>;
  messageOrdinal: number;
  messageIds: WeakMap<object, string>;
  seenUsage: Set<string>;
  notify?: Context["ui"]["notify"];
};

const MAX_QUEUE = 512;
const MAX_INSTRUCTIONS = 32;
const MAX_INSTRUCTION_BYTES = 2 * 1024 * 1024;
const STANDALONE_CONTEXT = ["AGENTS.md", "CLAUDE.md"] as const;
const AGENT_DIR_CONTEXT = ["AGENTS.md"] as const;

function boundedId(value: string): string {
  if (value.length <= 128) return value;
  return `${value.slice(0, 100)}:${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;
}

function sha256(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}

function canonicalPath(file: string): string {
  const resolved = path.resolve(file);
  try {
    return realpathSync(resolved);
  } catch {
    const parent = path.dirname(resolved);
    if (parent === resolved) return resolved;
    return path.join(canonicalPath(parent), path.basename(resolved));
  }
}

function opProfile(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value || value === "default") return undefined;
  if (value === "." || value === ".." || value.endsWith(".")) return undefined;
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value)) return undefined;
  if (/^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?$/i.test(value))
    return undefined;
  return value;
}

/**
 * OMP config roots (mirrors packages/coding-agent config profile/agentDir resolution):
 * - config root = <home>/(PI_CONFIG_DIR || ".omp"), with profiles/<profile> when
 *   OMP_PROFILE (or PI_PROFILE) selects a non-default profile;
 * - agentDir = PI_CODING_AGENT_DIR when no profile is active, else <configRoot>/agent.
 */
function opConfigPaths(home: string): {
  baseConfig: string;
  configRoot: string;
  agentDir: string;
  dataRoot: string;
} {
  const configName = process.env.PI_CONFIG_DIR || ".omp";
  const baseConfig = path.join(home, configName);
  const profile = opProfile(
    process.env.OMP_PROFILE !== undefined
      ? process.env.OMP_PROFILE
      : process.env.PI_PROFILE,
  );
  const configRoot = profile
    ? path.join(baseConfig, "profiles", profile)
    : baseConfig;
  const defaultAgentDir = path.join(configRoot, "agent");
  const override = process.env.PI_CODING_AGENT_DIR;
  const agentDir = profile
    ? defaultAgentDir
    : override
      ? path.resolve(override)
      : defaultAgentDir;
  let dataRoot = configRoot;
  if (canonicalPath(agentDir) === canonicalPath(defaultAgentDir)) {
    const xdg = process.env.XDG_DATA_HOME;
    if (xdg) {
      const candidate = profile
        ? path.join(xdg, "omp", "profiles", profile)
        : path.join(xdg, "omp");
      if (existsSync(candidate)) dataRoot = candidate;
    }
  }
  return { baseConfig, configRoot, agentDir, dataRoot };
}

/**
 * OMP only treats a `.omp` directory as a project config directory when it is
 * non-empty (`gf` uses readdir length). Empty directories are not loaded.
 */
function nonEmptyDirectory(directory: string): boolean {
  try {
    return readdirSync(directory).length > 0;
  } catch {
    return false;
  }
}

function hasProjectOmpAgentLayout(
  directory: string,
  agentDir: string,
): boolean {
  const candidate = path.join(directory, ".omp", "agent");
  try {
    if (!statSync(candidate).isDirectory()) return false;
    return canonicalPath(candidate) !== canonicalPath(agentDir);
  } catch {
    return false;
  }
}

function nearestProjectOmpDir(
  cwd: string,
  repoRoot: string | undefined,
  home: string,
  paths: { baseConfig: string; configRoot: string; agentDir: string; dataRoot: string },
): string | undefined {
  // OMP's project `.omp` walk stops at realpath-normalized home/tmp roots.
  const blocked = new Set(
    [home, homedir(), tmpdir(), "/tmp", "/var/tmp"].map((value) =>
      canonicalPath(value),
    ),
  );
  const repoCanonical = repoRoot ? canonicalPath(repoRoot) : undefined;
  const homeCanonical = canonicalPath(home);
  const globalOmpDirs = new Set(
    [paths.baseConfig, paths.dataRoot].map((value) => canonicalPath(value)),
  );
  let directory = path.resolve(cwd);
  while (true) {
    const canonical = canonicalPath(directory);
    if (blocked.has(canonical)) return undefined;
    const isGlobal =
      canonical === homeCanonical ||
      globalOmpDirs.has(canonicalPath(path.join(directory, ".omp")));
    const looksLikeAgentHome =
      !repoCanonical &&
      hasProjectOmpAgentLayout(directory, paths.agentDir);
    if (!isGlobal && !looksLikeAgentHome) {
      const projectOmp = path.join(directory, ".omp");
      if (nonEmptyDirectory(projectOmp)) return projectOmp;
    }
    if (repoCanonical && canonical === repoCanonical) return undefined;
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

/**
 * OMP loads project context files (AGENTS.md / CLAUDE.md and project/user variants)
 * during session startup. Discovery records only existing non-empty regular files
 * and their hashes; it does not claim OMP loaded them into the model context.
 *
 * Mirrors OMP 19.8.6 discovery:
 * - standalone AGENTS.md / CLAUDE.md walk from cwd to a boundary. When both cwd and
 *   the repository root are under home (and repo != home), OMP walks up to home
 *   but skips home itself; otherwise it stops at repoRoot, home (when cwd is under
 *   home), or the filesystem root. Hidden directories are skipped except cwd/repoRoot;
 * - .agent/ and .agents/ walk from cwd to repoRoot/home plus user home;
 * - .omp/AGENTS.md is read from the resolved user agent directory and the nearest
 *   non-empty, non-global project .omp directory;
 * - .claude/CLAUDE.md is read from the working directory only.
 */
function discoverContextFiles(cwd: string): InstructionPin[] {
  const found: InstructionPin[] = [];
  const seen = new Set<string>();
  const add = (file: string, scope: string) => {
    if (found.length >= MAX_INSTRUCTIONS) return;
    if (file.length > 2048 || scope.length > 2048) return;
    try {
      const stat = statSync(file);
      if (!stat.isFile() || stat.size > MAX_INSTRUCTION_BYTES) return;
      const canonical = realpathSync(file);
      if (canonical.length > 2048 || seen.has(canonical)) return;
      const content = readFileSync(canonical);
      if (content.length === 0) return;
      seen.add(canonical);
      found.push({ path: canonical, hash: sha256(content), scope });
    } catch {
      // Missing or unreadable candidate is not evidence of an instruction source.
    }
  };
  const resolvedCwd = path.resolve(cwd);
  const home = canonicalPath(
    path.resolve(process.env.HOME || homedir()),
  );
  const cwdCanonical = canonicalPath(resolvedCwd);
  const repoRootRaw = findRepoRoot(resolvedCwd);
  const repoRoot = repoRootRaw ? canonicalPath(repoRootRaw) : undefined;
  const paths = opConfigPaths(home);

  // Standalone AGENTS.md / CLAUDE.md project walk (OMP TU).
  const cwdInsideHome = isInside(home, cwdCanonical);
  const repoIsHome = repoRoot !== undefined && repoRoot === home;
  const repoInsideHome =
    repoRoot !== undefined && isInside(home, repoRoot);
  const repoUnderHome =
    cwdInsideHome && repoInsideHome && !repoIsHome;
  const standaloneBoundary = repoUnderHome
    ? home
    : (repoRoot ?? (cwdInsideHome ? home : path.parse(cwdCanonical).root));
  const includeStandaloneBoundary =
    repoRoot === undefined
      ? cwdInsideHome
      : standaloneBoundary !== home || repoIsHome;
  const excludeHomeBoundary = repoUnderHome;
  const hiddenExempt = repoRoot ?? cwdCanonical;
  let directory = resolvedCwd;
  while (true) {
    const canonical = canonicalPath(directory);
    const atBoundary = canonical === standaloneBoundary;
    const skipHome = excludeHomeBoundary && canonical === home;
    const hidden =
      path.basename(directory).startsWith(".") && canonical !== hiddenExempt;
    if (!(skipHome || hidden || (atBoundary && !includeStandaloneBoundary))) {
      for (const name of STANDALONE_CONTEXT)
        add(path.join(directory, name), directory);
    }
    if (atBoundary) break;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }

  // .agent/ and .agents/ project walk plus user home (OMP Ale/kle).
  const agentWalkBoundary = repoRoot ?? home;
  directory = resolvedCwd;
  while (true) {
    const canonical = canonicalPath(directory);
    if (canonical !== home) {
      for (const name of AGENT_DIR_CONTEXT) {
        add(path.join(directory, ".agent", name), directory);
        add(path.join(directory, ".agents", name), directory);
      }
    }
    if (canonical === agentWalkBoundary) break;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  for (const name of AGENT_DIR_CONTEXT) {
    add(path.join(home, ".agent", name), home);
    add(path.join(home, ".agents", name), home);
  }

  // User-level .omp/AGENTS.md and nearest project .omp/AGENTS.md (OMP LO/mf).
  add(path.join(paths.agentDir, "AGENTS.md"), paths.agentDir);
  const projectOmp = nearestProjectOmpDir(
    resolvedCwd,
    repoRoot,
    home,
    paths,
  );
  if (projectOmp) {
    add(path.join(projectOmp, "AGENTS.md"), projectOmp);
  }

  // Claude Code project instruction file in the working directory (OMP A_).
  add(path.join(resolvedCwd, ".claude", "CLAUDE.md"), path.join(resolvedCwd, ".claude"));
  return found;
}

/** Whether a read result delivered the pinned file whole; undefined when the file no longer matches its pin. */
function loadedCoverage(
  pin: InstructionPin,
  result: unknown,
): "observed" | "partial" | undefined {
  let bytes: Buffer;
  try {
    bytes = readFileSync(pin.path);
  } catch {
    return undefined;
  }
  if (sha256(bytes) !== pin.hash) return undefined;
  const content = (result as { content?: unknown } | undefined)?.content;
  const whole = bytes.toString("utf8").trimEnd();
  return Array.isArray(content) &&
    content.some(
      (block: { text?: unknown }) =>
        typeof block?.text === "string" && block.text.includes(whole),
    )
    ? "observed"
    : "partial";
}

function numberField(
  value: unknown,
  kind: "nonnegative" | "positive" = "nonnegative",
): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return undefined;
  if (kind === "positive" ? value <= 0 : value < 0) return undefined;
  return value;
}

function textField(value: unknown, max = 256): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function connectionConfig():
  | { socketPath: string; token: string }
  | undefined {
  try {
    const socketPath =
      process.env.KZ_SUV_SOCKET ??
      resolvePaths(process.env.KZ_SUV_DATA_DIR ?? defaultDataDir()).socket;
    const operator = readOperator(
      path.join(path.dirname(socketPath), OPERATOR_CREDENTIAL_FILE),
    );
    return operator ? { socketPath, token: operator.token } : undefined;
  } catch {
    return undefined;
  }
}

function sendIntake(
  sessionId: string,
  prompt: string,
  ctx: Context,
): Promise<string | undefined> {
  const connection = connectionConfig();
  if (!connection) return Promise.resolve(undefined);
  const { socketPath, token } = connection;
  let correlation: string | undefined;
  const result = Promise.withResolvers<string | undefined>();
  const client = new LocalClient(
    socketPath,
    `omp-intake-${randomUUID().slice(0, 8)}`,
    (msg) => {
      if (msg.correlationId !== correlation) return;
      if (msg.family === "error") result.resolve(undefined);
      if (msg.family === "command.result") {
        const payload = msg.payload;
        if (
          payload &&
          typeof payload === "object" &&
          "taskId" in payload &&
          typeof payload.taskId === "string"
        ) {
          ctx.ui.notify(`Dashboard intake recorded: ${payload.taskId}`, "info");
          result.resolve(payload.taskId);
        } else result.resolve(undefined);
      }
    },
  );
  try {
    const opened = client.open({ operatorToken: token }).then(async () => {
        correlation = client.send("task.intake", {
          sessionId,
          prompt,
          ...(process.env.HC_TERMINAL_ID &&
          process.env.HC_TERMINAL_ID.length <= 128
            ? { terminalId: process.env.HC_TERMINAL_ID }
            : {}),
        });
      const timeout = Promise.withResolvers<undefined>();
      const timer = setTimeout(() => timeout.resolve(undefined), 5000);
      try {
        return await Promise.race([result.promise, timeout.promise]);
      } finally {
        clearTimeout(timer);
      }
    });
    return opened.catch(() => undefined).finally(() => client.close());
  } catch {
    client.close();
    return Promise.resolve(undefined);
  }
}

type ObserveResponse =
  | { ok: true }
  | { ok: false; retryable: boolean; code?: string; message?: string };

async function continuationRequest(family: "task.continue" | "task.execution.begin" | "task.continue.revoke", payload: object): Promise<Record<string, unknown>> {
  const connection = connectionConfig();
  if (!connection) throw new Error("Dashboard unavailable");
  const reply = Promise.withResolvers<Record<string, unknown> | undefined>();
  let correlation: string | undefined;
  const client = new LocalClient(connection.socketPath, `omp-continuation-${randomUUID()}`, (msg) => {
    if (msg.correlationId !== correlation) return;
    if (msg.family === "command.result" || msg.family === "error")
      reply.resolve(msg.family === "command.result" ? msg.payload as Record<string, unknown> : undefined);
  });
  const timer = setTimeout(() => reply.resolve(undefined), 5000);
  try {
    await client.open({ operatorToken: connection.token });
    correlation = client.send(family, payload);
    const result = await reply.promise;
    if (!result) throw new Error("Dashboard admission refused or unavailable");
    return result;
  } finally {
    clearTimeout(timer);
    client.close();
  }
}

async function sendObservedBatch(
  events: ObservedEvent[],
  token: string,
  socketPath: string,
): Promise<{ sent: number; refused?: ObserveResponse; unavailable?: boolean }> {
  let sent = 0;
  const waiting = new Map<string, (response: ObserveResponse) => void>();
  const client = new LocalClient(
    socketPath,
    `omp-observe-${randomUUID().slice(0, 8)}`,
    (msg) => {
      if (!msg.correlationId) return;
      const resolve = waiting.get(msg.correlationId);
      if (!resolve) return;
      if (msg.family === "command.result") {
        resolve({ ok: true });
        return;
      }
      if (msg.family === "error") {
        const payload = msg.payload as { code?: unknown; message?: unknown };
        const code = typeof payload?.code === "string" ? payload.code : undefined;
        const message =
          typeof payload?.message === "string" ? payload.message : undefined;
        resolve({ ok: false, retryable: code !== "OBSERVATION_REFUSED", code, message });
      }
    },
  );
  try {
    await client.open({ operatorToken: token });
    for (const event of events) {
      const reply = Promise.withResolvers<ObserveResponse>();
      const correlation = client.send("task.observe", event);
      waiting.set(correlation, reply.resolve);
      const timer = setTimeout(
        () => reply.resolve({ ok: false, retryable: true, code: "TIMEOUT" }),
        5000,
      );
      try {
        const response = await reply.promise;
        if (response.ok) {
          sent++;
          continue;
        }
        return {
          sent,
          ...(response.retryable ? { unavailable: true } : { refused: response }),
        };
      } finally {
        clearTimeout(timer);
        waiting.delete(correlation);
      }
    }
    return { sent };
  } catch {
    return { sent, unavailable: true };
  } finally {
    client.close();
  }
}

export default function activate(pi: Extension): void {
  const states = new Map<string, SessionState>();

  const contextState = (ctx: Context | undefined): SessionState | undefined => {
    const sessionId = ctx?.sessionManager?.getSessionId?.();
    if (!sessionId) return undefined;
    return states.get(sessionId);
  };

  const enqueue = (
    state: SessionState,
    event:
      | Omit<Extract<ObservedEvent, { kind: "session" }>, keyof ObservedBase>
      | Omit<Extract<ObservedEvent, { kind: "tool" }>, keyof ObservedBase>
      | Omit<Extract<ObservedEvent, { kind: "usage" }>, keyof ObservedBase>
      | Omit<Extract<ObservedEvent, { kind: "turn_end" }>, keyof ObservedBase>,
  ) => {
    if (state.queue.length >= MAX_QUEUE) {
      const index = state.queue.findIndex((item) => item.kind !== "session");
      if (index >= 0) state.queue.splice(index, 1);
      else return;
      if (!state.overflowNotified) {
        state.overflowNotified = true;
        try {
          state.notify?.(
            "Dashboard observed telemetry queue full; evidence coverage is incomplete",
            "warn",
          );
        } catch {
          // UI notification must never interrupt the agent session.
        }
      }
    }
    state.queue.push({
      ...event,
      sessionId: state.sessionId,
      epoch: state.epoch,
      sequence: ++state.sequence,
      observedAt: new Date().toISOString(),
    } as ObservedEvent);
    scheduleFlush(state);
  };

  const scheduleRetry = (state: SessionState) => {
    if (state.retryTimer || !state.success || !state.queue.length) return;
    const timer = setTimeout(() => {
      state.retryTimer = undefined;
      scheduleFlush(state);
    }, 2000);
    timer.unref?.();
    state.retryTimer = timer;
  };

  const flush = async (state: SessionState): Promise<boolean> => {
    while (state.success && state.queue.length) {
      const connection = connectionConfig();
      if (!connection) return true;
      const batch = state.queue.slice();
      const result = await sendObservedBatch(
        batch,
        connection.token,
        connection.socketPath,
      );
      if (result.sent > 0) {
        for (const item of batch.slice(0, result.sent)) {
          const index = state.queue.indexOf(item);
          if (index >= 0) state.queue.splice(index, 1);
        }
      }
      if (result.refused) {
        // Refused event is malformed or no longer attributable; drop it instead of blocking the queue.
        const refused = batch[result.sent];
        if (refused) {
          const index = state.queue.indexOf(refused);
          if (index >= 0) state.queue.splice(index, 1);
        }
        if (!state.refusalNotified) {
          state.refusalNotified = true;
          try {
            state.notify?.(
              "Dashboard observed telemetry refused; evidence coverage is incomplete",
              "warn",
            );
          } catch {
            // UI notification must never interrupt the agent session.
          }
        }
        continue;
      }
      if (result.unavailable) return state.queue.length > 0;
      if (result.sent === 0) return state.queue.length > 0;
    }
    return false;
  };

  const scheduleFlush = (state?: SessionState) => {
    if (!state || !state.success || state.flushing || !state.queue.length)
      return;
    if (state.retryTimer) {
      clearTimeout(state.retryTimer);
      state.retryTimer = undefined;
    }
    state.flushing = true;
    void flush(state)
      .then((retry) => {
        if (retry) scheduleRetry(state);
      })
      .catch(() => scheduleRetry(state))
      .finally(() => {
        state.flushing = false;
        if (!state.retryTimer && state.success && state.queue.length)
          scheduleFlush(state);
      });
  };

  const currentSessionState = (ctx: Context | undefined) => {
    const state = contextState(ctx);
    if (state && ctx) state.notify = ctx.ui.notify.bind(ctx.ui);
    return state;
  };

  const createState = (sessionId: string, text: string, ctx: Context, epoch = randomUUID(), admitted = false): SessionState => {
      const cwd = path.resolve(
        ctx.sessionManager.getCwd?.() ?? process.cwd(),
      );
      const instructions = discoverContextFiles(cwd);
      const state: SessionState = {
        sessionId,
        prompt: text,
        success: admitted,
        pending: false,
        epoch,
        admitted,
        sequence: 0,
        usageSequence: 0,
        run: 0,
        activeRun: 0,
        cwd,
        auditScope: { cwd, repoRoot: findRepoRoot(cwd), salt: randomBytes(32) },
        instructions,
        queue: [],
        flushing: false,
        refusalNotified: false,
        overflowNotified: false,
        runningTools: new Map(),
        messageOrdinal: 0,
        messageIds: new WeakMap(),
        seenUsage: new Set(),
        notify: ctx.ui.notify.bind(ctx.ui),
      };
      states.set(sessionId, state);
      enqueue(state, {
        kind: "session",
        cwd,
        ...(admitted ? { run: 1 } : {}),
        ...(process.env.HC_TERMINAL_ID &&
        process.env.HC_TERMINAL_ID.length <= 128
          ? { terminalId: process.env.HC_TERMINAL_ID }
          : {}),
        pid: process.pid,
        ...(instructions.length
          ? {
              instructions: instructions.map(({ path: file, hash, scope }) => ({
                path: file,
                hash,
                scope,
              })),
            }
          : {}),
      });
      return state;
  };

  const admitting = new Set<string>();
  pi.registerCommand?.("kz-suv-continue", {
    description: "Run one audited OMP turn. JSON: taskId, revision, evidence, prompt; for resume also sourceSession, sourceEpoch.",
    async handler(args, ctx) {
      const sessionId = ctx.sessionManager.getSessionId();
      if (process.env.KZ16_NATIVE_SOCKET || !pi.sendUserMessage || !sessionId || !ctx.isIdle() || ctx.hasPendingMessages() || admitting.has(sessionId)) return;
      const existing = states.get(sessionId);
      if (existing && (existing.queue.length || existing.activeRun || existing.pending || existing.flushing)) {
        ctx.ui.notify("Wait for pending OMP telemetry before starting an audited turn", "warn");
        return;
      }
      admitting.add(sessionId);
      let linkId: string | undefined;
      try {
        const { taskId, revision, evidence, prompt, sourceSession, sourceEpoch } = JSON.parse(args);
        if (typeof prompt !== "string" || !prompt.trim() || (sourceSession === undefined) !== (sourceEpoch === undefined))
          throw new Error("Invalid continuation input");
        const epoch = randomUUID();
        if (!sourceEpoch && !existing?.epoch) throw new Error("Observed source session required");
        const link = await continuationRequest("task.continue", {
          taskId, revision, evidence, targetSession: sessionId, targetEpoch: epoch,
          sourceSession: sourceSession ?? sessionId, sourceEpoch: sourceEpoch ?? existing?.epoch,
        });
        if (typeof link.linkId !== "string") throw new Error("Invalid admission reply");
        linkId = link.linkId;
        await continuationRequest("task.execution.begin", { sessionId, epoch, run: 1, linkId });
        if (ctx.sessionManager.getSessionId() !== sessionId || !ctx.isIdle() || ctx.hasPendingMessages())
          throw new Error("OMP session changed during admission");
        createState(sessionId, "", ctx, epoch, true);
        ctx.ui.notify(`Dashboard execution admitted: ${sessionId} / ${epoch} / ${linkId}`, "info");
        linkId = undefined; // From this point delivery can be uncertain; keep the binding.
        await pi.sendUserMessage(prompt, { attribution: "agent" });
      } catch {
        if (linkId) await continuationRequest("task.continue.revoke", { linkId }).catch(() => {});
        ctx.ui.notify("Audited OMP continuation failed; check Dashboard admission before retrying", "warn");
      } finally {
        admitting.delete(sessionId);
      }
    },
  });

  pi.on("input", (event, ctx) => {
    if (process.env.KZ16_NATIVE_SOCKET) return;
    if (!event || typeof event !== "object" || !("source" in event) ||
      (event.source !== "interactive" && event.source !== "rpc") || !("text" in event) || typeof event.text !== "string") return;
    const sessionId = ctx.sessionManager.getSessionId();
    const text = event.text.trim();
    if (!sessionId || !text || admitting.has(sessionId)) return;
    const existing = states.get(sessionId);
    if (existing?.admitted) return;
    const state = existing ?? createState(sessionId, text, ctx);
    if (state.success || state.pending) return;
    state.pending = true;
    const pendingState = state;
    void sendIntake(sessionId, state.prompt, ctx).then((taskId) => {
      pendingState.pending = false;
      if (taskId) {
        pendingState.success = true;
        scheduleFlush(pendingState);
      } else {
        ctx.ui.notify(
          "Dashboard intake unavailable; will retry on next input",
          "warn",
        );
      }
    });
  });

  pi.on("agent_start", (_event, ctx) => {
    const state = currentSessionState(ctx);
    if (!state || (state.admitted && state.run > 0)) return;
    state.run++;
    state.activeRun = state.run;
  });

  pi.on("agent_end", (event, ctx) => {
    const state = currentSessionState(ctx);
    if (!state) return;
    // OMP reports a pause (retry, pending async work) as an agent_end that will continue.
    if (
      event &&
      typeof event === "object" &&
      "willContinue" in event &&
      event.willContinue === true
    )
      return;
    const endedAt = new Date().toISOString();
    for (const [toolCallId, running] of state.runningTools) {
      enqueue(state, {
        kind: "tool",
        toolCallId,
        toolName: running.toolName,
        startedAt: running.startedAt,
        endedAt,
        outcome: "uncertain",
        audit: running.audit,
        ...(running.run ? { run: running.run } : {}),
      });
    }
    state.runningTools.clear();
    if (state.activeRun > 0) {
      enqueue(state, { kind: "turn_end", run: state.activeRun });
      state.activeRun = 0;
    }
  });

  pi.on("tool_execution_start", (event, ctx) => {
    const state = currentSessionState(ctx);
    if (!state || (state.admitted && !state.activeRun) || !event || typeof event !== "object") return;
    const { toolCallId, toolName, args } = event as {
      toolCallId?: unknown;
      toolName?: unknown;
      args?: { path?: unknown };
    };
    if (typeof toolCallId !== "string" || typeof toolName !== "string") return;
    const target =
      toolName === "read" && typeof args?.path === "string"
        ? (() => {
            const resolved = path.resolve(state.cwd, args.path);
            try {
              return realpathSync(resolved);
            } catch {
              return resolved;
            }
          })()
        : undefined;
    const known = target
      ? state.instructions.find(({ path: file }) => target === file || target.startsWith(`${file}:`))
      : undefined;
    let pin: InstructionPin | undefined;
    if (known) {
      try {
        if (statSync(known.path).size <= MAX_INSTRUCTION_BYTES) {
          const bytes = readFileSync(known.path);
          if (bytes.length) pin = { ...known, hash: sha256(bytes) };
        }
      } catch { /* No stable read pin for this call. */ }
    }
    const audit = classifyToolCall(toolName, args, state.auditScope);
    let candidate: string | undefined;
    let candidateCwd: string | undefined;
    if (state.admitted && audit.effect === "none" && audit.conclusive && audit.checkScope && audit.checkScope.location !== "outside") {
      try {
        candidateCwd = path.resolve(state.cwd, audit.checkScope.path);
        candidate = checkoutCandidate(candidateCwd);
      } catch { /* An unreadable checkout cannot provide candidate evidence. */ }
    }
    state.runningTools.set(boundedId(toolCallId), {
      toolName: boundedId(toolName),
      startedAt: new Date().toISOString(),
      audit,
      ...(candidate && candidateCwd ? { candidate, candidateCwd } : {}),
      ...(state.activeRun > 0 ? { run: state.activeRun } : {}),
      ...(pin ? { instruction: pin } : {}),
    });
  });

  pi.on("tool_execution_end", (event, ctx) => {
    const state = currentSessionState(ctx);
    if (!state || !event || typeof event !== "object") return;
    const { toolCallId, isError, result } = event as {
      toolCallId?: unknown;
      isError?: unknown;
      result?: unknown;
    };
    if (typeof toolCallId !== "string") return;
    const id = boundedId(toolCallId);
    const running = state.runningTools.get(id);
    if (!running) return;
    state.runningTools.delete(id);
    const coverage =
      running.instruction && !isError
        ? loadedCoverage(running.instruction, result)
        : undefined;
    const audit = completeToolAudit(running.audit, result);
    let candidate: string | undefined;
    if (!isError && audit.exitCode === 0 && !audit.background && running.candidateCwd) {
      try {
        if (checkoutCandidate(running.candidateCwd) === running.candidate) candidate = running.candidate;
      } catch { /* Keep the tool event without candidate evidence. */ }
    }
    enqueue(state, {
      kind: "tool",
      toolCallId: id,
      toolName: running.toolName,
      startedAt: running.startedAt,
      endedAt: new Date().toISOString(),
      outcome: isError ? "failure" : "success",
      audit,
      ...(candidate ? { candidate } : {}),
      ...(running.run ? { run: running.run } : {}),
      ...(running.instruction && coverage
        ? {
            instruction: {
              path: running.instruction.path,
              scope: running.instruction.scope,
              hash: running.instruction.hash,
              coverage,
            },
          }
        : {}),
    });
  });

  pi.on("message_end", (event, ctx) => {
    const state = currentSessionState(ctx);
    if (!state || !event || typeof event !== "object") return;
    const wrapper = event as { message?: unknown; messageId?: unknown };
    const message = wrapper.message;
    if (
      !message ||
      typeof message !== "object" ||
      !("role" in message) ||
      message.role !== "assistant"
    )
      return;
    if (
      !("usage" in message) ||
      !message.usage ||
      typeof message.usage !== "object"
    )
      return;
    const record = message as Record<string, unknown>;
    let messageId =
      typeof wrapper.messageId === "string" && wrapper.messageId
        ? wrapper.messageId
        : state.messageIds.get(message);
    if (!messageId) {
      messageId = `event:${++state.messageOrdinal}`;
      state.messageIds.set(message, messageId);
    }
    if (state.seenUsage.has(messageId)) return;
    state.seenUsage.add(messageId);
    const usage = record.usage as Record<string, unknown>;
    const tokensMissing =
      typeof usage.tokensMissing === "boolean"
        ? usage.tokensMissing
        : undefined;
    const cost = usage.cost;
    const costTotal =
      cost &&
      typeof cost === "object" &&
      "total" in cost &&
      typeof cost.total === "number" &&
      Number.isFinite(cost.total) &&
      cost.total > 0 &&
      cost.total <= 1e9
        ? cost.total
        : undefined;
    const timestamp = numberField(record.timestamp, "positive");
    const provider = textField(record.provider);
    const model = textField(record.model);
    const responseId = textField(record.responseId);
    const usageSequence = state.usageSequence++;
    enqueue(state, {
      kind: "usage",
      sampleId: `u${usageSequence}`,
      usageSequence,
      ...(state.activeRun > 0 ? { run: state.activeRun } : {}),
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(timestamp && timestamp <= 8.64e15 ? { timestamp } : {}),
      ...(responseId ? { responseId } : {}),
      ...(costTotal !== undefined ? { costTotal } : {}),
      usage: {
        ...(numberField(usage.input) !== undefined
          ? { input: numberField(usage.input)! }
          : {}),
        ...(numberField(usage.output) !== undefined
          ? { output: numberField(usage.output)! }
          : {}),
        ...(numberField(usage.cacheRead) !== undefined
          ? { cacheRead: numberField(usage.cacheRead)! }
          : {}),
        ...(numberField(usage.cacheWrite) !== undefined
          ? { cacheWrite: numberField(usage.cacheWrite)! }
          : {}),
        ...(numberField(usage.totalTokens) !== undefined
          ? { totalTokens: numberField(usage.totalTokens)! }
          : {}),
        ...(numberField(usage.reasoningTokens) !== undefined
          ? { reasoningTokens: numberField(usage.reasoningTokens)! }
          : {}),
        ...(tokensMissing !== undefined ? { tokensMissing } : {}),
      },
    });
  });

  pi.on("session_start", (_event, ctx) => {
    const state = currentSessionState(ctx);
    if (state) scheduleFlush(state);
  });

  pi.on("session_switch", (_event, ctx) => {
    const state = currentSessionState(ctx);
    if (state) scheduleFlush(state);
  });

  for (const name of ["session_shutdown"] as const) {
    pi.on(name, (_event, ctx) => {
      const state = contextState(ctx);
      if (state?.retryTimer) {
        clearTimeout(state.retryTimer);
        state.retryTimer = undefined;
      }
    });
  }

  // Keep each session's first prompt through clear, switch and resume.
  // The journal resolves observed telemetry by session hash and deduplicates event IDs.
}
