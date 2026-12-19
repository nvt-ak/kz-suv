import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Journal } from "../src/persistence/journal.js";
import { CanonicalRegistry, type Evidence, type EntityKind } from "../src/persistence/canonical.js";

let directory: string;
let journal: Journal;
let registry: CanonicalRegistry;
const evidence: Evidence = {
  source: "core", sourceIdentity: "endpoint-a", observedAt: "2026-12-19T00:00:00Z",
  lastVerifiedAt: "2026-12-19T00:00:00Z", verificationMethod: "inventory",
  freshness: "fresh", coverage: "complete", gap: null, evidence: ["response-a"],
};
function identify(kind: EntityKind, scope: string | null, externalId: string) {
  return registry.identify({ kind, scope, externalId, identityEvidence: ["identity-response"] }, evidence);
}
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "kz-canonical-"));
  journal = new Journal({ file: path.join(directory, "journal.db"), busyTimeoutMs: 100 });
  registry = new CanonicalRegistry(journal);
});
afterEach(() => { journal.close(); rmSync(directory, { recursive: true, force: true }); });

it("scopes external IDs by machine/Core, leaves missing identity unknown and does not use PID as a session key", () => {
  const a = identify("machine", null, "machine-a");
  const b = identify("machine", null, "machine-b");
  const ca = identify("core", a.id, "stable-core");
  const cb = identify("core", b.id, "stable-core");
  expect(ca.id).not.toBe(cb.id);
  expect(identify("core", a.id, "stable-core").id).toBe(ca.id);
  expect(identify("terminal", ca.id, "terminal-1").id).not.toBe(identify("terminal", cb.id, "terminal-1").id);
  const pid = identify("process", a.id, "1234");
  expect(pid.identity).toBe("unknown");
  expect(pid.externalId).toBeNull();
  expect(identify("process", a.id, "1234").id).not.toBe(pid.id);
  const unknown = registry.identify({ kind: "terminal", scope: ca.id, externalId: "t", identityEvidence: [] }, evidence);
  expect(unknown.identity).toBe("unknown");
  expect(() => identify("terminal", a.id, "bad-scope")).toThrow("scope");
});

it("T13/T14 keeps stable Core ID separate from evidenced lifetime and reconnect epoch", () => {
  const m = identify("machine", null, "m");
  const c = identify("core", m.id, "stable");
  const first = registry.connect(c.id, { id: "boot-a", evidence: "process-start-a" }, evidence);
  registry.disconnect(first.id, evidence);
  const second = registry.connect(c.id, null, evidence);
  expect(second.id).not.toBe(first.id);
  expect(second.lifetime).toBeNull();
  expect(identify("core", m.id, "stable").id).toBe(c.id);
  expect(registry.connections()[0]!.lifetime).toBe("boot-a");
  expect(() => registry.connect(c.id, { id: "boot-b", evidence: "" }, evidence)).toThrow("evidence");
  const next = registry.connect(c.id, { id: "boot-b", evidence: "process-start-b" }, evidence);
  expect(next.coreId).toBe(c.id);
  expect(next.lifetime).toBe("boot-b");
});

it("T15 preserves native session across process replacement, distinct runs, mapping history and orphan/mod entities", () => {
  const m = identify("machine", null, "m");
  const c = identify("core", m.id, "c");
  const pane = identify("pane", c.id, "mod-pane");
  const terminal = identify("terminal", c.id, "orphan-terminal");
  const native = identify("provider-session", m.id, "native-session");
  const p1 = identify("process", m.id, "pid:12:start:a");
  const p2 = identify("process", m.id, "pid:12:start:b");
  const run1 = identify("execution", native.id, "run-a");
  const run2 = identify("execution", native.id, "run-b");
  registry.map("pane-terminal", pane.id, null, evidence);
  registry.map("process-provider", p1.id, native.id, evidence);
  registry.map("process-provider", p2.id, native.id, evidence);
  registry.map("provider-execution", native.id, run1.id, evidence);
  registry.map("provider-execution", native.id, run2.id, evidence);
  expect(registry.entity(terminal.id)!.kind).toBe("terminal");
  expect(registry.mappingHistory().map(m => m.to)).toEqual([null, native.id, native.id, run1.id, run2.id]);
  expect(registry.mappingHistory().map(m => m.version)).toEqual([1, 2, 3, 4, 5]);
  const foreign = identify("machine", null, "other");
  expect(() => registry.map("process-provider", p1.id, identify("provider-session", foreign.id, "native").id, evidence)).toThrow("mapping");
  expect(() => registry.map("pane-terminal", terminal.id, pane.id, evidence)).toThrow("mismatch");
});

it("retains source conflicts, independent state dimensions, provenance and rejects stale same-source overwrite", () => {
  const m = identify("machine", null, "m");
  registry.recordFact(m.id, "connectivity", { ...evidence, value: "online" });
  registry.recordFact(m.id, "connectivity", { ...evidence, source: "app", value: "offline", coverage: "partial", gap: "remote-offline" });
  registry.recordFact(m.id, "lifecycle", { ...evidence, value: "open" });
  expect(Object.values(registry.entity(m.id)!.facts.connectivity!).map(f => f.value)).toEqual(["online", "offline"]);
  expect(Object.values(registry.entity(m.id)!.facts.lifecycle!)[0]!.value).toBe("open");
  expect(() => registry.recordFact(m.id, "connectivity", { ...evidence, observedAt: "2026-12-18T00:00:00Z", value: "offline" })).toThrow("Out-of-order");
  expect(() => registry.recordFact(m.id, "agent", { ...evidence, lastVerifiedAt: undefined, value: "working" })).toThrow("provenance");
});

it("partial/offline inventories never close entities and reconciliation stays pending until both source refreshes", () => {
  const m = identify("machine", null, "m");
  const c = identify("core", m.id, "c");
  const pane = identify("pane", c.id, "p");
  expect(registry.reconciliationStatus(c.id)).toBe("unknown");
  const epoch = registry.connect(c.id, null, evidence);
  const input = { coreId: c.id, connectionEpoch: epoch.id, documentVersion: "doc-1", refreshGeneration: "refresh-1", terminalResynced: true, documentRefetched: false };
  registry.reconcile(input, { ...evidence, coverage: "partial" });
  expect(registry.reconciliationStatus(c.id)).toBe("pending");
  expect(registry.entity(pane.id)!.facts.lifecycle).toBeUndefined();
  expect(() => registry.confirmRemoval(pane.id, { authoritative: true, evidence: "absent" }, { ...evidence, coverage: "partial" })).toThrow("authoritative");
  expect(() => registry.confirmRemoval(pane.id, { authoritative: false, evidence: "absent" }, evidence)).toThrow("authoritative");
  registry.reconcile({ ...input, documentRefetched: true }, evidence);
  expect(registry.reconciliationStatus(c.id)).toBe("reconciled");
  registry.connect(c.id, null, evidence);
  expect(registry.reconciliationStatus(c.id)).toBe("pending");
  registry.confirmRemoval(pane.id, { authoritative: true, evidence: "explicit-removal-event" }, evidence);
  expect(Object.values(registry.entity(pane.id)!.facts.lifecycle!)[0]!.value).toBe("closed");
});

it("persists canonical IDs, mapping versions and journal provenance across reopen", () => {
  const m = identify("machine", null, "m");
  const c = identify("core", m.id, "c");
  const pane = identify("pane", c.id, "p");
  registry.map("pane-terminal", pane.id, null, evidence);
  journal.close();
  journal = new Journal({ file: path.join(directory, "journal.db"), busyTimeoutMs: 100 });
  registry = new CanonicalRegistry(journal);
  expect(identify("core", m.id, "c").id).toBe(c.id);
  expect(registry.mappingHistory()[0]!.version).toBe(1);
  expect(journal.eventsAfter(0, 20).some(e => (e.payload as { operation: string }).operation === "map")).toBe(true);
});
