import { createServer, type Socket } from "node:net";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import {
  OutputCollector,
  type OutputPermission,
  type OutputTarget,
} from "../src/observation/output.js";
import { OutputArtifacts } from "../src/observation/output-artifacts.js";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});
function frame(channel: number, kind: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(9);
  header.writeUInt32LE(channel);
  header[4] = kind;
  header.writeUInt32LE(payload.length, 5);
  return Buffer.concat([header, payload]);
}
async function fixture(
  options: {
    read?: object;
    version?: string;
    methods?: string[];
    output?: Buffer[];
    badFrame?: boolean;
  } = {},
) {
  const dir = mkdtempSync(path.join(tmpdir(), "kz-output-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const journal = new Journal({
    file: path.join(dir, "db"),
    busyTimeoutMs: 100,
  });
  cleanups.push(() => journal.close());
  const calls: { method: string; params: Record<string, unknown> }[] = [],
    sent: { kind: number; payload: Buffer }[] = [];
  const sockets = new Set<Socket>();
  let creditResolve: (() => void) | undefined;
  const credited = new Promise<void>((resolve) => {
    creditResolve = resolve;
  });
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buffer = Buffer.alloc(0),
      framed = false;
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length) {
        let body: Buffer;
        if (!framed) {
          const n = buffer.indexOf(10);
          if (n < 0) break;
          body = buffer.subarray(0, n);
          buffer = buffer.subarray(n + 1);
        } else {
          if (buffer.length < 9) break;
          const n = buffer.readUInt32LE(5);
          if (buffer.length < n + 9) break;
          const channel = buffer.readUInt32LE(0),
            kind = buffer[4]!;
          body = buffer.subarray(9, 9 + n);
          buffer = buffer.subarray(9 + n);
          if (channel) {
            sent.push({ kind, payload: Buffer.from(body) });
            if (kind === 1) creditResolve?.();
            continue;
          }
        }
        const rpc = JSON.parse(body.toString()) as {
          id: number;
          method: string;
          params: Record<string, unknown>;
        };
        calls.push(rpc);
        const result =
          rpc.method === "hello"
            ? {
                generation: 1,
                version: options.version ?? "0.1.23",
                core: { id: "core" },
                methods: options.methods ?? [
                  "terminal.attach",
                  "terminal.read",
                ],
              }
            : rpc.method === "terminal.attach"
              ? { channel: 7, terminal: { address: "t7", state: "live" } }
              : (options.read ?? {
                  text: "hello",
                  complete: true,
                  how: "history",
                });
        const reply = Buffer.from(
          JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }),
        );
        if (!framed) {
          socket.write(Buffer.concat([reply, Buffer.from("\n")]));
          framed = true;
        } else {
          const frames = [frame(0, 0, reply)];
          if (rpc.method === "terminal.attach") {
            for (const output of options.output ?? [])
              frames.push(frame(7, 0, output));
            if (options.badFrame) frames.push(frame(7, 4, Buffer.from([1])));
          }
          socket.write(Buffer.concat(frames));
        }
      }
    });
  });
  const endpoint = path.join(dir, "sock");
  await new Promise<void>((resolve) => server.listen(endpoint, resolve));
  cleanups.push(async () => {
    for (const s of sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const target: OutputTarget = {
    endpoint,
    coreId: "core",
    version: "0.1.23",
    terminal: "t7",
    incarnation: "inc",
    epoch: "epoch",
    evidence: ["verified-binding"],
  };
  const permission: OutputPermission = { verify: () => true };
  return { dir, journal, calls, sent, credited, target, permission };
}
it("T23 observes paint without claiming input, retains no raw secrets, records truncation and gap", async () => {
  const f = await fixture({
    output: [Buffer.from("secret=hidden"), Buffer.from(" repaint")],
  });
  const c = new OutputCollector(f.target, f.permission, f.journal, 8);
  await c.observe();
  await f.credited;
  const result = c.close();
  expect(result).toMatchObject({
    complete: false,
    truncated: true,
    repaint: "possible-unmarked",
    artifactId: null,
    contextConfidence: "partial",
  });
  expect(result.gaps).toContain("collector-bound");
  expect(f.calls[1]).toMatchObject({
    method: "terminal.attach",
    params: { observe: true, history: 0, cols: 0, rows: 0 },
  });
  expect(f.sent.every((s) => s.kind === 1 || s.kind === 2)).toBe(true);
  expect(JSON.stringify(f.journal.eventsAfter(0, 100))).not.toContain("hidden");
});
it("denies interacting reads before RPC, without fallback", async () => {
  const f = await fixture();
  const c = new OutputCollector(f.target, { verify: () => false }, f.journal);
  await expect(c.read()).rejects.toThrow(/authority/);
  expect(f.calls).toEqual([]);
});
it.each([
  { complete: true, how: "history", why: null },
  { complete: false, how: "screen", why: "working" },
  { complete: false, how: "screen", why: "blocked" },
  { complete: false, how: "screen", why: "error" },
  { complete: false, how: "stitched", why: "gap" },
  { complete: false, how: "stitched", why: "unaligned" },
])("preserves read completeness $how/$why", async (result) => {
  const f = await fixture({ read: { text: "screen", ...result } });
  const c = new OutputCollector(f.target, f.permission, f.journal);
  expect(await c.read()).toMatchObject({
    ...result,
    sourceComplete: result.complete,
  });
  expect(c.close()).toMatchObject({ complete: result.complete });
});
it("rejects unsupported safe observe rather than issuing terminal.read", async () => {
  const f = await fixture({ methods: ["terminal.read"] });
  const c = new OutputCollector(f.target, f.permission, f.journal);
  await expect(c.observe()).rejects.toThrow(/negotiation/);
  expect(f.calls.map((c) => c.method)).toEqual(["hello"]);
  c.close();
});
it("rejects version mismatch and invalid read metadata", async () => {
  const f = await fixture({ version: "changed" });
  const c = new OutputCollector(f.target, f.permission, f.journal);
  await expect(c.observe()).rejects.toThrow(/negotiation/);
  c.close();
  const g = await fixture({
    read: { text: "private", complete: true, how: "unknown" },
  });
  const d = new OutputCollector(g.target, g.permission, g.journal);
  await expect(d.read()).rejects.toThrow();
  d.close();
});
it("revalidates authority after hello before interacting RPC", async () => {
  const f = await fixture();
  let n = 0;
  const c = new OutputCollector(
    f.target,
    { verify: () => ++n === 1 },
    f.journal,
  );
  await expect(c.read()).rejects.toThrow(/negotiation/);
  expect(f.calls.map((c) => c.method)).toEqual(["hello"]);
  c.close();
});
it("redacts cross-frame diagnostics, bounds retention and marks expired references", async () => {
  const f = await fixture({
    output: [Buffer.from("custom-"), Buffer.from("secret token=hidden")],
  });
  const directory = path.join(f.dir, "artifacts");
  const sink = new OutputArtifacts(
    {
      directory,
      ttlMs: 60000,
      maxFiles: 1,
      maxBytes: 100,
      redact: (s) => s.replaceAll("custom-secret", "[REDACTED]"),
    },
    f.journal,
  );
  const c = new OutputCollector(f.target, f.permission, f.journal, 100, sink);
  await c.observe();
  await f.credited;
  const result = c.close();
  const file = path.join(directory, result.artifactId!);
  expect(readFileSync(file, "utf8")).not.toMatch(/custom-secret|hidden/);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  sink.save("next");
  expect(readdirSync(directory)).not.toContain(result.artifactId);
  expect(JSON.stringify(f.journal.eventsAfter(0, 100))).toContain("quota");
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 120000);
  try {
    sink.prune();
    expect(readdirSync(directory)).toEqual([]);
  } finally {
    vi.restoreAllMocks();
  }
  expect(JSON.stringify(f.journal.eventsAfter(0, 100))).toContain("expired");
});
it("drops truncated diagnostic rather than retaining a cut secret", async () => {
  const f = await fixture({
    read: { text: "token=private-secret", complete: true, how: "history" },
  });
  let saved = false;
  const c = new OutputCollector(f.target, f.permission, f.journal, 9, {
    save: () => {
      saved = true;
      return "bad";
    },
  });
  expect(await c.read()).toMatchObject({
    complete: false,
    sourceComplete: true,
    truncated: true,
  });
  c.close();
  expect(saved).toBe(false);
});
