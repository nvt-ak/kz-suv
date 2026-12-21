import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { Frames } from "../ipc/protocol.js";
import type { Journal } from "../persistence/journal.js";
import type { GrantScope } from "../persistence/policy.js";

export interface OmpTarget {
  paneId: string;
  terminalId: string;
  incarnation: string;
  /** Run evidence captured by the trusted owner of this exclusive RPC channel. */
  runEvidence: string;
  taskRevision: string;
  grant: GrantScope;
}

const marker = "kz-suv.omp/v1:";
const frame = z.looseObject({ type: z.string(), id: z.string().optional() });
const receipt = z.strictObject({ nonce: z.uuid(), sessionId: z.uuid(), taskId: z.string(), revision: z.string(), scope: z.string() });
const usageFields = z.looseObject({ input: z.number().nonnegative().optional(), output: z.number().nonnegative().optional(), cacheRead: z.number().nonnegative().optional(), cacheWrite: z.number().nonnegative().optional(), totalTokens: z.number().nonnegative().optional() });

/** Exclusive stdio from a newly owned OMP process. No prompt dispatch, approval responses or manual pane adoption. */
export class OmpBridge {
  readonly epoch = randomUUID();
  private sequence = 0;
  private phase: "starting" | "commands" | "state" | "ack" | "verify" | "bound" | "closed" = "starting";
  private contract?: z.infer<typeof receipt>;
  private acknowledged = false;
  private admitted = false;
  private timer: NodeJS.Timeout;
  private readonly result = Promise.withResolvers<{ sessionId: string; aggregateId: string }>();
  readonly bound = this.result.promise;
  private readonly target: OmpTarget;
  private readonly frames = new Frames(1048576);
  private run?: number;

  constructor(private readonly journal: Journal, target: OmpTarget, private readonly output: Readable, private readonly input: Writable, private readonly assertOwner: () => void, private readonly onClose: (error?: unknown) => void, timeoutMs = 5000) {
    this.target = { ...target, grant: { ...target.grant } };
    this.assertTarget();
    this.timer = setTimeout(() => this.close("OMP activation timed out"), timeoutMs);
    void this.bound.catch(() => {});
    output.on("data", this.receive);
    output.once("end", this.disconnect);
    output.once("close", this.disconnect);
    output.once("error", this.disconnect);
    input.once("error", this.disconnect);
  }

  private assertTarget(): void {
    this.assertOwner();
    const t = this.target;
    this.journal.policy.assertOmpActivation(t.grant, t.taskRevision, t.terminalId, t.incarnation, t.runEvidence);
    const pane = this.journal.canonical.entity(t.paneId);
    const terminal = this.journal.canonical.entity(t.terminalId);
    const mapping = this.journal.canonical.mappingHistory().findLast(m => m.relation === "pane-terminal" && m.from === t.paneId);
    if (pane?.kind !== "pane" || pane.identity !== "verified" || terminal?.kind !== "terminal" ||
        terminal.identity !== "verified" || terminal.incarnation?.id !== t.incarnation ||
        mapping?.to !== terminal.id || mapping.freshness !== "fresh") throw new Error("OMP pane binding is not verified");
  }

  private readonly disconnect = () => this.close("OMP RPC disconnected");
  private readonly receive = (chunk: Buffer) => {
    try { this.frames.push(chunk, raw => this.onFrame(frame.parse(raw))); }
    catch (error) { this.close(error instanceof Error ? error.message : "Invalid OMP frame"); }
  };

  private send(type: string, id: string, fields?: object): void {
    this.input.write(JSON.stringify({ ...fields, type, id }) + "\n", error => {
      if (error) this.disconnect();
    });
  }

  private onFrame(f: z.infer<typeof frame>): void {
    if (this.phase === "closed") return;
    if (f.type === "ready") {
      if (this.phase !== "starting" || f.protocolVersion !== 1) throw new Error("Unsupported OMP RPC startup");
      this.phase = "commands";
      this.send("get_available_commands", "commands");
      return;
    }
    if (f.type === "response" && f.id === "commands" && this.phase === "commands") {
      const result = z.object({ commands: z.array(z.object({ name: z.string(), source: z.string() })) }).safeParse(f.data);
      if (f.success !== true || !result.success || !result.data.commands.some(c => c.name === "kz-suv-bind-v1" && c.source === "extension"))
        throw new Error("OMP activation extension is unavailable");
      this.phase = "state";
      this.send("get_state", "state");
      return;
    }
    if (f.type === "response" && f.id === "state" && this.phase === "state") {
      if (f.success !== true) throw new Error("OMP state query failed");
      const state = z.object({ sessionId: z.uuid() }).parse(f.data);
      this.assertTarget();
      const g = this.target.grant;
      const contract = this.contract = { nonce: randomUUID(), sessionId: state.sessionId, taskId: g.taskId,
        revision: this.target.taskRevision, scope: JSON.stringify(g) };
      this.phase = "ack";
      this.send("prompt", "bind", { message: `/kz-suv-bind-v1 ${JSON.stringify(contract)}` });
      return;
    }
    if (f.type === "extension_ui_request" && f.method === "notify" && typeof f.message === "string" && f.message.startsWith(marker)) {
      const text = f.message.slice(marker.length);
      if (text === "switch") throw new Error("OMP session switched; explicit rebind required");
      if (this.phase === "ack") {
        const echoed = receipt.parse(JSON.parse(text));
        const expected = this.contract!;
        for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
          if (echoed[key] !== expected[key]) throw new Error("OMP activation acknowledgment mismatch");
        }
        this.acknowledged = true;
      }
    }
    if (this.phase === "ack" && f.type === "response" && f.id === "bind") {
      if (f.success !== true) throw new Error("OMP activation command was not admitted");
      this.admitted = (f.data as { agentInvoked?: boolean } | undefined)?.agentInvoked === false;
    }
    if (this.phase === "ack" && f.type === "prompt_result" && f.id === "bind") {
      if (f.agentInvoked !== false || f.status !== "completed") throw new Error("OMP activation did not complete locally");
      this.admitted = true;
    }
    if (this.phase === "ack" && this.acknowledged && this.admitted) {
      this.phase = "verify";
      this.send("get_state", "verify");
      return;
    }
    if (this.phase === "verify" && f.type === "response" && f.id === "verify") {
      const sessionId = this.contract!.sessionId;
      if (f.success !== true || z.object({ sessionId: z.uuid() }).parse(f.data).sessionId !== sessionId)
        throw new Error("OMP session changed during activation");
      this.assertTarget();
      this.persist("activation-ack", { contract: this.contract });
      this.phase = "bound";
      clearTimeout(this.timer);
      this.result.resolve({ sessionId, aggregateId: this.aggregateId });
      return;
    }
    if (this.phase === "bound") this.observe(f);
  }

  private get aggregateId(): string { return `omp:${this.epoch}`; }

  private persist(kind: string, fields: object): void {
    const n = this.sequence + 1;
    const payload = { kind, coverage: "partial", dispatch: "disabled", sessionId: this.contract!.sessionId,
      paneId: this.target.paneId, terminalId: this.target.terminalId, incarnation: this.target.incarnation,
      taskId: this.target.grant.taskId, revision: this.target.taskRevision, ...fields };
    const observedAt = new Date().toISOString();
    this.journal.ingest({ id: `${this.aggregateId}:${n}`, aggregateId: this.aggregateId, aggregateSequence: n,
      sourceId: "omp-rpc-v1", sourceSequence: n, connectionEpoch: this.epoch, lifetime: this.contract!.sessionId,
      observedAt, payloadVersion: 1, payload }, { version: n, state: payload });
    this.sequence = n;
  }

  private observe(f: z.infer<typeof frame>): void {
    if (f.type === "agent_start") this.run = this.sequence + 1;
    const run = this.run;
    if (run === undefined) return;
    let details: object;
    switch (f.type) {
      case "agent_start": case "turn_start": case "turn_end": details = {}; break;
      case "agent_end": details = { terminal: f.isTerminal === true }; break;
      case "tool_execution_start": case "tool_execution_end":
        if (typeof f.toolCallId !== "string" || typeof f.toolName !== "string") return;
        details = { toolCallId: f.toolCallId, tool: f.toolName, error: typeof f.isError === "boolean" ? f.isError : null }; break;
      case "extension_ui_request":
        if (f.method !== "select" || f.approval !== true || typeof f.toolCallId !== "string") return;
        details = { toolCallId: f.toolCallId, requestId: f.id, status: "requested" }; break;
      case "message_end": {
        const m = z.object({ role: z.literal("assistant"), usage: usageFields, responseId: z.string().optional() }).safeParse(f.message);
        if (!m.success) return;
        const { input, output, cacheRead, cacheWrite, totalTokens } = m.data.usage;
        details = { responseId: m.data.responseId, usage: { input, output, cacheRead, cacheWrite, totalTokens }, semantics: "unverified" }; break;
      }
      default: return;
    }
    this.assertTarget();
    this.persist(f.type === "extension_ui_request" ? "approval-requested" : f.type, { observedRun: run, ...details });
    if (f.type === "agent_end" && f.isTerminal === true) this.run = undefined;
  }

  close(reason = "OMP bridge closed"): void {
    if (this.phase === "closed") return;
    const wasBound = this.phase === "bound";
    this.phase = "closed";
    clearTimeout(this.timer);
    this.output.off("data", this.receive);
    this.output.off("end", this.disconnect);
    this.output.off("close", this.disconnect);
    this.output.off("error", this.disconnect);
    this.input.off("error", this.disconnect);
    if (!wasBound) this.result.reject(new Error(reason));
    else {
      try { this.persist("binding-invalidated", { reason: "connection or authority no longer verified" }); }
      catch (error) { this.onClose(error); return; }
    }
    this.onClose();
  }
}
