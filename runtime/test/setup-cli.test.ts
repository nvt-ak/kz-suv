import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const cli = path.resolve("dist/cli.js");
function fixture() {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "kz-setup-cli-")); dirs.push(root);
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args, "--no-enforce-node-version", "--data-dir", path.join(root, "data with spaces")], { cwd: root, encoding: "utf8", timeout: 3000 });
  return { root, run };
}
it("requires confirmation and restores files after confirmed CLI setup/uninstall", () => {
  const { root, run } = fixture();
  writeFileSync(path.join(root, "AGENTS.md"), "Original rules\r\n");
  const cancelled = run("setup", "--scope", "project");
  expect(cancelled.status).toBe(6);
  expect(readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("Original rules\r\n");
  const installed = run("setup", "--scope", "project", "--yes");
  expect(installed.status, installed.stderr).toBe(0);
  expect(readFileSync(path.join(root, "AGENTS.md.bak"), "utf8")).toBe("Original rules\r\n");
  const guidance = readFileSync(path.join(root, "AGENTS.md"), "utf8");
  expect(guidance).toContain("SLP task startup (every task");
  expect(guidance).toContain("Preflight:");
  expect(guidance).toContain("Gate C —");
  expect(readFileSync(path.join(root, "CLAUDE.md"), "utf8")).toContain("kz-suv:start");
  const json = installed.stdout.slice(installed.stdout.indexOf("{\n"), installed.stdout.lastIndexOf("}\n") + 1);
  expect(JSON.parse(json)).toEqual({ "kz-suv-audit": { type: "stdio", command: "kz-suv", args: ["audit-mcp", "--data-dir", path.join(root, "data with spaces")] } });
  const again = run("setup", "--scope", "project", "--yes");
  expect(again.status, again.stderr).toBe(0);
  const removed = run("uninstall", "--scope", "project", "--yes");
  expect(removed.status, removed.stderr).toBe(0);
  expect(readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("Original rules\r\n");
  expect(removed.stdout).toContain("Daemon, data, credentials and npm package were not removed");
});
it("rejects missing or invalid scope and setup-only options on lifecycle commands", () => {
  const { run } = fixture();
  expect(run("setup", "--yes").status).toBe(2);
  expect(run("setup", "--scope", "invalid", "--yes").status).toBe(2);
  expect(run("setup", "--scope", "global", "--project", ".", "--yes").status).toBe(2);
  expect(run("status", "--yes").status).toBe(2);
});
