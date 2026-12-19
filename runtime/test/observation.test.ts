import { createServer, type Server, type Socket } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import {
  CanonicalRegistry,
  type Evidence,
} from "../src/persistence/canonical.js";
import { CoreReadConnection } from "../src/observation/core.js";
import {
  APP_SCHEMA,
  decodeTopology,
  HerdrObserver,
} from "../src/observation/herdr.js";
import { observeProcess } from "../src/observation/process.js";

let dir: string;
let journal: Journal;
let registry: CanonicalRegistry;
let server: Server;
let observer: HerdrObserver | undefined;
const sockets = new Set<Socket>();
const calls: string[] = [];
let eventSocket: Socket | undefined;
let seq = 4;
let failDoc = false;
let schema = APP_SCHEMA;
let methods = ["events.subscribe", "doc.get"];
let document: unknown;
let duringDoc: (() => void) | undefined;
let failSubscription = false;
let terminalState = "live";
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "kz-observation-"));
  journal = new Journal({
    file: path.join(dir, "journal.db"),
    busyTimeoutMs: 100,
  });
  registry = new CanonicalRegistry(journal);
  calls.length = 0;
  seq = 4;
  failDoc = false;
  failSubscription = false;
  terminalState = "live";
  schema = APP_SCHEMA;
  methods = ["events.subscribe", "doc.get"];
  duringDoc = undefined;
  document = {
    spaces: [
      {
        id: "s",
        tabs: [
          {
            id: "tab",
            root: {
              id: "root",
              type: "row",
              children: [
                { id: "p", type: "block", content: { terminal: "t1" } },
                { id: "mod", type: "block", content: { mod: "notes" } },
              ],
            },
          },
        ],
      },
    ],
  };
  server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buffer = "";
    let subscribed = false;
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const message = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        calls.push(message.method);
        if (subscribed) {
          socket.destroy();
          return;
        }
        let result: unknown;
        if (message.method === "hello")
          result = {
            generation: 1,
            version: "test-contract",
            core: { id: "core-a" },
            methods,
            features: [],
          };
        else if (message.method === "events.subscribe") {
          if (failSubscription) {
            socket.write(
              JSON.stringify({
                jsonrpc: "2.0",
                id: message.id,
                error: { code: -32000 },
              }) + "\n",
            );
            continue;
          }
          subscribed = true;
          eventSocket = socket;
          result = {
            seq,
            terminals: [
              { address: "t1", state: terminalState },
              { address: "orphan", state: "live" },
            ],
          };
        } else if (message.method === "doc.get") {
          duringDoc?.();
          duringDoc = undefined;
          if (failDoc) {
            socket.write(
              JSON.stringify({
                jsonrpc: "2.0",
                id: message.id,
                error: { code: -32000 },
              }) + "\n",
            );
            continue;
          }
          result = { version: 3, value: document };
        } else throw new Error("Unexpected control method");
        socket.write(
          JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\n",
        );
      }
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(path.join(dir, "core.sock"), resolve),
  );
});
afterEach(async () => {
  observer?.close();
  observer = undefined;
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  journal.close();
  rmSync(dir, { recursive: true, force: true });
});
async function start(machineId = "machine-a") {
  observer = new HerdrObserver(
    new CoreReadConnection(path.join(dir, "core.sock"), 300),
    registry,
    { machineId, appSchema: schema, evidence: ["isolated-contract-server"] },
  );
  await observer.start();
  return observer;
}
async function eventually(predicate: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(predicate()).toBe(true);
}
it("subscribes before document reads, keeps sources independent and projects orphan/non-terminal inventory", async () => {
  const o = await start();
  expect(calls).toEqual(["hello", "hello", "events.subscribe", "doc.get"]);
  expect(o.snapshot()).toMatchObject({
    terminalHealth: "healthy",
    topologyHealth: "healthy",
    coverage: "partial",
    documentVersion: 3,
    reconciliation: "reconciled",
  });
  expect(o.projections()).toEqual({
    orphans: ["orphan"],
    nonTerminal: ["mod"],
    unmapped: [],
    mappingFresh: true,
  });
  expect(o.targetGate("p").allowed).toBe(true);
  expect(o.targetGate("mod").allowed).toBe(false);
  expect(registry.reconciliationStatus(o.snapshot().coreId!)).toBe("pending"); // global partial is not full reconciliation
});
it("topology failure preserves healthy terminal facts and gates dependent controls", async () => {
  failDoc = true;
  const o = await start();
  expect(o.snapshot()).toMatchObject({
    terminalHealth: "healthy",
    topologyHealth: "unavailable",
    reconciliation: "pending",
  });
  expect(o.targetGate("p").allowed).toBe(false);
  expect(o.snapshot().terminals.map((t) => t.address)).toEqual([
    "t1",
    "orphan",
  ]);
});
it("option-dependent layouts stay opaque and gate mapping rather than claiming the unprojected tree is live", async () => {
  document = { spaces: [{ id: "s", tabs: [{ id: "t", root: { id: "p", type: "block", content: { terminal: "t1" }, options: [] } }] }] };
  const o = await start();
  expect(o.snapshot()).toMatchObject({ terminalHealth: "healthy", topologyHealth: "unavailable", reconciliation: "pending", document });
  expect(o.targetGate("p").allowed).toBe(false);
});
it("failed subscription never reads the document and cannot enable controls", async () => {
  failSubscription = true;
  const o = await start();
  expect(calls).not.toContain("doc.get");
  expect(o.targetGate("p").allowed).toBe(false);
});
it("finished terminal facts never enable a live target control", async () => {
  terminalState = "finished";
  const o = await start();
  expect(o.targetGate("p").allowed).toBe(false);
});
it("unknown topology schema stays opaque and cannot enable target mapping", async () => {
  schema = "future-version";
  const o = await start();
  expect(o.snapshot()).toMatchObject({
    topologyHealth: "unsupported",
    terminalHealth: "healthy",
    document,
  });
  expect(o.targetGate("p").allowed).toBe(false);
});
it("missing negotiated doc capability never issues doc reads", async () => {
  methods = ["events.subscribe"];
  const o = await start();
  expect(calls).not.toContain("doc.get");
  expect(o.snapshot().topologyHealth).toBe("unsupported");
});
it("missed/remote reconnect and event updates resync terminals and refetch documents", async () => {
  const o = await start();
  for (const method of ["missed", "event", "heartbeat"]) {
    const notice = {
      method,
      params: { seq: ++seq, type: "doc", data: { name: "herdr-app" } },
    };
    const generation = o.snapshot().generation;
    eventSocket!.write(JSON.stringify({ jsonrpc: "2.0", ...notice }) + "\n");
    await eventually(
      () =>
        o.snapshot().generation > generation &&
        o.snapshot().reconciliation === "reconciled",
    );
  }
  expect(calls.filter((c) => c === "doc.get")).toHaveLength(4);
});
it("events racing a document read invalidate that generation instead of claiming atomicity", async () => {
  duringDoc = () =>
    eventSocket!.write(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "missed",
        params: { seq: ++seq },
      }) + "\n",
    );
  const o = await start();
  await eventually(
    () =>
      o.snapshot().generation >= 2 &&
      o.snapshot().reconciliation === "reconciled",
  );
  expect(
    calls.filter((c) => c === "events.subscribe").length,
  ).toBeGreaterThanOrEqual(2);
});
it("disconnect retains historical inventory, gates mappings and reconnect creates a new epoch", async () => {
  const o = await start();
  const first = o.snapshot();
  eventSocket!.destroy();
  await eventually(() => o.snapshot().reconciliation === "pending");
  expect(o.targetGate("p").allowed).toBe(false);
  expect(o.snapshot().terminals).toHaveLength(2);
  o.close();
  const next = await start();
  expect(next.snapshot().epoch).not.toBe(first.epoch);
  expect(next.snapshot().coreId).toBe(first.coreId);
});
it("partial inventory and document failures never imply authoritative terminal removal", async () => {
  const o = await start();
  document = { spaces: [] };
  failDoc = true;
  await o.refresh();
  expect(o.snapshot().terminals.map((t) => t.address)).toEqual([
    "t1",
    "orphan",
  ]);
  expect(o.snapshot().terminalHealth).toBe("healthy");
  expect(o.targetGate("p").allowed).toBe(false);
});
it("machine namespaces remain separate even when Core and terminal external IDs collide", async () => {
  const a = await start();
  const coreA = a.snapshot().coreId;
  a.close();
  const b = await start("machine-b");
  expect(b.snapshot().coreId).not.toBe(coreA);
  expect(registry.connections().map((c) => c.coreId)).toEqual([
    coreA,
    b.snapshot().coreId,
  ]);
});
it("rejects ambiguous/unknown layouts and bounded recursion", () => {
  expect(decodeTopology(null, APP_SCHEMA)).toEqual([]);
  expect(() => decodeTopology({ spaces: [] }, "future")).toThrow();
  expect(() =>
    decodeTopology(
      {
        spaces: [
          { id: "s", tabs: [{ id: "t", root: { id: "p", content: {} } }] },
        ],
      },
      APP_SCHEMA,
    ),
  ).toThrow();
  let root: unknown = { id: "leaf", content: { mod: "x" } };
  for (let i = 0; i < 66; i++)
    root = { id: String(i), type: "row", children: [root] };
  expect(() =>
    decodeTopology(
      { spaces: [{ id: "s", tabs: [{ id: "t", root }] }] },
      APP_SCHEMA,
    ),
  ).toThrow();
});
it("records local OS facts using PID plus start-time, never PID-as-session or provider inference", () => {
  const time = new Date().toISOString();
  const evidence: Evidence = {
    source: "os",
    sourceIdentity: "machine",
    observedAt: time,
    lastVerifiedAt: time,
    verificationMethod: "ps",
    freshness: "fresh",
    coverage: "partial",
    gap: null,
    evidence: ["local-ps"],
  };
  const machine = registry.identify(
    {
      kind: "machine",
      scope: null,
      externalId: "machine",
      identityEvidence: ["local"],
    },
    evidence,
  );
  const observed = observeProcess(registry, machine.id, process.pid, evidence);
  expect(observed.health).toBe("healthy");
  expect(registry.entity(observed.entityId!)!.externalId).toMatch(
    new RegExp(`^${process.pid}:`),
  );
  expect(registry.entity(observed.entityId!)!.kind).toBe("process");
  expect(() => observeProcess(registry, machine.id, -1, evidence)).toThrow();
});
it("bounds transport responses and rejects disconnected requests", async () => {
  const c = new CoreReadConnection(path.join(dir, "core.sock"), 100, 128);
  await expect(c.request("hello", {})).rejects.toThrow();
  c.close();
  await expect(c.request("doc.get", { name: "herdr-app" })).rejects.toThrow();
});
