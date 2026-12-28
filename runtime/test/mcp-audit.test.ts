import { afterEach, describe, expect, it, vi } from "vitest";
import { PassThrough, Readable, Writable } from "node:stream";
import { createServer } from "node:http";
import type { RequestListener, Server } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHttpAuditBackend, MAX_FRAME_BYTES, MCP_VERSIONS, serveAuditMcp } from "../src/mcp/audit.js";
import type { AuditBackend } from "../src/mcp/audit.js";
import { Journal } from "../src/persistence/journal.js";
import { WebGateway } from "../src/web/gateway.js";

const init = (version = "2025-06-18") => ({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
  protocolVersion: version, capabilities: {}, clientInfo: { name: "test", version: "1" },
} });
const ready = { jsonrpc: "2.0", method: "notifications/initialized" };
const call = (name: string, args: unknown, id = 3) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
async function exchange(messages: unknown[], backend: AuditBackend) {
  const chunks: string[] = [];
  const output = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk.toString()); done(); } });
  await serveAuditMcp(backend, Readable.from(messages.map(message => typeof message === "string" ? message : `${JSON.stringify(message)}\n`)), output);
  return chunks.join("").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
}

describe("read-only MCP stdio", () => {
  it("accepts OMP progress metadata without forwarding it to the backend", async () => {
    const query = vi.fn(() => ({ coverage: "unknown" }));
    const initialize = init("2025-11-25");
    const result = await exchange([
      { ...initialize, params: { ...initialize.params, _meta: { progressToken: "init" }, capabilities: { roots: { listChanged: false } } } },
      ready,
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: { progressToken: 2 } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_task_evidence", arguments: { task_id: "t" }, _meta: { progressToken: "call", "client.example/key": true } } },
      { jsonrpc: "2.0", id: 4, method: "tools/list", params: { _meta: "invalid" } },
    ], { query });
    expect(result[0].result.protocolVersion).toBe("2025-11-25");
    expect(result[1].result.tools.map((tool: { name: string }) => tool.name)).toContain("get_task_evidence");
    expect(result[2].result.structuredContent).toEqual({ coverage: "unknown" });
    expect(query).toHaveBeenCalledExactlyOnceWith("get_task_evidence", { task_id: "t" });
    expect(result[3].error.code).toBe(-32602);
  });
  it.each(MCP_VERSIONS)("negotiates %s and lists strict read-only tools", async version => {
    const query = vi.fn();
    const result = await exchange([init(version), ready, { jsonrpc: "2.0", id: 2, method: "tools/list" }], { query });
    expect(result[0].result.protocolVersion).toBe(version);
    expect(result[0].result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(result[1].result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      "get_task_evidence", "get_task_evidence_details", "trace_incident", "compare_cohorts", "review_instruction_impact",
    ]);
    for (const tool of result[1].result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
    expect(query).not.toHaveBeenCalled();
  });
  it("offers a supported version for unknown clients and requires the initialized notification", async () => {
    const result = await exchange([init("future"), call("get_task_evidence", { task_id: "t" })], { query: vi.fn() });
    expect(result[0].result.protocolVersion).toBe(MCP_VERSIONS[0]);
    expect(result[1].error.code).toBe(-32000);
  });
  it("dispatches only validated tool arguments and returns structured content", async () => {
    const query = vi.fn(async () => ({ coverage: "partial", count: 2 }));
    const requests = [
      call("get_task_evidence", { task_id: "t", revision: "r" }),
      call("get_task_evidence_details", { task_id: "t", revision: "r", limit: 1, reference: "ref" }),
      call("trace_incident", { incident_id: "i" }),
      call("compare_cohorts", { filters: { task_ids: ["current"] }, baseline: { task_ids: ["previous"] } }),
      call("review_instruction_impact", { id: "instruction", version: "v1", filters: { task_ids: ["current"] } }),
    ];
    const result = await exchange([init(), ready, ...requests], { query });
    expect(query.mock.calls).toEqual(requests.map(request => [request.params.name, request.params.arguments]));
    for (const response of result.slice(1)) {
      expect(response.result.structuredContent).toEqual({ coverage: "partial", count: 2 });
      expect(JSON.parse(response.result.content[0].text)).toEqual(response.result.structuredContent);
    }
  });
  it("rejects mutations, unknown fields, missing identities and invalid filters without calling backend", async () => {
    const query = vi.fn();
    const result = await exchange([init(), ready,
      call("delete_task", { task_id: "t" }), call("get_task_evidence", { task_id: "t", write: true }),
      call("trace_incident", {}), call("get_task_evidence", { task_id: " " }),
      call("compare_cohorts", { filters: { arbitrary: "value" }, baseline: {} }),
      call("review_instruction_impact", { id: "i", version: "v", filters: { task_ids: [] } }),
      { jsonrpc: "2.0", id: 4, method: "resources/list" },
    ], { query });
    expect(result.slice(1, -1).map(response => response.error.code)).toEqual(Array(6).fill(-32602));
    expect(result.at(-1).error.code).toBe(-32601);
    expect(query).not.toHaveBeenCalled();
  });
  it("bounds malformed and incomplete frames and resumes on the next newline", async () => {
    const result = await exchange(["{bad}\n", "[]\n", `${"x".repeat(MAX_FRAME_BYTES + 1)}\n`,
      init(), ready, { jsonrpc: "2.0", id: 2, method: "ping" }, "{unfinished"], { query: vi.fn() });
    expect(result.map(response => response.error?.code ?? response.result)).toEqual([
      -32700, -32600, -32600, expect.objectContaining({ protocolVersion: "2025-06-18" }), {}, -32700,
    ]);
  });
  it("handles split UTF-8 frames and emits no notification responses or stdout noise", async () => {
    const input = new PassThrough();
    const chunks: Buffer[] = [];
    const output = new Writable({ write(chunk, _encoding, done) { chunks.push(Buffer.from(chunk)); done(); } });
    const query = vi.fn(async () => ({ ok: true }));
    const serving = serveAuditMcp({ query }, input, output);
    const bytes = Buffer.from([init(), ready, call("get_task_evidence", { task_id: "日本語" })].map(v => JSON.stringify(v)).join("\n") + "\n");
    for (const byte of bytes) input.write(Buffer.from([byte]));
    input.end(); await serving;
    const responses = Buffer.concat(chunks).toString().trim().split("\n").map(line => JSON.parse(line));
    expect(responses.map(response => response.id)).toEqual([1, 3]);
    expect(query).toHaveBeenCalledWith("get_task_evidence", { task_id: "日本語" });
  });
  it("redacts backend exceptions and secret fields", async () => {
    const query = vi.fn().mockRejectedValueOnce(new Error("credential=private /local/file"))
      .mockResolvedValueOnce({ token: "private", coverage: "unknown" });
    const result = await exchange([init(), ready, call("get_task_evidence", { task_id: "t" }), call("get_task_evidence", { task_id: "t" })], { query });
    expect(result[1].result).toEqual({ content: [{ type: "text", text: "Audit query unavailable" }], isError: true });
    expect(result[2].result.structuredContent.token).toBe("[REDACTED]");
    expect(JSON.stringify(result)).not.toContain("private");
  });
});

const directories: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    server.close(error => error ? reject(error) : resolve()); server.closeAllConnections();
    return promise;
  }));
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
async function fixture(handler: RequestListener) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "mcp-audit-"));
  chmodSync(directory, 0o700); directories.push(directory);
  const server = createServer(handler); servers.push(server);
  const { promise, resolve } = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", resolve);
  await promise;
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const origin = `http://127.0.0.1:${address.port}`;
  writeFileSync(path.join(directory, "web.json"), JSON.stringify({ host: "127.0.0.1", port: address.port, version: 1 }), { mode: 0o600 });
  writeFileSync(path.join(directory, "policy.operator.json"), JSON.stringify({ principal: "operator", token: "a".repeat(64) }), { mode: 0o600 });
  return { directory, origin, port: address.port };
}

describe("authenticated loopback audit backend", () => {
  it("uses the published gateway and keeps task evidence scoped to the operator", async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "mcp-audit-runtime-"));
    directories.push(directory);
    writeFileSync(path.join(directory, "policy.operator.json"), JSON.stringify({ principal: "operator", token: "a".repeat(64) }), { mode: 0o600 });
    const journal = new Journal({ file: path.join(directory, "db"), busyTimeoutMs: 100 });
    const register = (task: string, author: string) => journal.workflow.register({
      task, workflow: `workflow-${task}`, room: `room-${task}`, revision: "r1", author,
      source: "Human private text", objective: "Private objective", scope: "Audit", constraints: "Read only",
      dependencies: [], artifacts: [], acceptance: "Reviewed", completion: "Accepted", capabilities: [], retryLimit: 0,
    });
    let gateway: WebGateway | undefined;
    try {
      register("mine", "operator"); register("other", "different"); register("baseline", "operator");
      gateway = await WebGateway.start(journal, directory, 0);
      const origin = `http://127.0.0.1:${gateway.port}`;
      const operatorFile = path.join(directory, "policy.operator.json");
      const sessionFile = path.join(directory, "web.sessions.json");
      const backend = createHttpAuditBackend(directory);
      const result = await backend.query("get_task_evidence", { task_id: "mine", revision: "r1" });
      expect(() => readFileSync(sessionFile)).toThrow(expect.objectContaining({ code: "ENOENT" }));
      const browser = await fetch(`${origin}/v1/session`, { method: "POST", headers: {
        origin, authorization: `Bearer ${"a".repeat(64)}`, "content-type": "application/json",
      }, body: "{}" });
      expect(browser.status).toBe(200);
      const browserSession = await browser.json() as { csrf: string };
      const cookie = browser.headers.get("set-cookie")!.split(";")[0]!;
      const before = readFileSync(sessionFile);
      await Promise.all(Array.from({ length: 8 }, () => backend.query("get_task_evidence", { task_id: "mine" })));
      expect(readFileSync(sessionFile)).toEqual(before);
      const audit = (headers: Record<string, string>) => fetch(`${origin}/v1/audit-query`, {
        method: "POST", headers: { origin, "content-type": "application/json", ...headers },
        body: JSON.stringify({ name: "get_task_evidence", arguments: { task_id: "mine" } }),
      });
      expect((await audit({ cookie, "x-csrf-token": browserSession.csrf })).status).toBe(401);
      expect((await audit({ origin: "http://localhost", authorization: `Bearer ${"a".repeat(64)}` })).status).toBe(403);
      writeFileSync(operatorFile, JSON.stringify({ principal: "operator", token: "d".repeat(64) }));
      expect((await audit({ authorization: `Bearer ${"a".repeat(64)}` })).status).toBe(401);
      await expect(backend.query("get_task_evidence", { task_id: "mine" })).resolves.toMatchObject({ version: 1 });
      expect(readFileSync(sessionFile)).toEqual(before);
      expect(result).toMatchObject({ version: 1, executions: { count: 0, coverage: "unknown" } });
      expect(JSON.stringify(result)).not.toContain("Private objective");
      await expect(backend.query("get_task_evidence", { task_id: "other" })).rejects.toThrow("Audit query unavailable");
      await expect(backend.query("get_task_evidence", { task_id: "mine", revision: "missing" })).rejects.toThrow("Audit query unavailable");
      await expect(backend.query("compare_cohorts", { filters: { task_ids: ["mine"] }, baseline: { task_ids: ["baseline"] } })).resolves.toMatchObject({ current: { tasks: 1, accepted: 0, coverage: "unknown" }, causalEffect: null });
    } finally { await gateway?.close(); journal.close(); }
  });

  it("sends one bearer-authenticated audit request and redacts reflected credentials", async () => {
    const seen: unknown[] = [];
    const setup = await fixture((req, res) => {
      const body: Buffer[] = [];
      req.on("data", chunk => body.push(chunk));
      req.on("end", () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(body).toString()) });
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ coverage: "partial", reflection: "a".repeat(64) }));
      });
    });
    const result = await createHttpAuditBackend(setup.directory).query("get_task_evidence", { task_id: "t" });
    expect(seen).toEqual([
      expect.objectContaining({ method: "POST", url: "/v1/audit-query", body: { name: "get_task_evidence", arguments: { task_id: "t" } }, headers: expect.objectContaining({
        origin: setup.origin, authorization: `Bearer ${"a".repeat(64)}`, "content-type": "application/json",
      }) }),
    ]);
    expect(result.coverage).toBe("partial");
    expect(JSON.stringify(result)).not.toContain("a".repeat(64));
  });
  it("does not follow redirects or leak server error details", async () => {
    let requests = 0;
    const setup = await fixture((_req, res) => {
      requests++; res.writeHead(302, { location: "http://example.com/private" }); res.end("secret");
    });
    await expect(createHttpAuditBackend(setup.directory).query("trace_incident", { incident_id: "i" })).rejects.toThrow("Audit query unavailable");
    expect(requests).toBe(1);
  });
  it("refuses non-loopback origins, insecure files, and symlinked addresses before connecting", async () => {
    const handler = vi.fn<RequestListener>((_req, res) => { res.end(); });
    const setup = await fixture(handler);
    const address = path.join(setup.directory, "web.json");
    const backend = createHttpAuditBackend(setup.directory);
    for (const host of ["example.com", "127.0.0.1@example.com", "localhost", "::1"]) {
      writeFileSync(address, JSON.stringify({ host, port: setup.port, version: 1 }));
      await expect(backend.query("trace_incident", { incident_id: "i" })).rejects.toThrow("Audit query unavailable");
    }
    writeFileSync(address, JSON.stringify({ host: "127.0.0.1", port: setup.port, version: 1 }));
    chmodSync(address, 0o644);
    await expect(backend.query("trace_incident", { incident_id: "i" })).rejects.toThrow("Audit query unavailable");
    rmSync(address); symlinkSync(path.join(setup.directory, "policy.operator.json"), address);
    await expect(backend.query("trace_incident", { incident_id: "i" })).rejects.toThrow("Audit query unavailable");
    expect(handler).not.toHaveBeenCalled();
  });
});
