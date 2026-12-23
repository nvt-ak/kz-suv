import { randomUUID } from "node:crypto";
import { defaultDataDir, resolvePaths } from "../config/paths.js";
import { LocalClient } from "../ipc/client.js";
import { OPERATOR_CREDENTIAL_FILE, readOperator } from "../ipc/gateway.js";
import path from "node:path";

type Context = {
  sessionManager: { getSessionId(): string };
  ui: { notify(message: string, level: "info" | "warn" | "error"): void };
  isIdle(): boolean;
  hasPendingMessages(): boolean;
};

type Extension = {
  on(
    event:
      | "input"
      | "message_end"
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

export default function activate(pi: Extension): void {
  const stateMap = new Map<string, { prompt: string; success: boolean; pending: boolean }>();

  pi.on("input", (event, ctx) => {
    if (process.env.KZ16_NATIVE_SOCKET) return;
    if (!event || typeof event !== "object" || !("source" in event) ||
        (event.source !== "interactive" && event.source !== "rpc") ||
        !("text" in event) || typeof event.text !== "string") return;
    const sessionId = ctx.sessionManager.getSessionId();
    const text = event.text.trim();
    if (!sessionId || !text) return;
    let entry = stateMap.get(sessionId);
    if (!entry) {
      entry = { prompt: text, success: false, pending: false };
      stateMap.set(sessionId, entry);
    }
    if (entry.success || entry.pending) return;
    entry.pending = true;
    const pending = entry;
    void sendIntake(sessionId, entry.prompt, ctx).then(success => {
      pending.success = success;
      pending.pending = false;
      if (!success) ctx.ui.notify("Dashboard intake unavailable; will retry on next input", "warn");
    });
  });

  // Keep each session's first prompt through clear, switch and resume.
  // The journal's deterministic task ID deduplicates process restarts.
}

async function sendIntake(
  sessionId: string,
  prompt: string,
  ctx: Context,
): Promise<boolean> {
  const socketPath = process.env.KZ_SUV_SOCKET ??
    resolvePaths(process.env.KZ_SUV_DATA_DIR ?? defaultDataDir()).socket;
  const operator = readOperator(path.join(path.dirname(socketPath), OPERATOR_CREDENTIAL_FILE));
  if (!operator) return false;
  let correlation: string | undefined;
  const result = Promise.withResolvers<boolean>();
  const client = new LocalClient(socketPath, `omp-intake-${randomUUID().slice(0, 8)}`, msg => {
    if (msg.correlationId !== correlation) return;
    if (msg.family === "error") result.resolve(false);
    if (msg.family === "command.result") {
      const payload = msg.payload;
      if (payload && typeof payload === "object" && "taskId" in payload && typeof payload.taskId === "string") {
        ctx.ui.notify(`Dashboard intake recorded: ${payload.taskId}`, "info");
        result.resolve(true);
      } else result.resolve(false);
    }
  });
  try {
    await client.open({ operatorToken: operator.token });
    correlation = client.send("task.intake", {
      sessionId, prompt,
      ...(process.env.HC_TERMINAL_ID ? { terminalId: process.env.HC_TERMINAL_ID } : {}),
    });
    const timeout = Promise.withResolvers<false>();
    const timer = setTimeout(() => timeout.resolve(false), 5000);
    try { return await Promise.race([result.promise, timeout.promise]); }
    finally { clearTimeout(timer); }
  } catch {
    return false;
  } finally {
    client.close();
  }
}
