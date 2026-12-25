import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { Frames } from "../ipc/protocol.js";
import type { ToolAudit } from "../persistence/execution-audit.js";
import { classifyToolCall, completeToolAudit, findRepoRoot } from "./tool-audit.js";
import {
  dispatchInstruction,
  type DispatchInstruction,
  nativeIdentity,
  nativeProof,
  ompContract,
  OMP_FRAME_BYTES,
  verifyNativeProof,
} from "./omp-native.js";

const marker = "kz-suv.omp/v1:";

type Context = {
  sessionManager: { getSessionId(): string };
  ui: { notify(message: string, level: "info"): void };
  isIdle(): boolean;
  hasPendingMessages(): boolean;
};
type Extension = {
  sendUserMessage(
    text: string,
    options: { attribution: "agent" },
  ): void | Promise<void>;
  on(
    event:
      | "message_start"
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
  registerCommand(
    name: string,
    command: {
      description: string;
      handler(args: string, ctx: Context): void;
    },
  ): void;
};

/** Whether a read result delivered the pinned file whole; undefined when the file no longer matches its pin. */
function loadedCoverage(
  pin: DispatchInstruction,
  result: unknown,
): "observed" | "partial" | undefined {
  let bytes: Buffer;
  try {
    bytes = readFileSync(pin.path);
  } catch {
    return undefined;
  }
  if (createHash("sha256").update(bytes).digest("hex") !== pin.hash)
    return undefined;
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

function native(pi: Extension, path: string, key: string): void {
  const directory = lstatSync(dirname(path));
  if (
    !isAbsolute(path) ||
    !directory.isDirectory() ||
    directory.uid !== process.getuid?.() ||
    (directory.mode & 0o777) !== 0o700 ||
    !/^[0-9a-f]{64}$/.test(key)
  )
    throw new Error(
      "OMP native channel requires an owned private directory and a launch key",
    );

  let active = true;
  let server: ReturnType<typeof createServer> | undefined;
  let owner: Socket | undefined;
  let pending:
    | {
        attemptId: string;
        text: string;
        socket: Socket;
        sessionId: string;
        acknowledge(): void;
      }
    | undefined;
  let reportUsage: ((message: unknown) => void) | undefined;
  let reportTool: ((call: object) => void) | undefined;
  let reportTurnEnd: ((attemptId: string) => void) | undefined;
  let instructions: DispatchInstruction[] = [];
  const runningTools = new Map<
    string,
    {
      call: { attemptId: string; toolName: string; startedAt: string; audit: ToolAudit };
      pin?: DispatchInstruction;
    }
  >();
  const cwd = process.cwd();
  const auditScope = { cwd, repoRoot: findRepoRoot(cwd), salt: randomBytes(32) };
  let runningAttempt: string | undefined;
  /** The first assistant text of the attempt; sent once as the worker's acknowledgment. */
  let assignmentAckPending: string | undefined;
  let reportAssignmentAck: ((attemptId: string, text: string) => void) | undefined;
  /** False once other user input joins the run: its usage is no longer provably the task's. */
  let attributable = false;
  let nativeSessionId: string | undefined;
  let usageOrdinal = 0;
  const messageIds = new WeakMap<object, string>();
  const sockets = new Set<Socket>();
  const invalidate = () => {
    if (!active) return;
    active = false;
    pending = undefined;
    runningAttempt = undefined;
    for (const socket of sockets) socket.destroy();
    server?.close();
  };
  for (const event of [
    "session_before_switch",
    "session_switch",
    "session_clear",
    "session_before_branch",
    "session_before_tree",
    "session_shutdown",
  ] as const)
    pi.on(event, invalidate);

  pi.on("agent_end", (event, ctx) => {
    if (
      !active ||
      ctx.sessionManager.getSessionId() !== nativeSessionId ||
      !runningAttempt
    )
      return;
    // OMP reports a pause (retry, pending async work) as an agent_end that will continue.
    if (
      event &&
      typeof event === "object" &&
      "willContinue" in event &&
      event.willContinue === true
    )
      return;
    const attemptId = runningAttempt;
    runningAttempt = undefined;
    for (const [toolCallId, { call }] of runningTools)
      reportTool?.({ ...call, toolCallId, outcome: "uncertain" });
    runningTools.clear();
    reportTurnEnd?.(attemptId);
  });

  // Arguments and results stay in OMP: they can hold secrets and file contents.
  // Only labels, relative paths, keyed hashes and exit codes are reported,
  // plus the fact that a read returned a pinned instruction.
  pi.on("tool_execution_start", (event, ctx) => {
    if (
      !active ||
      !runningAttempt ||
      !attributable ||
      ctx.sessionManager.getSessionId() !== nativeSessionId
    )
      return;
    const { toolCallId, toolName, args } = event as {
      toolCallId: string;
      toolName: string;
      args?: { path?: unknown };
    };
    const target =
      toolName === "read" && typeof args?.path === "string"
        ? resolve(args.path)
        : undefined;
    runningTools.set(toolCallId, {
      call: {
        attemptId: runningAttempt,
        toolName,
        startedAt: new Date().toISOString(),
        audit: classifyToolCall(toolName, args, auditScope),
      },
      // OMP read paths may carry a ":" selector.
      pin: instructions.find(
        ({ path }) => target === path || target?.startsWith(`${path}:`),
      ),
    });
  });

  pi.on("tool_execution_end", (event) => {
    const { toolCallId, isError, result } = event as {
      toolCallId: string;
      isError?: boolean;
      result?: unknown;
    };
    const running = runningTools.get(toolCallId);
    if (!running) return;
    runningTools.delete(toolCallId);
    const { call, pin } = running;
    const coverage = pin && !isError ? loadedCoverage(pin, result) : undefined;
    reportTool?.({
      ...call,
      toolCallId,
      endedAt: new Date().toISOString(),
      outcome: isError ? "failure" : "success",
      audit: completeToolAudit(call.audit, result),
      ...(pin && coverage
        ? { instruction: { subject: pin.subject, coverage } }
        : {}),
    });
  });

  pi.on("message_end", (event, ctx) => {
    if (ctx.sessionManager.getSessionId() !== nativeSessionId) return;
    if (!event || typeof event !== "object" || !("message" in event)) return;
    const message = event.message;
    if (
      !message ||
      typeof message !== "object" ||
      !("role" in message) ||
      message.role !== "assistant"
    )
      return;
    if (assignmentAckPending && runningAttempt === assignmentAckPending) {
      const content = "content" in message ? message.content : undefined;
      const text = Array.isArray(content)
        ? content
            .filter((b): b is { type: "text"; text: string } => b?.type === "text" && typeof b.text === "string")
            .map((b) => b.text)
            .join("\n")
            .trim()
        : "";
      // Only the first assistant message counts as the acknowledgment; no tool call may precede it.
      if (text && runningTools.size === 0) {
        const attemptId = assignmentAckPending;
        assignmentAckPending = undefined;
        reportAssignmentAck?.(attemptId, text.slice(0, 512));
      } else assignmentAckPending = undefined;
    }
    if (
      !("usage" in message) ||
      !message.usage ||
      typeof message.usage !== "object"
    )
      return;
    const usage = message.usage;
    if (typeof usage !== "object" || usage === null) return;
    reportUsage?.({
      role: "assistant",
      ...(runningAttempt && attributable ? { attemptId: runningAttempt } : {}),
      messageId:
        messageIds.get(message) ??
        (() => {
          const id = `native-event:${++usageOrdinal}`;
          messageIds.set(message, id);
          return id;
        })(),
      ...("responseId" in message && typeof message.responseId === "string"
        ? { responseId: message.responseId }
        : {}),
      ...("provider" in message ? { provider: message.provider } : {}),
      ...("model" in message ? { model: message.model } : {}),
      ...("timestamp" in message ? { timestamp: message.timestamp } : {}),
      usage: {
        ...("cost" in usage &&
        usage.cost &&
        typeof usage.cost === "object" &&
        "total" in usage.cost
          ? { cost: { total: usage.cost.total } }
          : {}),
        ...("input" in usage ? { input: usage.input } : {}),
        ...("output" in usage ? { output: usage.output } : {}),
        ...("cacheRead" in usage ? { cacheRead: usage.cacheRead } : {}),
        ...("cacheWrite" in usage ? { cacheWrite: usage.cacheWrite } : {}),
        ...("totalTokens" in usage ? { totalTokens: usage.totalTokens } : {}),
        ...("reasoningTokens" in usage
          ? { reasoningTokens: usage.reasoningTokens }
          : {}),
        ...("tokensMissing" in usage
          ? { tokensMissing: usage.tokensMissing }
          : {}),
      },
    });
  });

  pi.on("message_start", (event, ctx) => {
    const message = (
      event as {
        message?: { role?: string; attribution?: string; content?: unknown };
      }
    ).message;
    if (
      message?.role === "user" &&
      ctx.sessionManager.getSessionId() === nativeSessionId
    )
      attributable = false;
    if (
      !pending ||
      !owner ||
      !active ||
      pending.socket !== owner ||
      owner.destroyed
    )
      return;
    if (
      message?.role !== "user" ||
      message.attribution !== "agent" ||
      !Array.isArray(message.content) ||
      message.content.length !== 1 ||
      (message.content[0] as { type?: string; text?: string }).type !==
        "text" ||
      (message.content[0] as { text?: string }).text !== pending.text ||
      ctx.sessionManager.getSessionId() !== pending.sessionId
    )
      return;
    const { acknowledge } = pending;
    pending = undefined;
    acknowledge();
  });

  pi.on("session_start", (_, ctx) => {
    if (!active || server) return;
    const identity = nativeIdentity.parse({
      sessionId: ctx.sessionManager.getSessionId(),
      terminal: process.env.HC_TERMINAL_ID,
      pid: process.pid,
      cwd: process.cwd(),
    });
    nativeSessionId = identity.sessionId;
    const current = () =>
      active && identity.sessionId === ctx.sessionManager.getSessionId();
    server = createServer((socket) => {
      if (!current() || owner || sockets.size >= 4) {
        socket.destroy();
        return;
      }
      sockets.add(socket);
      const challenge = randomUUID();
      const frames = new Frames(OMP_FRAME_BYTES);
      let nonce: string | undefined;
      let contractNonce: string | undefined;
      let binding: string | undefined;
      let consumed = false;
      const proof = (
        role: Parameters<typeof nativeProof>[1],
        payload?: object,
      ) =>
        nativeProof(
          key,
          role,
          challenge,
          contractNonce ?? nonce!,
          identity,
          payload,
        );
      const send = (frame: object) => {
        socket.write(JSON.stringify(frame) + "\n");
      };
      const timer = setTimeout(() => socket.destroy(), 5000);
      socket.on("error", () => socket.destroy());
      socket.once("end", () => socket.destroy());
      socket.once("close", () => {
        clearTimeout(timer);
        sockets.delete(socket);
        if (owner === socket) invalidate();
      });
      socket.on("data", (chunk) => {
        try {
          frames.push(chunk, (raw) => {
            if (
              !current() ||
              socket.destroyed ||
              (owner && owner !== socket) ||
              typeof raw !== "object" ||
              raw === null
            )
              throw new Error("OMP native channel no longer current");
            const request = raw as Record<string, unknown>;
            if (
              !nonce &&
              request.type === "native_hello" &&
              typeof request.nonce === "string" &&
              /^[0-9a-f-]{36}$/.test(request.nonce)
            ) {
              nonce = request.nonce;
              send({
                type: "native_challenge",
                challenge,
                identity,
                proof: proof("receiver"),
              });
              return;
            }
            if (nonce && !owner && request.type === "native_bind") {
              const contract = ompContract.parse(request.contract);
              if (
                contract.sessionId !== identity.sessionId ||
                contract.nonce !== nonce ||
                !verifyNativeProof(proof("sender", contract), request.proof)
              )
                throw new Error("OMP native sender rejected");
              owner = socket;
              contractNonce = contract.nonce;
              reportUsage = (message) => {
                if (!current() || owner !== socket || socket.destroyed) return;
                const frame = { type: "native_usage", message };
                send({ ...frame, proof: proof("usage", frame) });
              };
              reportTool = (call) => {
                if (!current() || owner !== socket || socket.destroyed) return;
                const frame = { type: "native_tool", call };
                send({ ...frame, proof: proof("tool", frame) });
              };
              reportAssignmentAck = (attemptId, text) => {
                if (!current() || owner !== socket || socket.destroyed) return;
                const frame = { type: "native_assignment_ack", attemptId, text };
                send({ ...frame, proof: proof("assignment_ack", frame) });
              };
              reportTurnEnd = (attemptId) => {
                if (!current() || owner !== socket || socket.destroyed) return;
                send({
                  type: "native_turn_end",
                  attemptId,
                  proof: proof("turn_end", { attemptId }),
                });
              };
              clearTimeout(timer);
              for (const other of sockets)
                if (other !== socket) other.destroy();
              binding = JSON.stringify(contract);
              send({ type: "native_bound", proof: proof("bound", contract) });
              return;
            }
            if (
              owner !== socket ||
              consumed ||
              request.type !== "native_dispatch" ||
              !ctx.isIdle() ||
              ctx.hasPendingMessages()
            )
              throw new Error("OMP native dispatch is not eligible");
            const {
              contract,
              attemptId,
              text,
              instructions: pins,
            } = request.payload as Record<string, unknown>;
            if (
              JSON.stringify(ompContract.parse(contract)) !== binding ||
              typeof attemptId !== "string" ||
              !attemptId.startsWith("KZ-OMP-") ||
              typeof text !== "string" ||
              !text.trim() ||
              !verifyNativeProof(
                proof("dispatch", {
                  contract,
                  attemptId,
                  text,
                  instructions: pins,
                }),
                request.proof,
              )
            )
              throw new Error("OMP native dispatch rejected");
            instructions = dispatchInstruction.array().parse(pins);
            consumed = true;
            // The provider event carries no submission ID. Give this one input an
            // unguessable marker so an independently queued identical task cannot ack it.
            const deliveredText = `${text}\n\n[kz-suv delivery ${randomUUID()}]`;
            pending = {
              attemptId,
              text: deliveredText,
              socket,
              sessionId: identity.sessionId,
              acknowledge: () => {
                if (current() && !socket.destroyed) {
                  // agent_start precedes this message, so the run is already under way.
                  runningAttempt = attemptId;
                  assignmentAckPending = attemptId;
                  attributable = true;
                  send({
                    type: "native_accepted",
                    attemptId,
                    proof: proof("accepted", { attemptId }),
                  });
                }
              },
            };
            try {
              void Promise.resolve(
                pi.sendUserMessage(deliveredText, { attribution: "agent" }),
              ).catch(() => socket.destroy());
            } catch {
              socket.destroy();
            }
          });
        } catch {
          socket.destroy();
        }
      });
    });
    server.once("error", invalidate);
    server.listen(path, () => {
      if (!active) return;
      try {
        chmodSync(path, 0o600);
        writeFileSync(
          join(dirname(path), "identity.json"),
          JSON.stringify(identity),
          { flag: "wx", mode: 0o600 },
        );
      } catch {
        invalidate();
      }
    });
  });
}

export default function activate(pi: Extension): void {
  const path = process.env.KZ16_NATIVE_SOCKET;
  const keyFile = process.env.KZ16_NATIVE_KEY_FILE;
  if (path !== undefined || keyFile !== undefined) {
    if (!path || !keyFile || dirname(path) !== dirname(keyFile))
      throw new Error("Incomplete OMP native launch configuration");
    const stat = lstatSync(keyFile);
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o777) !== 0o600
    )
      throw new Error("Untrusted OMP native launch key");
    native(pi, path, readFileSync(keyFile, "utf8"));
    return;
  }
  let binding: string | undefined;
  pi.on("session_switch", (_, ctx) => {
    binding = undefined;
    ctx.ui.notify(`${marker}switch`, "info");
  });
  pi.registerCommand("kz-suv-bind-v1", {
    description: "Acknowledge a kz-suv activation contract on this RPC session",
    handler(args, ctx) {
      const contract = JSON.parse(args);
      const sessionId = ctx.sessionManager.getSessionId();
      if (contract.sessionId !== sessionId) return;
      binding = JSON.stringify({ ...contract, sessionId });
      ctx.ui.notify(marker + binding, "info");
    },
  });
  pi.registerCommand("kz-suv-dispatch-v1", {
    description: "Submit one task to the activated idle kz-suv session",
    handler(args, ctx) {
      const { contract, attemptId, text } = JSON.parse(args);
      if (
        !binding ||
        JSON.stringify(contract) !== binding ||
        contract.sessionId !== ctx.sessionManager.getSessionId() ||
        !ctx.isIdle() ||
        ctx.hasPendingMessages() ||
        typeof text !== "string" ||
        !text.trim() ||
        typeof attemptId !== "string"
      )
        return;
      binding = undefined;
      pi.sendUserMessage(text, { attribution: "agent" });
      ctx.ui.notify(marker + JSON.stringify({ contract, attemptId }), "info");
    },
  });
}
