import { createHash, randomUUID } from "node:crypto";
import { homedir, hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { Journal } from "../persistence/journal.js";
import type { DaemonHandle } from "../daemon.js";
import { CoreReadConnection } from "../observation/core.js";
import { cliHerdrControl, UnboundOmpLaunchError, type OwnedOmpLaunch } from "./omp-herdr.js";
import { inspectRepository, instructionPins, pinRepositories } from "../persistence/workspaces.js";
import { resourceIdentity } from "../persistence/resources.js";
import type { DispatchInstruction, NativeIdentity } from "./omp-native.js";
import type { OmpTarget } from "./omp.js";

const text = z.string().trim().min(1).max(2048);
export const provisionSchema = z.strictObject({
  idempotencyKey: text, taskId: text, revision: text, brief: z.string().min(1).max(32768),
  repository: text, cwd: text, base: text, branch: text, instructions: z.array(text).min(1).max(32),
  sourceTerminal: text, model: text, authorityEvidence: text,
  // No defaults: retained receipts compare the serialized request on replay.
  artifacts: z.array(text).max(32).optional(), acceptance: text.optional(), completion: text.optional(),
});
export type ProvisionRequest = z.infer<typeof provisionSchema>;

/** The worker receives its assignment identity to acknowledge, every declared term that the task contract records and every pinned instruction. */
export function assignmentText(request: ProvisionRequest, instructions: readonly { path: string }[]): string {
  const terms = [
    `Acknowledgment (before any tool call, send one short message restating the task, revision and scope below; it is separate from your final reply and does not count toward its format or length limits):\n- Task: ${request.taskId}\n- Revision: ${request.revision}\n- Scope: the brief above, in ${request.cwd}`,
    `Pinned instructions (before starting, read each file in full with the read tool, using the exact path below; they apply within the limits of this brief):\n${instructions.map(({ path }) => `- ${path}:raw`).join("\n")}`,
    request.artifacts?.length ? `Declared artifacts:\n${request.artifacts.map((artifact) => `- ${artifact}`).join("\n")}` : "",
    request.acceptance ? `Acceptance criteria:\n${request.acceptance}` : "",
    request.completion ? `Completion:\n${request.completion}` : "",
  ].filter(Boolean);
  return [request.brief, ...terms].join("\n\n");
}

/** Operator-only, explicit fresh launch. Durable receipt prevents automatic retries after uncertainty. */
export class OmpProvisioner {
  private busy = false;
  private stopping = false;
  private pending = new Set<Promise<unknown>>();
  constructor(private journal: Journal, private getDaemon: () => DaemonHandle) {}
  async drain(): Promise<void> {
    this.stopping = true;
    await Promise.allSettled([...this.pending]);
  }
  provision(raw: unknown, principal: string): Promise<unknown> {
    if (this.stopping) return Promise.reject(new Error("Provisioner shutting down"));
    const result = this.run(raw, principal);
    this.pending.add(result);
    void result.finally(() => this.pending.delete(result)).catch(() => {});
    return result;
  }
  private async run(raw: unknown, principal: string): Promise<unknown> {
    const request = provisionSchema.parse(raw);
    if (this.busy) throw new Error("Provisioning already in progress");
    this.busy = true;
    const j = this.journal;
    const key = createHash("sha256").update(JSON.stringify([principal, request.idempotencyKey])).digest("hex");
    const aggregate = `omp-provision:${key}`;
    const contract = JSON.stringify(request);
    const old = j.snapshot(aggregate);
    if (old) {
      this.busy = false;
      const state = old.state as { contract: string };
      if (state.contract !== contract) throw new Error("Provisioning idempotency conflict");
      if ((old.state as { status?: string }).status === "provisioning") {
        const state = { ...old.state as object, status: "uncertain", error: "Interrupted provisioning; reconcile owned pane and command before any new assignment" };
        j.ingest({ id: randomUUID(), aggregateId: aggregate, aggregateSequence: old.version + 1, sourceId: principal, connectionEpoch: key, lifetime: "unknown", observedAt: new Date().toISOString(), payloadVersion: 1, payload: state }, { version: old.version + 1, state });
        return state;
      }
      return old.state;
    }
    const record = (state: object) => {
      const version = (j.snapshot(aggregate)?.version ?? 0) + 1;
      j.ingest({ id: randomUUID(), aggregateId: aggregate, aggregateSequence: version,
        sourceId: principal, connectionEpoch: key, lifetime: "unknown", observedAt: new Date().toISOString(),
        payloadVersion: 1, payload: state }, { version, state: { contract, ...state } });
    };
    let owned: OwnedOmpLaunch | undefined;
    let submitted = false;
    let dispatchEntered = false;
    let createdTask = false;
    try {
      // Validate without allocating a worktree, pane or grant.
      const repository = { repository: request.repository, cwd: request.cwd, base: request.base, branch: request.branch };
      const pin = inspectRepository(repository, true);
      const resource = resourceIdentity({ kind: "worktree", path: pin.cwd }).key;
      const instructions = instructionPins(request.instructions);
      if (!pin.dedicated) throw new Error("Dedicated code worktree required");
      record({ status: "provisioning", taskId: request.taskId });
      const workflow = `workflow:${key}`, room = `room:${key}`;
      j.createDispatchTask(workflow, request.taskId, room, request.revision, principal, {
        task: request.taskId, workflow, room, revision: request.revision,
        objective: request.brief, scope: request.cwd,
        constraints: request.authorityEvidence, dependencies: [], artifacts: request.artifacts ?? [],
        acceptance: request.acceptance ?? "Not specified by this provision request; requires separate acceptance",
        completion: request.completion ?? "Not specified by this provision request; dispatch is not completion",
        capabilities: [request.model], retryLimit: 0, author: principal,
        source: "Authenticated provision request",
      });
      createdTask = true;
      const core = new CoreReadConnection(join(homedir(), ".local/state/herdr-core/default/default.sock"), 1500);
      let coreIdentity: string;
      try {
        const hello = z.object({ core: z.object({ id: z.string().min(1) }) }).parse(await core.request("hello", { generation: 1 }));
        coreIdentity = hello.core.id;
      } finally { core.close(); }
      const proof = { source: "herdr-core" as const, sourceIdentity: coreIdentity, observedAt: new Date().toISOString(), lastVerifiedAt: new Date().toISOString(), verificationMethod: "Core hello and authenticated operator", freshness: "fresh" as const, coverage: "partial" as const, gap: "Explicit launch only", evidence: [request.authorityEvidence] };
      const machine = j.canonical.identify({ kind: "machine", scope: null, externalId: hostname(), identityEvidence: proof.evidence }, proof);
      const coreEntity = j.canonical.identify({ kind: "core", scope: machine.id, externalId: coreIdentity, identityEvidence: proof.evidence }, proof);
      let sessionId = "";
      let nativeIdentity: NativeIdentity | undefined;
      let target: OmpTarget | undefined;
      const candidate = pinRepositories([pin]);
      const planRevision = request.revision;
      if (this.stopping) throw new Error("Provisioner shutting down");
      owned = await this.getDaemon().launchOmp({ control: cliHerdrControl, sourceTerminal: request.sourceTerminal, cwd: request.cwd,
        ompBinary: "omp", model: request.model,
        extension: fileURLToPath(new URL("./omp-extension.js", import.meta.url)),
        target: binding => {
          // App receipt and Core terminal observation must refer to the same fresh launch.
          const observed = z.object({ address: z.string(), created_ms: z.number(), state: z.literal("live"), foreground: z.object({ cwd: z.string() }) }).parse(cliHerdrControl.terminal(binding.terminal));
          if (observed.address !== binding.terminal || String(observed.created_ms) !== binding.incarnation || observed.foreground.cwd !== request.cwd) throw new Error("Native launch workspace mismatch");
          const listing = z.object({ spaces: z.array(z.object({ id: z.string(), tabs: z.array(z.object({ id: z.string(), terminals: z.array(z.object({ pane: z.string(), terminal: z.string() })) })) })) }).parse(cliHerdrControl.list());
          const locations = listing.spaces.flatMap(s => s.tabs.flatMap(t => t.terminals.filter(p => p.pane === binding.pane && p.terminal === binding.terminal).map(() => ({ space: s.id, tab: t.id }))));
          if (locations.length !== 1) throw new Error("App launch binding mismatch");
          const at = new Date().toISOString();
          const bindingProof = { ...proof, observedAt: at, lastVerifiedAt: at, verificationMethod: "App split + Core terminal + native channel", evidence: [binding.identity.sessionId] };
          const terminal = j.canonical.identify({ kind: "terminal", scope: coreEntity.id, externalId: binding.terminal, identityEvidence: bindingProof.evidence, incarnation: { id: binding.incarnation, evidence: "Core created_ms" } }, bindingProof);
          j.canonical.identify({ kind: "workspace", scope: coreEntity.id, externalId: locations[0]!.space, identityEvidence: bindingProof.evidence }, bindingProof);
          j.canonical.identify({ kind: "tab", scope: coreEntity.id, externalId: locations[0]!.tab, identityEvidence: bindingProof.evidence }, bindingProof);
          const pane = j.canonical.identify({ kind: "pane", scope: coreEntity.id, externalId: binding.pane, identityEvidence: bindingProof.evidence }, bindingProof);
          j.canonical.map("pane-terminal", pane.id, terminal.id, bindingProof);
          j.registerDispatchTerminal(machine.id, hostname(), coreEntity.id, coreIdentity, terminal.id, binding.terminal, binding.incarnation);
          sessionId = binding.identity.sessionId;
          nativeIdentity = binding.identity;
          const runEvidence = JSON.stringify(binding.identity);
          j.policy.recordPlan({ taskId: request.taskId, revision: planRevision, candidate, obligations: [], author: principal, acceptingLead: principal, source: "authenticated operator", reason: "Implementation assignment only; independent review before acceptance", authorityEvidence: request.authorityEvidence });
          const grant = { id: `activate:${key}`, revision: request.revision, taskId: request.taskId, resource, action: "pane.adopt" as const, candidate, planRevision };
          j.policy.recordGrant({ ...grant, taskRevision: request.revision, activationEvidence: binding.identity.sessionId,
            capabilityEvidence: "OMP authenticated native channel", terminal: terminal.id, incarnation: binding.incarnation, runEvidence,
            issuer: principal, evidence: request.authorityEvidence, expiresAt: new Date(Date.now() + 3600000).toISOString() });
          const resolved = { paneId: pane.id, terminalId: terminal.id, incarnation: binding.incarnation, runEvidence, taskRevision: request.revision, grant };
          target = resolved;
          return resolved;
        } });
      if (!target) throw new Error("Native target missing");
      if (this.stopping) throw new Error("Provisioner shutting down");
      // Ownership API requires daemon dispatch before coordinator/workspace preparation.
      // Global readiness is not task authority: command admission still checks exact grants and fences.
      this.getDaemon().enableOmpDispatch(`Authenticated operator ${principal}; fresh App/Core binding ${key}`);
      if (!nativeIdentity) throw new Error("Native OMP identity missing");
      const coordinator = `coordinator:${key}`;
      j.registerDispatchCoordinator({
        room, member: coordinator, session: `provider-session:${key}`,
        terminal: target.terminalId, machine: machine.id, identity: nativeIdentity,
      });
      const fence = this.getDaemon().acquireOmpCoordinator(room, coordinator);
      const prepared = j.resources.prepare(fence, { id: `workspace:${key}`, taskRevision: request.revision, kind: "code",
        setupEvidence: request.authorityEvidence, acknowledgment: sessionId, worker: { writer: sessionId, terminal: target.terminalId, incarnation: target.incarnation, runEvidence: target.runEvidence },
        repositories: [repository], resources: [], instructions: request.instructions, artifacts: join(tmpdir(), "kz-suv-task-artifacts", key) });
      if (pinRepositories([pin]) !== prepared.candidate || JSON.stringify(instructions) !== JSON.stringify(instructionPins(request.instructions))) throw new Error("Workspace drift during launch");
      const grant = { ...target.grant, id: `dispatch:${key}`, action: "task.dispatch" as const };
      j.policy.recordGrant({ ...grant, taskRevision: request.revision, activationEvidence: `omp-bridge:${target.terminalId}:${owned.bridge.epoch}`, capabilityEvidence: "OMP native dispatch",
        terminal: target.terminalId, incarnation: target.incarnation, runEvidence: target.runEvidence, issuer: principal, evidence: request.authorityEvidence, expiresAt: new Date(Date.now() + 3600000).toISOString() });
      // Pinning alone proves no exposure; the bridge records that from native evidence.
      const pinned: DispatchInstruction[] = instructions.map(({ path, hash }) => ({ subject: `instruction:${key}:${path}`, path, hash }));
      for (const { subject, path, hash } of pinned)
        j.executionProvenance.record({ kind: "source", subject, instructionKind: "rule",
          reference: path, hash, scope: request.cwd, task: request.taskId, briefRevision: request.revision, assignment: grant.id, candidate,
          source: "omp-provisioner", evidence: `workspace:${key}`, observedAt: new Date().toISOString(), coverage: "partial" });
      const command = { id: `command:${key}`, roomId: room, idempotencyKey: key, machineId: machine.id, coreId: coreEntity.id,
        terminalId: target.terminalId, incarnation: target.incarnation, provider: "omp", runEvidence: target.runEvidence,
        workflowId: workflow, taskId: request.taskId, revision: request.revision, authorization: grant.id, authorityRevision: grant.revision,
        action: grant.action, resource, candidate, planRevision };
      // Bridge prepares the exact encoded native frame hash before its durable attempt.
      if (this.stopping) throw new Error("Provisioner shutting down");
      dispatchEntered = true;
      const attempt = this.getDaemon().dispatchOmp(owned, fence, command, assignmentText(request, instructions), pinned);
      submitted = true;
      record({ status: "submitted", taskId: request.taskId, commandId: command.id, attempt, paneId: owned.paneId, terminalId: owned.terminalId });
      return j.snapshot(aggregate)!.state;
    } catch (error) {
      let cleanupError: string | undefined;
      const unbound = error instanceof UnboundOmpLaunchError ? error : undefined;
      if (owned && !dispatchEntered) {
        try { owned.close(); } catch (failure) { cleanupError = String(failure); }
      }
      if (j.snapshot(aggregate)) {
        if (createdTask) j.blockDispatchTask(request.taskId);
        record({ status: dispatchEntered || submitted || cleanupError || unbound ? "uncertain" : "blocked", taskId: request.taskId, error: String(error), cause: error instanceof Error && error.cause ? String(error.cause) : undefined, cleanupError,
          paneId: owned?.paneId ?? unbound?.paneId, terminalId: owned?.terminalId ?? unbound?.terminalId, recovery: "No automatic retry; manually reconcile this receipt, pane, task and ownership before a new assignment" });
      }
      throw error;
    } finally { this.busy = false; }
  }
}
