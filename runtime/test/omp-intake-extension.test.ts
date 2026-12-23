import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { Gateway, OPERATOR_CREDENTIAL_FILE } from "../src/ipc/gateway.js";
import activate from "../src/provider/omp-intake-extension.js";
import { limitsSchema } from "../src/ipc/protocol.js";

let dir: string, journal: Journal, gateway: Gateway;
let socket: string;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "omp-intake-"));
  socket = path.join(dir, "daemon.sock");
  journal = new Journal({ file: path.join(dir, "db"), busyTimeoutMs: 100 });
  writeFileSync(path.join(dir, OPERATOR_CREDENTIAL_FILE), JSON.stringify({ principal: "operator", token: "b".repeat(64) }), { mode: 0o600 });
  gateway = new Gateway(socket, journal, limitsSchema.parse({ heartbeatMs: 20, timeoutMs: 200 }));
  await gateway.start();
  vi.stubEnv("KZ_SUV_SOCKET", socket);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await gateway.close();
  journal.close();
  rmSync(dir, { recursive: true, force: true });
});

function startExtension() {
  const handlers = new Map<string, (event: unknown, context: unknown) => void>();
  const notifications: string[] = [];
  let session = "session-one";
  const context = { sessionManager: { getSessionId: () => session }, ui: { notify: (message: string) => { notifications.push(message); } }, isIdle: () => true, hasPendingMessages: () => false };
  activate({ on: (event, handler) => handlers.set(event, handler) });
  const input = (text: string, source: string = "interactive") => handlers.get("input")!({ text, source }, context);
  return { input, notifications, setSession: (id: string) => { session = id; } };
}

it("intakes first interactive prompt once, ignoring extension messages and subsequent prompts", async () => {
  const ext = startExtension();
  ext.input("automation", "extension");
  ext.input("Review deployment", "interactive");
  await vi.waitFor(() => expect(journal.webSnapshot().tasks).toHaveLength(1));
  ext.input("Different request", "rpc");
  await vi.waitFor(() => expect(ext.notifications).toHaveLength(1));
  const snapshot = journal.webSnapshot();
  expect(snapshot.tasks).toEqual([expect.objectContaining({ state: "intake", accepting_lead: null })]);
  expect(snapshot.details).toEqual(expect.objectContaining({ contracts: [expect.objectContaining({ contract: expect.objectContaining({ objective: "Review deployment" }) })] }));
  ext.setSession("session-two");
  ext.input("Another task");
  await vi.waitFor(() => expect(journal.webSnapshot().tasks).toHaveLength(2));
});

it("never registers a native worker even when it receives interactive input", async () => {
  vi.stubEnv("KZ16_NATIVE_SOCKET", path.join(dir, "native.sock"));
  const ext = startExtension();
  ext.input("Worker task");
  expect(journal.webSnapshot().tasks).toHaveLength(0);
  expect(ext.notifications).toHaveLength(0);
});

it("retries first prompt after gateway connection failure without replacing the brief", async () => {
  const ext = startExtension();
  vi.stubEnv("KZ_SUV_SOCKET", path.join(dir, "absent.sock"));
  ext.input("Original request");
  await vi.waitFor(() => expect(ext.notifications).toContain("Dashboard intake unavailable; will retry on next input"));
  expect(journal.webSnapshot().tasks).toHaveLength(0);
  vi.stubEnv("KZ_SUV_SOCKET", socket);
  ext.input("Trigger retry");
  await vi.waitFor(() => expect(journal.webSnapshot().tasks).toHaveLength(1));
  expect(journal.webSnapshot().details).toEqual(expect.objectContaining({ contracts: [expect.objectContaining({ contract: expect.objectContaining({ objective: "Original request" }) })] }));
});
