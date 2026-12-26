import { once } from "node:events";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { request } from "node:http";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { assertSecureDir } from "../config/dirs.js";
import { OPERATOR_CREDENTIAL_FILE, readOperator } from "../ipc/gateway.js";
import { redactValue } from "../logging/redact.js";

export const MCP_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;
export const MAX_FRAME_BYTES = 64 * 1024;
const MAX_RESULT_BYTES = 1024 * 1024;
const id = z.string().trim().min(1).max(128);
/** Shared with the HTTP query route: unknown dimensions fail closed. */
export const auditFiltersSchema = z.strictObject({
  task_ids: z.array(id).min(1).max(100),
});
export const auditArgumentSchemas = {
  get_task_evidence: z.strictObject({ task_id: id, revision: id.optional() }),
  trace_incident: z.strictObject({ incident_id: id }),
  compare_cohorts: z.strictObject({
    filters: auditFiltersSchema,
    baseline: auditFiltersSchema,
  }),
  review_instruction_impact: z.strictObject({
    id,
    version: id,
    filters: auditFiltersSchema,
  }),
};
export type AuditToolName = keyof typeof auditArgumentSchemas;
export interface AuditBackend {
  query(
    name: AuditToolName,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> | Record<string, unknown>;
}
const descriptions: Record<AuditToolName, string> = {
  get_task_evidence: "Read evidence for a task and optional revision.",
  trace_incident: "Read an incident's evidence trace.",
  compare_cohorts: "Compare evidence for two bounded cohorts.",
  review_instruction_impact:
    "Read evidence about an instruction version's impact.",
};
export const auditTools = Object.entries(auditArgumentSchemas).map(
  ([name, schema]) => ({
    name,
    description: descriptions[name as AuditToolName],
    inputSchema: z.toJSONSchema(schema),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }),
);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const rpcError = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

/** Newline-delimited MCP only: no banners, logs, HTTP framing, or unbounded lines. */
export async function serveAuditMcp(
  backend: AuditBackend,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  let initialized = false,
    ready = false;
  const send = async (value: unknown): Promise<void> => {
    const line = `${JSON.stringify(value)}\n`;
    if (!output.write(line)) await once(output, "drain");
  };
  const handle = async (line: Buffer): Promise<void> => {
    let value: unknown;
    try {
      value = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(line),
      );
    } catch {
      await send(rpcError(null, -32700, "Parse error"));
      return;
    }
    if (
      !object(value) ||
      value.jsonrpc !== "2.0" ||
      typeof value.method !== "string" ||
      Object.keys(value).some(
        (key) => !["jsonrpc", "id", "method", "params"].includes(key),
      ) ||
      (value.id !== undefined &&
        !(
          typeof value.id === "string" ||
          (typeof value.id === "number" && Number.isSafeInteger(value.id))
        )) ||
      (value.params !== undefined && !object(value.params))
    ) {
      await send(rpcError(null, -32600, "Invalid Request"));
      return;
    }
    const notification = value.id === undefined;
    const params = value.params ?? {};
    if (notification) {
      if (value.method === "notifications/initialized" && initialized)
        ready = true;
      return;
    }
    const respond = async (result: unknown) =>
      send({ jsonrpc: "2.0", id: value.id, result });
    const fail = async (code: number, message: string) =>
      send(rpcError(value.id, code, message));
    if (value.method === "initialize") {
      const parsed = z
        .strictObject({
          protocolVersion: z.string().max(128),
          capabilities: z.record(z.string(), z.unknown()),
          clientInfo: z.object({
            name: z.string().max(256),
            version: z.string().max(128),
          }),
        })
        .safeParse(params);
      if (initialized || !parsed.success) {
        await fail(-32602, "Invalid params");
        return;
      }
      initialized = true;
      const requested = parsed.data.protocolVersion;
      await respond({
        protocolVersion:
          MCP_VERSIONS.find((version) => version === requested) ??
          MCP_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "kz-suv-audit", version: "0.1.0" },
      });
      return;
    }
    if (value.method === "ping") {
      await respond({});
      return;
    }
    if (!ready) {
      await fail(-32000, "Not initialized");
      return;
    }
    if (value.method === "tools/list") {
      if (!z.strictObject({}).safeParse(params).success) {
        await fail(-32602, "Invalid params");
        return;
      }
      await respond({ tools: auditTools });
      return;
    }
    if (value.method !== "tools/call") {
      await fail(-32601, "Method not found");
      return;
    }
    const call = z
      .strictObject({
        name: z.enum([
          "get_task_evidence",
          "trace_incident",
          "compare_cohorts",
          "review_instruction_impact",
        ]),
        arguments: z.record(z.string(), z.unknown()),
      })
      .safeParse(params);
    if (!call.success) {
      await fail(-32602, "Invalid params");
      return;
    }
    const args = auditArgumentSchemas[call.data.name].safeParse(
      call.data.arguments,
    );
    if (!args.success) {
      await fail(-32602, "Invalid params");
      return;
    }
    try {
      const result = await backend.query(call.data.name, args.data);
      if (!object(result)) throw new Error("Invalid result");
      const clean = redactValue(result);
      const text = JSON.stringify(clean);
      if (Buffer.byteLength(text) > MAX_RESULT_BYTES)
        throw new Error("Result too large");
      await respond({
        content: [{ type: "text", text }],
        structuredContent: clean,
        isError: false,
      });
    } catch {
      await respond({
        content: [{ type: "text", text: "Audit query unavailable" }],
        isError: true,
      });
    }
  };
  const frame = Buffer.allocUnsafe(MAX_FRAME_BYTES);
  let used = 0,
    dropping = false;
  for await (const chunk of input) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    let start = 0;
    while (start < bytes.length) {
      const newline = bytes.indexOf(10, start);
      const end = newline < 0 ? bytes.length : newline;
      const size = end - start;
      if (!dropping && used + size > MAX_FRAME_BYTES) {
        dropping = true;
        used = 0;
        await send(rpcError(null, -32600, "Frame too large"));
      }
      if (!dropping) {
        bytes.copy(frame, used, start, end);
        used += size;
      }
      if (newline < 0) break;
      if (!dropping) await handle(frame.subarray(0, used));
      used = 0;
      dropping = false;
      start = newline + 1;
    }
  }
  if (used) await send(rpcError(null, -32700, "Incomplete frame"));
}

function readOrigin(runtimeDir: string): string {
  assertSecureDir(runtimeDir);
  const fd = openSync(
    path.join(runtimeDir, "web.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o777) !== 0o600 ||
      stat.size > 4096
    )
      throw new Error("Invalid address");
    const address = z
      .strictObject({
        host: z.literal("127.0.0.1"),
        port: z.number().int().min(1).max(65535),
        version: z.literal(1),
      })
      .parse(JSON.parse(readFileSync(fd, "utf8")));
    return `http://127.0.0.1:${address.port}`;
  } finally {
    closeSync(fd);
  }
}

/** http.request never follows redirects, resolves no hostnames, and bounds response bytes/time. */
function post(
  origin: string,
  route: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ body: Record<string, unknown>; cookie: string | undefined }> {
  const { promise, resolve, reject } = Promise.withResolvers<{
    body: Record<string, unknown>;
    cookie: string | undefined;
  }>();
  const data = JSON.stringify(body);
  const req = request(
    `${origin}${route}`,
    {
      method: "POST",
      headers: {
        ...headers,
        origin,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(data)),
      },
    },
    (res) => {
      if (
        res.statusCode !== 200 ||
        res.headers["content-type"]?.split(";")[0] !== "application/json"
      ) {
        res.destroy();
        reject(new Error("Query refused"));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_RESULT_BYTES) {
          res.destroy(new Error("Response too large"));
          return;
        }
        chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => {
        try {
          const body: unknown = JSON.parse(
            Buffer.concat(chunks, size).toString("utf8"),
          );
          if (!object(body)) throw new Error("Invalid response");
          resolve({
            body,
            cookie: res.headers["set-cookie"]
              ?.find((cookie) => /^kz_session=[a-f0-9]{64};/.test(cookie))
              ?.split(";")[0],
          });
        } catch {
          reject(new Error("Invalid response"));
        }
      });
    },
  );
  const timer = setTimeout(
    () => req.destroy(new Error("Query timeout")),
    10_000,
  );
  req.on("close", () => clearTimeout(timer));
  req.on("error", reject);
  req.end(data);
  return promise;
}

export function createHttpAuditBackend(runtimeDir: string): AuditBackend {
  return {
    async query(name, args) {
      try {
        const origin = readOrigin(runtimeDir);
        const operator = readOperator(
          path.join(runtimeDir, OPERATOR_CREDENTIAL_FILE),
        );
        if (!operator) throw new Error("Missing operator");
        const session = await post(
          origin,
          "/v1/session",
          { authorization: `Bearer ${operator.token}` },
          {},
        );
        if (
          !session.cookie ||
          typeof session.body.csrf !== "string" ||
          !/^[a-f0-9]{64}$/.test(session.body.csrf)
        )
          throw new Error("Invalid session");
        const result = await post(
          origin,
          "/v1/audit-query",
          { cookie: session.cookie, "x-csrf-token": session.body.csrf },
          { name, arguments: args },
        );
        // Never return session material, even if an endpoint accidentally reflects it.
        const serialized = JSON.stringify(redactValue(result.body));
        const clean = [
          operator.token,
          session.body.csrf,
          session.cookie.slice("kz_session=".length),
        ].reduce(
          (text, secret) => text.split(secret).join("[REDACTED]"),
          serialized,
        );
        return JSON.parse(clean) as Record<string, unknown>;
      } catch {
        throw new Error("Audit query unavailable");
      }
    },
  };
}
