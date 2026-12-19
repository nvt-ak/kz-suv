import { createServer, type Server, type Socket } from "node:net";
import {
  chmodSync,
  lstatSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { assertSecureDir } from "../config/dirs.js";
import type { Journal } from "../persistence/journal.js";
import { redactValue } from "../logging/redact.js";
import {
  Frames,
  VERSION,
  encode,
  envelope,
  envelopeSchema,
  payloadSchemas,
  type Envelope,
  type Limits,
  type Source,
} from "./protocol.js";

export function readLocalToken(file: string): string {
  const stat = lstatSync(file);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o777) !== 0o600
  )
    throw new Error("PERMISSION_DENIED");
  const token = readFileSync(file, "utf8");
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("PERMISSION_DENIED");
  return token;
}
export class Gateway {
  private server: Server | undefined;
  private readonly peers = new Set<Socket>();
  private inode: number | undefined;
  private opening: Promise<void> | undefined;
  readonly tokenFile: string;
  constructor(
    private readonly socketPath: string,
    private readonly journal: Journal,
    private readonly limits: Limits,
  ) {
    this.tokenFile = path.join(path.dirname(socketPath), "ipc.token");
  }
  start(): Promise<void> {
    this.opening = this.bind();
    return this.opening;
  }
  private async bind(): Promise<void> {
    assertSecureDir(path.dirname(this.socketPath));
    try {
      lstatSync(this.socketPath);
      throw new Error("SOCKET_EXISTS");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    try {
      writeFileSync(this.tokenFile, randomBytes(32).toString("hex"), {
        mode: 0o600,
        flag: "wx",
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const token = readLocalToken(this.tokenFile);
    this.server = createServer((socket) => this.connect(socket, token));
    // Node sets the socket mode from umask at bind: no world-accessible bind window.
    const mask = process.umask(0o177);
    try {
      await new Promise<void>((resolve, reject) => {
        this.server!.once("error", reject);
        this.server!.listen(this.socketPath, () => {
          this.server!.removeListener("error", reject);
          resolve();
        });
      });
    } finally {
      process.umask(mask);
    }
    const stat = lstatSync(this.socketPath);
    this.inode = stat.ino;
    chmodSync(this.socketPath, 0o600);
    if (!stat.isSocket() || stat.uid !== process.getuid?.())
      throw new Error("PERMISSION_DENIED");
    this.server.on("error", () => {
      for (const socket of this.peers) socket.destroy();
    });
  }
  private connect(socket: Socket, token: string): void {
    if (this.peers.size >= this.limits.maxClients) {
      socket.destroy();
      return;
    }
    this.peers.add(socket);
    let source: Source | undefined;
    let cursor: number | undefined;
    let lastSeen = Date.now();
    let blockedAt: number | undefined;
    let lastHeartbeat = 0;
    const frames = new Frames(this.limits.maxFrameBytes);
    const send = (
      family: Envelope["family"],
      payload: unknown,
      correlation: string | null = null,
    ): boolean => {
      if (socket.destroyed) return false;
      const publicPayload =
        family === "event.publish" || family === "snapshot.response"
          ? redactValue(payload)
          : payload;
      const bytes = encode(
        envelope(
          family,
          publicPayload,
          { clientId: "daemon", component: "gateway" },
          correlation,
        ),
        this.limits.maxFrameBytes,
      );
      if (socket.writableLength + bytes.length > this.limits.maxQueueBytes) {
        socket.destroy();
        return false;
      }
      if (!socket.write(bytes)) blockedAt ??= Date.now();
      return true;
    };
    const fail = (code: string, correlation: string | null = null) => {
      try {
        send("error", { code }, correlation);
        socket.end();
      } catch {
        socket.destroy();
      }
      socket.removeAllListeners("data");
    };
    const pump = () => {
      if (cursor === undefined || blockedAt !== undefined || socket.destroyed)
        return;
      for (const event of this.journal.eventsAfter(
        cursor,
        this.limits.pageSize,
      )) {
        if (!send("event.publish", { event, cursor: event.journalSequence }))
          return;
        cursor = event.journalSequence;
        if (blockedAt !== undefined) break;
      }
    };
    const tick = setInterval(
      () => {
        try {
          if (
            Date.now() - lastSeen > this.limits.timeoutMs ||
            (blockedAt !== undefined &&
              Date.now() - blockedAt > this.limits.timeoutMs)
          ) {
            socket.destroy();
            return;
          }
          if (source && blockedAt === undefined) {
            pump();
            if (Date.now() - lastHeartbeat >= this.limits.heartbeatMs) {
              send("heartbeat", {});
              lastHeartbeat = Date.now();
            }
          }
        } catch {
          fail("REPLAY_UNAVAILABLE");
        }
      },
      Math.min(this.limits.heartbeatMs, this.limits.timeoutMs),
    );
    socket.on("drain", () => {
      blockedAt = undefined;
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      clearInterval(tick);
      this.peers.delete(socket);
    });
    socket.on("data", (chunk) => {
      try {
        frames.push(chunk, (value) => {
          if (socket.writableEnded || socket.destroyed) return;
          const parsed = envelopeSchema.safeParse(value);
          if (!parsed.success) {
            fail("PROTOCOL_ERROR");
            return;
          }
          const msg = parsed.data;
          if (!source) {
            const hello = payloadSchemas.hello.safeParse(msg.payload);
            if (
              msg.family !== "hello" ||
              !hello.success ||
              !hello.data.versions.includes(VERSION)
            ) {
              fail("NEGOTIATION_FAILED", msg.messageId);
              return;
            }
            if (
              !timingSafeEqual(
                Buffer.from(hello.data.token),
                Buffer.from(token),
              )
            ) {
              fail("AUTH_FAILED", msg.messageId);
              return;
            }
            source = msg.source;
            lastSeen = Date.now();
            send(
              "hello",
              {
                version: VERSION,
                limits: this.limits,
                permissions: [
                  "read.journal",
                  "record.intent",
                  "request.reconciliation",
                ],
                dispatch: false,
              },
              msg.messageId,
            );
            return;
          }
          if (
            msg.source.clientId !== source.clientId ||
            msg.source.component !== source.component
          ) {
            fail("AUTH_FAILED", msg.messageId);
            return;
          }
          lastSeen = Date.now();
          switch (msg.family) {
            case "heartbeat":
              payloadSchemas.heartbeat.parse(msg.payload);
              break;
            case "subscribe": {
              const { after } = payloadSchemas.subscribe.parse(msg.payload);
              if (after > this.journal.highWatermark()) {
                fail("CURSOR_INVALID", msg.messageId);
                break;
              }
              cursor = after;
              send(
                "subscribe",
                { after, replay: "exclusive-journal-sequence" },
                msg.messageId,
              );
              pump();
              break;
            }
            case "snapshot.request": {
              const { aggregateId } = payloadSchemas["snapshot.request"].parse(
                msg.payload,
              );
              send(
                "snapshot.response",
                { aggregateId, ...this.journal.ipcSnapshot(aggregateId) },
                msg.messageId,
              );
              break;
            }
            case "command.submit":
            case "reconcile.request": {
              const payload =
                msg.family === "command.submit"
                  ? payloadSchemas["command.submit"].parse(msg.payload)
                  : payloadSchemas["reconcile.request"].parse(msg.payload);
              const receiptId = this.journal.acceptIpc(
                source.clientId,
                payload.idempotencyKey,
                JSON.stringify({ family: msg.family, payload }),
                randomUUID(),
              );
              // acceptIpc returns only after COMMIT. No Core credentials or dispatch capability exist here.
              send(
                "command.ack",
                { receiptId, status: "committed" },
                msg.messageId,
              );
              send(
                "command.result",
                {
                  receiptId,
                  status: "recorded",
                  dispatched: false,
                  reconciliation: "pending-owner",
                },
                msg.messageId,
              );
              break;
            }
            default:
              fail("FORBIDDEN_FAMILY", msg.messageId);
          }
        });
      } catch (error) {
        const code =
          error instanceof Error && error.message === "DEDUP_CONFLICT"
            ? "DEDUP_CONFLICT"
            : "REQUEST_FAILED";
        fail(code);
      }
    });
  }
  async close(): Promise<void> {
    await this.opening?.catch(() => {});
    for (const socket of this.peers) socket.destroy();
    if (this.server?.listening)
      await new Promise<void>((resolve, reject) =>
        this.server!.close((error) => (error ? reject(error) : resolve())),
      );
    // net.Server normally removes its own pathname; never remove a replacement.
    try {
      const stat = lstatSync(this.socketPath);
      if (stat.ino === this.inode && stat.isSocket())
        unlinkSync(this.socketPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
