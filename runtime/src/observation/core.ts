import { connect, type Socket } from "node:net";
import { z } from "zod";

export interface Notice {
  method: string;
  params: unknown;
}
export interface ReadConnection {
  request(
    method: "hello" | "rpc.discover" | "events.subscribe" | "doc.get",
    params: Record<string, unknown>,
  ): Promise<unknown>;
  listen(listener: (notice: Notice) => void): () => void;
  close(): void;
}
const envelope = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.number().int().optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});

/** Explicit Unix endpoint only. Plain subscription connections become notification-only,
 * so document RPCs use the original connection and each resync replaces the subscription. */
export class CoreReadConnection implements ReadConnection {
  private readonly socket: Socket;
  private readonly pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  private readonly listeners = new Set<(notice: Notice) => void>();
  private buffer = Buffer.alloc(0);
  private nextId = 0;
  private ended = false;
  private subscription: CoreReadConnection | undefined;
  private subscribed = false;
  private coreIdentity: string | undefined;
  constructor(
    private readonly endpoint: string,
    private readonly timeoutMs = 3000,
    private readonly maxBytes = 4 * 1024 * 1024,
  ) {
    if (!endpoint.startsWith("/") || timeoutMs <= 0 || maxBytes <= 0)
      throw new Error(
        "Explicit absolute endpoint and positive bounds required",
      );
    this.socket = connect(endpoint);
    this.socket.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      let newline: number;
      while ((newline = this.buffer.indexOf(10)) !== -1) {
        if (newline > this.maxBytes)
          return this.fail(new Error("Core line exceeds bound"));
        const line = this.buffer.subarray(0, newline).toString("utf8");
        this.buffer = this.buffer.subarray(newline + 1);
        try {
          const message = envelope.parse(JSON.parse(line));
          if (message.id !== undefined) {
            const pending = this.pending.get(message.id);
            if (!pending) continue;
            clearTimeout(pending.timer);
            this.pending.delete(message.id);
            if (message.error !== undefined)
              pending.reject(new Error("Core RPC rejected read"));
            else pending.resolve(message.result);
          } else if (message.method) {
            for (const listener of this.listeners)
              listener({ method: message.method, params: message.params });
          }
        } catch {
          return this.fail(new Error("Invalid Core envelope"));
        }
      }
      if (this.buffer.length > this.maxBytes)
        this.fail(new Error("Core line exceeds bound"));
    });
    this.socket.on("error", () =>
      this.fail(new Error("Core transport failure")),
    );
    this.socket.on("close", () => this.fail(new Error("Core disconnected")));
  }
  listen(listener: (notice: Notice) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  async request(
    method: "hello" | "rpc.discover" | "events.subscribe" | "doc.get",
    params: Record<string, unknown>,
  ): Promise<unknown> {
    if (method !== "events.subscribe") {
      const result = await this.call(method, params);
      if (method === "hello")
        this.coreIdentity = z
          .object({ core: z.object({ id: z.string() }) })
          .parse(result).core.id;
      return result;
    }
    if (!this.coreIdentity)
      throw new Error("Negotiate Core identity before subscribing");
    this.subscription?.close();
    const subscription = new CoreReadConnection(
      this.endpoint,
      this.timeoutMs,
      this.maxBytes,
    );
    this.subscription = subscription;
    subscription.listen((n) => {
      if (this.subscription === subscription)
        for (const listener of this.listeners) listener(n);
    });
    try {
      const hello = z
        .object({
          generation: z.literal(1),
          core: z.object({ id: z.string() }),
          methods: z.array(z.string()),
        })
        .parse(await subscription.call("hello", { generation: 1 }));
      if (
        hello.core.id !== this.coreIdentity ||
        !hello.methods.includes("events.subscribe")
      )
        throw new Error("Subscription Core identity/capability changed");
      return await subscription.call("events.subscribe", params);
    } catch (error) {
      subscription.close();
      throw error;
    }
  }
  private call(
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    if (this.ended || this.subscribed)
      return Promise.reject(new Error("Core connection not request-capable"));
    if (this.pending.size >= 8)
      return Promise.reject(new Error("Core pending read bound"));
    const id = ++this.nextId;
    const line = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
    if (Buffer.byteLength(line) > this.maxBytes)
      return Promise.reject(new Error("Core request exceeds bound"));
    if (method === "events.subscribe") this.subscribed = true;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Core read timed out"));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.write(line);
    });
  }
  private fail(error: Error): void {
    if (this.ended) return;
    this.ended = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
    this.socket.destroy();
    this.subscription?.close();
    this.subscription = undefined;
    for (const listener of this.listeners)
      listener({ method: "disconnected", params: null });
  }
  close(): void {
    this.listeners.clear();
    this.fail(new Error("Core observer closed"));
  }
}
