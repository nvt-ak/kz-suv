import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadContext } from "../src/config/load.js";
import { startDaemon } from "../src/daemon.js";
import { Journal } from "../src/persistence/journal.js";
import type { Evidence } from "../src/persistence/canonical.js";
import { command, recordAuthority, register } from "./policy-fixture.js";

const id = "01a2943f-7e16-745c-b8b0-33cea1d14b6f";
const emit = (output: PassThrough, data: object) => output.write(JSON.stringify(data) + "\n");

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "kz-omp-"));
  const ctx = loadContext({ argv: ["--data-dir", dir], env: {}, home: dir });
  const daemon = startDaemon({ context: ctx });
  await daemon.ready;
  const journal = new Journal({ file: ctx.paths.db, busyTimeoutMs: 1000 });
  const at = new Date().toISOString();
  const evidence: Evidence = { source: "isolated test", sourceIdentity: "owned target", observedAt: at, lastVerifiedAt: at, verificationMethod: "isolated fixture", freshness: "fresh", coverage: "complete", gap: null, evidence: ["owned stdio"] };
  const registry = journal.canonical;
  const m = registry.identify({ kind: "machine", scope: null, externalId: "m", identityEvidence: ["machine"] }, evidence);
  const c = registry.identify({ kind: "core", scope: m.id, externalId: "c", identityEvidence: ["core"] }, evidence);
  const pane = registry.identify({ kind: "pane", scope: c.id, externalId: "p", identityEvidence: ["pane"] }, evidence);
  const terminal = registry.identify({ kind: "terminal", scope: c.id, externalId: "t", identityEvidence: ["terminal"], incarnation: { id: command.incarnation, evidence: "owned" } }, evidence);
  registry.map("pane-terminal", pane.id, terminal.id, evidence);
  const bound = { ...command, terminalId: terminal.id };
  register(ctx.paths.db, bound);
  const { id: grantId, revision, taskId, resource, action, candidate, planRevision } = recordAuthority(journal, bound);
  const grant = { id: grantId, revision, taskId, resource, action, candidate, planRevision };
  return { dir, daemon, journal, target: { paneId: pane.id, terminalId: terminal.id, incarnation: bound.incarnation, runEvidence: bound.runEvidence, taskRevision: bound.revision, grant }, cleanup: async () => {
    try { await daemon.shutdown("test cleanup"); } finally { journal.close(); rmSync(dir, { recursive: true, force: true }); }
  } };
}

function wire(f: Awaited<ReturnType<typeof fixture>>) {
  const output = new PassThrough(); const input = new PassThrough();
  const sent: Record<string, unknown>[] = [];
  input.on("data", bytes => sent.push(JSON.parse(String(bytes))));
  const bridge = f.daemon.attachOmp(f.target, output, input);
  function begin() {
    emit(output, { type: "ready", protocolVersion: 1 });
    emit(output, { type: "response", id: "commands", success: true, data: { commands: [{ name: "kz-suv-bind-v1", source: "extension" }] } });
    emit(output, { type: "response", id: "state", success: true, data: { sessionId: id } });
    return JSON.parse(String(sent.at(-1)?.message).slice("/kz-suv-bind-v1 ".length));
  }
  function echo(contract: object) { emit(output, { type: "extension_ui_request", method: "notify", message: "kz-suv.omp/v1:" + JSON.stringify(contract) }); }
  function admit() { emit(output, { type: "response", id: "bind", success: true }); emit(output, { type: "prompt_result", id: "bind", agentInvoked: false, status: "completed" }); }
  return { bridge, sent, begin, echo, admit, output, input };
}

it("rejects mismatched pane and acknowledges only the exact task revision", async () => {
  const f = await fixture();
  try {
    expect(() => f.daemon.attachOmp({ ...f.target, paneId: "manual" }, new PassThrough(), new PassThrough())).toThrow("pane binding");
    const { bridge, sent, begin, echo, admit } = wire(f);
    const contract = begin(); admit();
    expect(sent.some(frame => frame.id === "verify")).toBe(false);
    echo({ ...contract, revision: "old" });
    await expect(bridge.bound).rejects.toThrow("mismatch");
    expect(f.journal.snapshot(`omp:${bridge.epoch}`)).toBeUndefined();
  } finally { await f.cleanup(); }
});

it("rechecks a revoked grant at the commit boundary", async () => {
  const f = await fixture();
  try {
    const { bridge, output, begin, echo, admit } = wire(f);
    echo(begin()); admit();
    f.journal.policy.stop(f.target.grant, "human", "test revoked during activation");
    emit(output, { type: "response", id: "verify", success: true, data: { sessionId: id } });
    await expect(bridge.bound).rejects.toThrow("not current");
  } finally { await f.cleanup(); }
});

it("journals bounded native events without writing a tool approval response", async () => {
  const f = await fixture();
  try {
    const { bridge, output, sent, begin, echo, admit } = wire(f);
    echo(begin()); admit();
    emit(output, { type: "response", id: "verify", success: true, data: { sessionId: id } });
    const { aggregateId } = await bridge.bound;
    emit(output, { type: "agent_start" });
    emit(output, { type: "extension_ui_request", id: "request", method: "select", approval: true, toolCallId: "call", title: "not journaled" });
    expect(f.journal.snapshot(aggregateId)?.state).toMatchObject({ kind: "approval-requested", dispatch: "disabled", toolCallId: "call", status: "requested" });
    expect(f.journal.snapshot(aggregateId)?.state).not.toHaveProperty("title");
    emit(output, { type: "extension_ui_request", method: "notify", message: "kz-suv.omp/v1:switch" });
    expect(f.journal.snapshot(aggregateId)?.state).toMatchObject({ kind: "binding-invalidated" });
    expect(sent.map(frame => frame.type)).toEqual(["get_available_commands", "get_state", "prompt", "get_state"]);
  } finally { await f.cleanup(); }
});

it.skipIf(!process.env.KZ16_OMP_BINARY)("exercises exact activation against installed OMP without model execution", async () => {
  const f = await fixture();
  try {
    for (const dir of ["profile", "sessions", "home"]) mkdirSync(join(f.dir, dir));
    writeFileSync(join(f.dir, "profile/models.yml"), `providers:\n  offline-probe:\n    baseUrl: http://127.0.0.1:1/v1\n    apiKey: offline-placeholder\n    api: openai-completions\n    models:\n      - id: probe\n        name: Offline probe\n        input: [text]\n`);
    const ext = fileURLToPath(new URL("../dist/provider/omp-extension.js", import.meta.url));
    const child = spawn("/usr/bin/sandbox-exec", ["-p", "(version 1) (allow default) (deny network*)", process.env.KZ16_OMP_BINARY!, "--mode", "rpc", "--model", "offline-probe/probe", "--no-extensions", "--no-context-files", "--no-rules", "--session-dir", join(f.dir, "sessions"), "--extension", ext], {
      cwd: f.dir, env: { HOME: join(f.dir, "home"), PI_CODING_AGENT_DIR: join(f.dir, "profile"), PATH: "/usr/bin:/bin" }, stdio: ["pipe", "pipe", "pipe"],
    });
    const end = once(child, "close");
    let diagnostic = "";
    child.stderr.on("data", chunk => { diagnostic += String(chunk); });
    const deadline = setTimeout(() => child.kill("SIGKILL"), 8000);
    try {
      const binding = await f.daemon.attachOmp(f.target, child.stdout, child.stdin).bound;
      expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({ kind: "activation-ack", dispatch: "disabled", sessionId: binding.sessionId, revision: f.target.taskRevision });
      child.stdin.end();
      expect((await end)[0], diagnostic).toBe(0);
      expect(f.journal.snapshot(binding.aggregateId)?.state).toMatchObject({ kind: "binding-invalidated" });
    } finally { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); await end; clearTimeout(deadline); }
  } finally { await f.cleanup(); }
}, 10000);
