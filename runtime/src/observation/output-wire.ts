import { connect, type Socket } from 'node:net';
import { z } from 'zod';
const replySchema = z.object({ jsonrpc: z.literal('2.0'), id: z.number().int(), result: z.unknown().optional(), error: z.unknown().optional() });

export interface OutputFrame { channel: number; kind: number; payload: Buffer }
const MAX_FRAME = 16 * 1024 * 1024;
/** Output-only protocol client. Stream writes are restricted to CREDIT and CLOSE. */
export class OutputWire {
  private socket: Socket;
  private buffer = Buffer.alloc(0);
  private framed = false;
  private ended = false;
  private id = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; attach?: (f: OutputFrame) => void }>();
  private streams = new Map<number, (f: OutputFrame) => void>();
  constructor(endpoint: string, private timeoutMs = 3000, private onDisconnect: () => void = () => {}) {
    if (!endpoint.startsWith('/') || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error('Explicit endpoint and positive timeout required');
    this.socket = connect(endpoint);
    this.socket.on('data', chunk => {
      try {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        while (this.buffer.length) {
          if (!this.framed) {
            const n = this.buffer.indexOf(10);
            if (n < 0) { if (this.buffer.length > 65536) throw new Error('Hello bound'); break; }
            if (n > 65536) throw new Error('Hello bound');
            const body = this.buffer.subarray(0, n); this.buffer = this.buffer.subarray(n + 1);
            this.reply(JSON.parse(body.toString('utf8')), true);
          } else {
            if (this.buffer.length < 9) break;
            const length = this.buffer.readUInt32LE(5);
            if (length > MAX_FRAME) throw new Error('Frame bound');
            if (this.buffer.length < length + 9) break;
            const channel = this.buffer.readUInt32LE(0), kind = this.buffer[4]!;
            const payload = this.buffer.subarray(9, length + 9); this.buffer = this.buffer.subarray(length + 9);
            if (channel === 0) {
              if (kind !== 0) throw new Error('Invalid RPC frame');
              this.reply(JSON.parse(payload.toString('utf8')), false);
            } else {
              const listener = this.streams.get(channel);
              if (!listener) throw new Error('Unknown output channel');
              listener({ channel, kind, payload });
              if (kind === 2) this.streams.delete(channel);
            }
          }
        }
      } catch { this.fail(); }
    });
    this.socket.on('error', () => this.fail());
    this.socket.on('close', () => this.fail());
  }
  private reply(input: unknown, hello: boolean): void {
    const message = replySchema.parse(input);
    const p = this.pending.get(message.id);
    if (!p || message.jsonrpc !== '2.0') throw new Error('Invalid RPC reply');
    this.pending.delete(message.id); clearTimeout(p.timer);
    if (message.error || !Object.hasOwn(message, 'result')) { p.reject(new Error('Output RPC rejected')); return; }
    if (hello) this.framed = true;
    if (p.attach) {
      const parsed = z.object({ channel: z.number().int().min(1).max(0xffffffff) }).safeParse(message.result);
      if (!parsed.success || this.streams.has(parsed.data.channel)) { p.reject(new Error('Invalid attach channel')); this.fail(); return; }
      const channel = parsed.data.channel;
      this.streams.set(channel, p.attach);
    }
    p.resolve(message.result);
  }
  request(method: 'hello' | 'terminal.attach' | 'terminal.read', params: Record<string, unknown>, attach?: (f: OutputFrame) => void): Promise<unknown> {
    if (this.ended || (method === 'hello') === this.framed) return Promise.reject(new Error('Output connection unavailable'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.fail(); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer, attach });
      const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
      if (this.framed) this.send(0, 0, body); else this.socket.write(Buffer.concat([body, Buffer.from('\n')]));
    });
  }
  credit(channel: number, bytes: number): void { const b = Buffer.alloc(4); b.writeUInt32LE(bytes); this.send(channel, 1, b); }
  detach(channel: number): void { this.send(channel, 2, Buffer.alloc(0)); }
  private send(channel: number, kind: number, body: Buffer): void {
    if (this.ended) throw new Error('Output connection closed');
    const h = Buffer.alloc(9); h.writeUInt32LE(channel); h[4] = kind; h.writeUInt32LE(body.length, 5);
    this.socket.write(Buffer.concat([h, body]));
  }
  private fail(): void {
    if (this.ended) return;
    this.ended = true;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('Output connection ended')); }
    this.pending.clear(); this.streams.clear(); this.buffer = Buffer.alloc(0); this.socket.destroy(); this.onDisconnect();
  }
  close(): void { this.fail(); }
}
