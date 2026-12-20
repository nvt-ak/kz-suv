import { createConnection, type Socket } from "node:net";
import path from "node:path";
import { lstatSync } from "node:fs";
import { assertSecureDir } from "../config/dirs.js";
import { readLocalToken } from "./gateway.js";
import {
  Frames,
  encode,
  envelope,
  envelopeSchema,
  limitsSchema,
  type Envelope,
  type Source,
  type Limits,
} from "./protocol.js";

/** Consumer owns reconnection timing. Open restores only the last explicitly applied cursor. */
export class LocalClient {
  private socket: Socket | undefined;
  private timer: NodeJS.Timeout | undefined;
  private source: Source;
  private limits: Limits;
  private lastSeen = 0;
  private cursor: number | undefined;
  constructor(
    private readonly socketPath: string,
    clientId: string,
    private readonly receive: (message: Envelope) => void,
    limits: Partial<Limits> = {},
    private readonly disconnected: () => void = () => {},
  ) {
    this.source = { clientId, component: "local-client" };
    this.limits = limitsSchema.parse(limits);
  }
  async open(options?: { operatorToken: string }): Promise<void> {
    if (this.socket && !this.socket.destroyed)
      throw new Error("ALREADY_CONNECTED");
    assertSecureDir(path.dirname(this.socketPath));
    const stat = lstatSync(this.socketPath);
    if (
      !stat.isSocket() ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o777) !== 0o600
    )
      throw new Error("PERMISSION_DENIED");
    const token = options?.operatorToken ?? readLocalToken(
      path.join(path.dirname(this.socketPath), "ipc.token"),
    );
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("AUTH_FAILED");
    const socket = createConnection(this.socketPath);
    this.socket = socket;
    const frames = new Frames(this.limits.maxFrameBytes);
    await new Promise<void>((resolve, reject) => {
      let ready = false;
      let helloId: string;
      this.lastSeen = Date.now();
      const fail = (error: Error) => {
        reject(error);
        socket.destroy();
      };
      socket.on("error", fail);
      socket.on("close", () => {
        if (this.socket === socket) {
          clearInterval(this.timer);
          this.disconnected();
        }
        if (!ready) reject(new Error("CONNECTION_CLOSED"));
      });
      this.timer = setInterval(() => {
        if (Date.now() - this.lastSeen > this.limits.timeoutMs) {
          fail(new Error("TIMEOUT"));
          return;
        }
        if (ready) {
          try {
            this.send("heartbeat", {});
          } catch {
            socket.destroy();
          }
        }
      }, this.limits.heartbeatMs);
      socket.once("connect", () => {
        const msg = envelope("hello", { versions: [1], token }, this.source);
        helloId = msg.messageId;
        socket.write(encode(msg, this.limits.maxFrameBytes));
      });
      socket.on("data", (chunk) => {
        try {
          frames.push(chunk, (value) => {
            const msg = envelopeSchema.parse(value);
            if (
              msg.source.clientId !== "daemon" ||
              msg.source.component !== "gateway"
            )
              throw new Error("AUTH_FAILED");
            this.lastSeen = Date.now();
            if (!ready) {
              if (msg.family !== "hello" || msg.correlationId !== helloId)
                throw new Error("NEGOTIATION_FAILED");
              const payload = msg.payload as {
                version: number;
                limits: unknown;
                permissions?: unknown;
              };
              if (payload.version !== 1) throw new Error("NEGOTIATION_FAILED");
              if (options && (!Array.isArray(payload.permissions) || !payload.permissions.includes("policy.stop")))
                throw new Error("AUTH_FAILED");
              const remote = limitsSchema.parse(payload.limits);
              this.limits = {
                ...remote,
                maxFrameBytes: Math.min(
                  remote.maxFrameBytes,
                  this.limits.maxFrameBytes,
                ),
                maxQueueBytes: Math.min(
                  remote.maxQueueBytes,
                  this.limits.maxQueueBytes,
                ),
              };
              ready = true;
              if (this.cursor !== undefined)
                this.send("subscribe", { after: this.cursor });
              resolve();
              return;
            }
            this.receive(msg);
          });
        } catch (error) {
          fail(error instanceof Error ? error : new Error("PROTOCOL_ERROR"));
        }
      });
    });
  }
  send(family: Envelope["family"], payload: unknown): string {
    if (!this.socket || this.socket.destroyed) throw new Error("DISCONNECTED");
    const msg = envelope(family, payload, this.source);
    const bytes = encode(msg, this.limits.maxFrameBytes);
    if (this.socket.writableLength + bytes.length > this.limits.maxQueueBytes) {
      this.close();
      throw new Error("BACKPRESSURE");
    }
    this.socket.write(bytes);
    return msg.messageId;
  }
  subscribe(after: number): void {
    this.cursor = after;
    this.send("subscribe", { after });
  }
  /** Call only after applying a delivered event (or an authoritative complete snapshot). */
  applied(sequence: number): void {
    if (
      !Number.isSafeInteger(sequence) ||
      sequence < 0 ||
      sequence < (this.cursor ?? 0)
    )
      throw new Error("CURSOR_INVALID");
    this.cursor = sequence;
  }
  close(): void {
    clearInterval(this.timer);
    this.socket?.destroy();
  }
}
