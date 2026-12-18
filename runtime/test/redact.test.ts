import { describe, expect, it } from "vitest";
import {
  isSensitiveKey,
  redactLogLine,
  redactText,
  redactValue,
} from "../src/logging/redact.js";

describe("redaction keys", () => {
  it("matches common secret field names in camel/snake/kebab forms", () => {
    for (const key of [
      "password",
      "user_password",
      "apiKey",
      "api_key",
      "API-KEY",
      "accessToken",
      "refresh_token",
      "authorization",
      "cookie",
      "clientSecret",
      "privateKey",
      "sessionId",
      "x-signature",
      "passwd",
      "passphrase",
    ]) {
      expect(isSensitiveKey(key), key).toBe(true);
    }
  });

  it("does not flag ordinary operational fields", () => {
    for (const key of [
      "pid",
      "dataDir",
      "event",
      "level",
      "msg",
      "time",
      "startedAt",
      "logFile",
      "keyringName",
    ]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
  });

  it("honours extra configured keys", () => {
    expect(isSensitiveKey("tenantIdentifier", ["tenantIdentifier"])).toBe(true);
  });
});

describe("redaction values", () => {
  it("redacts URL credentials but keeps scheme and host", () => {
    expect(redactText("postgres://dbuser:hunter2@db.internal:5432/kz")).toBe(
      "postgres://[REDACTED]@db.internal:5432/kz",
    );
    expect(redactText("https://tokenvalue@example.test/path")).toBe(
      "https://[REDACTED]@example.test/path",
    );
  });

  it("redacts Authorization schemes and provider token prefixes", () => {
    const out = redactText(
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
    );
    expect(out).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(out).not.toContain("Bearer ey");
    expect(out).toContain("[REDACTED]");
    expect(redactText("key sk-abc1234567890XYZ leaked")).not.toContain(
      "sk-abc1234567890XYZ",
    );
    expect(redactText("ghp_abcdefghijklmnop1234")).toBe("[REDACTED]");
  });

  it("redacts key=value pairs inside free-form text", () => {
    const out = redactText(
      'connect failed: password=hunter2 token: "abc123" api_key=xyz',
    );
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("xyz");
  });

  it("deep-redacts objects, arrays and sensitive-keyed fields", () => {
    const input = {
      event: "daemon.ready",
      nested: {
        password: "hunter2",
        headers: { authorization: "Bearer secret-token-value" },
        note: "api_key=abcdef123456",
      },
      list: [{ token: "tok_123" }, "plain"],
    };
    const out = redactValue(input) as Record<string, unknown>;
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("secret-token-value");
    expect(serialized).not.toContain("abcdef123456");
    expect(serialized).not.toContain("tok_123");
    expect((out.nested as Record<string, unknown>).password).toBe("[REDACTED]");
    expect(serialized).toContain("daemon.ready");
  });

  it("keeps error name/code and redacts message/stack secrets", () => {
    const error = Object.assign(
      new Error("request to https://u:p@host failed with token=abc123"),
      { code: "ECONN" },
    );
    const out = redactValue(error) as Record<string, unknown>;
    expect(out.name).toBe("Error");
    expect(out.code).toBe("ECONN");
    expect(JSON.stringify(out)).not.toContain("u:p@host");
    expect(JSON.stringify(out)).not.toContain("abc123");
  });

  it("renders shared (non-cyclic) references instead of calling them circular", () => {
    const capabilities = { dispatch: "not_implemented" };
    const out = redactValue({ a: capabilities, b: capabilities }) as Record<
      string,
      unknown
    >;
    expect(out.a).toEqual({ dispatch: "not_implemented" });
    expect(out.b).toEqual({ dispatch: "not_implemented" });
  });

  it("survives circular references and buffers", () => {
    const cyclic: Record<string, unknown> = { name: "loop" };
    cyclic.self = cyclic;
    const out = redactValue({ cyclic, buf: Buffer.from("secret-bytes") });
    expect(JSON.stringify(out)).toContain("[Circular]");
    expect(JSON.stringify(out)).not.toContain("secret-bytes");
  });

  it("redacts serialized Pino lines and falls back to text for non-JSON", () => {
    const pinoLine = JSON.stringify({
      level: "error",
      time: "2026-12-18T00:00:00.000Z",
      pid: 42,
      msg: "request failed password=hunter2",
      req: { headers: { authorization: "Bearer abc.def.ghi" } },
      apiKey: "raw-key-value",
    });
    const redacted = redactLogLine(`${pinoLine}\n`);
    expect(redacted.endsWith("\n")).toBe(true);
    const parsed = JSON.parse(redacted) as Record<string, unknown>;
    expect(redacted).not.toContain("hunter2");
    expect(redacted).not.toContain("abc.def.ghi");
    expect(redacted).not.toContain("raw-key-value");
    expect(parsed.pid).toBe(42);
    expect(parsed.msg).toBe("request failed password=[REDACTED]");

    expect(redactLogLine("plain line token=super-secret-value\n")).toBe(
      "plain line token=[REDACTED]\n",
    );
  });
});
