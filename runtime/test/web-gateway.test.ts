import {
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { WebGateway } from "../src/web/gateway.js";
import { OPERATOR_CREDENTIAL_FILE } from "../src/ipc/gateway.js";

let dir: string, journal: Journal;
const token = "a".repeat(64);
let gateway: WebGateway | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kz-web-"));
  journal = new Journal({ file: path.join(dir, "db"), busyTimeoutMs: 100 });
  writeFileSync(
    path.join(dir, OPERATOR_CREDENTIAL_FILE),
    JSON.stringify({ principal: "operator", token }),
    { mode: 0o600 },
  );
});
afterEach(async () => {
  await gateway?.close();
  journal.close();
  rmSync(dir, { recursive: true, force: true });
  gateway = undefined;
});

it("serves a read-only dashboard with unavailable accounting and detail projections", async () => {
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const page = await fetch(base);
  expect(page.status).toBe(200);
  expect(page.headers.get("content-security-policy")).toContain(
    "script-src 'self'",
  );
  expect(await page.text()).toContain("Operations, in context.");
  expect((await fetch(`${base}/dashboard.js`)).status).toBe(200);
  expect((await fetch(`${base}/dashboard.css`)).status).toBe(200);
  expect((await fetch(`${base}/v1/snapshot`)).status).toBe(401);
  const session = await fetch(`${base}/v1/session`, {
    method: "POST",
    headers: {
      origin: base,
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: "{}",
  });
  expect(session.status).toBe(200);
  const response = await fetch(`${base}/v1/snapshot`, {
    headers: { cookie: session.headers.get("set-cookie")!.split(";")[0]! },
  });
  expect(response.status).toBe(200);
  const snapshot = (await response.json()) as {
    details: { contracts: unknown[]; gaps: unknown[]; links: unknown[] };
    coverage: { usage: string; qualityAudit: string; freshness: string };
  };
  expect(snapshot.details).toMatchObject({
    contracts: [],
    gaps: [],
    links: [],
  });
  expect(snapshot.coverage).toMatchObject({
    usage: "unavailable",
    qualityAudit: "unavailable",
    freshness: "unknown",
  });
});

it("replaces a crashed owner's address and closes after external address removal", async () => {
  writeFileSync(
    path.join(dir, "web.json"),
    JSON.stringify({ host: "127.0.0.1", port: 1, version: 1 }),
    { mode: 0o600 },
  );
  gateway = await WebGateway.start(journal, dir);
  const address: unknown = JSON.parse(
    readFileSync(path.join(dir, "web.json"), "utf8"),
  );
  expect(address).toMatchObject({
    host: "127.0.0.1",
    port: gateway.port,
    version: 1,
  });
  expect(
    (await fetch(`http://127.0.0.1:${gateway.port}/v1/snapshot`)).status,
  ).toBe(401);
  unlinkSync(path.join(dir, "web.json"));
  await expect(gateway.close()).resolves.toBeUndefined();
  gateway = undefined;
});

it("authenticates browser, rejects forged origins/CSRF/approvals and requires snapshot after expired replay", async () => {
  gateway = await WebGateway.start(journal, dir);
  const base = `http://127.0.0.1:${gateway.port}`;
  const login = await fetch(`${base}/v1/session`, {
    method: "POST",
    headers: {
      origin: base,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const { csrf } = (await login.json()) as { csrf: string };
  expect((await fetch(`${base}/v1/snapshot`)).status).toBe(401);
  expect(
    (
      await fetch(`${base}/v1/snapshot`, {
        headers: { cookie, origin: "http://attacker.test" },
      })
    ).status,
  ).toBe(403);
  const snapshot = await fetch(`${base}/v1/snapshot`, { headers: { cookie } });
  expect(snapshot.status).toBe(200);
  expect(
    ((await snapshot.json()) as { coverage: { usage: string } }).coverage.usage,
  ).toBe("unavailable");
  const headers = { cookie, origin: base, "content-type": "application/json" };
  expect(
    (
      await fetch(`${base}/v1/approvals`, {
        method: "POST",
        headers,
        body: "{}",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(`${base}/v1/approvals`, {
        method: "POST",
        headers: { ...headers, "x-csrf-token": csrf },
        body: JSON.stringify({
          scope: {
            id: "g",
            revision: "r",
            taskId: "t",
            resource: "x",
            action: "external.publish",
            candidate: "c",
            planRevision: "p",
          },
          evidence: "click",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        }),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(`${base}/v1/updates`, {
        method: "POST",
        headers: { ...headers, "x-csrf-token": csrf },
        body: JSON.stringify({ after: 999 }),
      })
    ).status,
  ).toBe(409);
  const updates = await fetch(`${base}/v1/updates`, {
    method: "POST",
    headers: { ...headers, "x-csrf-token": csrf },
    body: JSON.stringify({ after: 0 }),
  });
  expect(updates.status).toBe(200);
  expect(((await updates.json()) as { freshness: string }).freshness).toBe(
    "unknown",
  );
  expect(
    (
      await fetch(`${base}/v1/logout`, {
        method: "POST",
        headers: { ...headers, "x-csrf-token": csrf },
      })
    ).status,
  ).toBe(200);
  expect(
    (await fetch(`${base}/v1/snapshot`, { headers: { cookie } })).status,
  ).toBe(401);
});
