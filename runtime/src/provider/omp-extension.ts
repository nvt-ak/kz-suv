import { randomUUID } from "node:crypto";
import { chmodSync, lstatSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname, isAbsolute } from "node:path";
import { Frames } from "../ipc/protocol.js";
import {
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
  const sockets = new Set<Socket>();
  const invalidate = () => {
    if (!active) return;
    active = false;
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

  pi.on("session_start", (_, ctx) => {
    if (!active || server) return;
    const identity = nativeIdentity.parse({
      sessionId: ctx.sessionManager.getSessionId(),
      terminal: process.env.HC_TERMINAL_ID,
      pid: process.pid,
      cwd: process.cwd(),
    });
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
      let binding: string | undefined;
      let consumed = false;
      const proof = (
        role: Parameters<typeof nativeProof>[1],
        payload?: object,
      ) => nativeProof(key, role, challenge, nonce!, identity, payload);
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
            const { contract, attemptId, text } = request.payload as Record<
              string,
              unknown
            >;
            if (
              JSON.stringify(ompContract.parse(contract)) !== binding ||
              typeof attemptId !== "string" ||
              !attemptId.startsWith("omp:") ||
              typeof text !== "string" ||
              !text.trim() ||
              !verifyNativeProof(
                proof("dispatch", { contract, attemptId, text }),
                request.proof,
              )
            )
              throw new Error("OMP native dispatch rejected");
            consumed = true;
            void Promise.resolve(
              pi.sendUserMessage(text, { attribution: "agent" }),
            )
              .then(() => {
                if (current() && !socket.destroyed)
                  send({
                    type: "native_accepted",
                    attemptId,
                    proof: proof("accepted", { attemptId }),
                  });
              })
              .catch(() => socket.destroy());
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
      } catch {
        invalidate();
      }
    });
  });
}

export default function activate(pi: Extension): void {
  const path = process.env.KZ16_NATIVE_SOCKET;
  const key = process.env.KZ16_NATIVE_KEY;
  if (path !== undefined || key !== undefined) {
    if (!path || !key)
      throw new Error("Incomplete OMP native launch configuration");
    native(pi, path, key);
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
