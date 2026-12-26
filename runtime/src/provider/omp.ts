import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { Frames, observedAudit } from "../ipc/protocol.js";
import type { Journal, Observation } from "../persistence/journal.js";
import type { UsageSample } from "../persistence/usage.js";
import { payloadHash, type CommandContract } from "../persistence/commands.js";
import type { DispatchFence } from "../persistence/ownership.js";
import type { GrantScope } from "../persistence/policy.js";
import {
  type DispatchInstruction,
  type NativeIdentity,
  nativeIdentity,
  nativeProof,
  ompContract as receipt,
  OMP_FRAME_BYTES,
  verifyNativeProof,
} from "./omp-native.js";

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
const nativeTool = z.strictObject({
  attemptId: z.string(),
  toolCallId: z.string().min(1),
  toolName: z.string().trim().min(1),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().optional(),
  outcome: z.enum(["success", "failure", "uncertain"]),
  audit: observedAudit.optional(),
  instruction: z
    .strictObject({
      subject: z.string().min(1),
      coverage: z.enum(["observed", "partial"]),
    })
    .optional(),
});
const frame = z.looseObject({ type: z.string(), id: z.string().optional() });
export interface OmpNativeChannel {
  key: string;
  identity: NativeIdentity;
  /** Synchronously reverify the owned pane, terminal incarnation and foreground process. */
  assertLive(): void;
}
const usageFields = z.looseObject({
  input: z.number().int().nonnegative().safe().optional(),
  output: z.number().int().nonnegative().safe().optional(),
  cacheRead: z.number().int().nonnegative().safe().optional(),
  cacheWrite: z.number().int().nonnegative().safe().optional(),
  totalTokens: z.number().int().nonnegative().safe().optional(),
  reasoningTokens: z.number().int().nonnegative().safe().optional(),
  tokensMissing: z.boolean().optional(),
  // A zero total can mean free or no known price; OMP does not say which, so it stays unknown.
  // A bad cost leaves missing:cost without discarding the token counts.
  cost: z
    .object({ total: z.number().positive().max(1e9) })
    .optional()
    .catch(undefined),
});
const costOrigin = {
  provider: z.string().trim().min(1).optional().catch(undefined),
  model: z.string().trim().min(1).optional().catch(undefined),
  /** Request start: the time OMP uses to select the rate. */
  timestamp: z.number().int().positive().max(8.64e15).optional().catch(undefined),
};

const dispatchActions: Partial<Record<CommandContract["action"], true>> = {
  "task.dispatch": true,
  "task.dispatch.read": true,
  "task.dispatch.docs": true,
};

/** Exclusive stdio or authenticated channel to owned OMP. Never answers approvals. */
export class OmpBridge {
  readonly epoch = randomUUID();
  private sequence = 0;
  private phase:
    | "starting"
    | "commands"
    | "state"
    | "ack"
    | "verify"
    | "bound"
    | "closed" = "starting";
  private contract?: z.infer<typeof receipt>;
  private acknowledged = false;
  private admitted = false;
  private timer: NodeJS.Timeout;
  private readonly result = Promise.withResolvers<{
    sessionId: string;
    aggregateId: string;
  }>();
  readonly bound = this.result.promise;
  private readonly target: OmpTarget;
  private readonly frames = new Frames(OMP_FRAME_BYTES);
  private readonly native?: OmpNativeChannel;
  private challenge?: string;
  private run?: number;
  private usageSequence = 0;
  private readonly seenMessages = new Set<string>();
  private dispatchAvailable = false;
  private sentAttempt?: string;
  private instructionVersions = new Map<string, string>();

  constructor(
    private readonly journal: Journal,
    target: OmpTarget,
    private readonly output: Readable,
    private readonly input: Writable,
    private readonly assertOwner: () => void,
    private readonly onClose: (error?: unknown) => void,
    timeoutMs = 5000,
    native?: OmpNativeChannel,
  ) {
    this.target = { ...target, grant: { ...target.grant } };
    if (native) {
      if (!/^[0-9a-f]{64}$/.test(native.key))
        throw new Error("Invalid OMP native channel key");
      this.native = {
        key: native.key,
        identity: nativeIdentity.parse(native.identity),
        assertLive: native.assertLive,
      };
    }
    this.assertTarget();
    this.timer = setTimeout(
      () => this.close("OMP activation timed out"),
      timeoutMs,
    );
    void this.bound.catch(() => {});
    output.on("data", this.receive);
    output.once("end", this.disconnect);
    output.once("close", this.disconnect);
    output.once("error", this.disconnect);
    input.once("error", this.disconnect);
    if (this.native) this.send("native_hello", "hello", { nonce: this.epoch });
  }

  /** Trusted in-process entry point; a bound session alone never enables daemon dispatch. */
  dispatch(
    fence: DispatchFence,
    command: Omit<CommandContract, "payloadHash">,
    text: string,
    instructions: readonly DispatchInstruction[] = [],
  ): string {
    if (
      this.phase !== "bound" ||
      !this.dispatchAvailable ||
      this.sentAttempt ||
      this.run !== undefined ||
      !this.input.writable
    )
      throw new Error("OMP binding is not eligible for dispatch");
    const t = this.target,
      g = t.grant;
    if (
      !text.trim() ||
      !dispatchActions[command.action] ||
      command.roomId !== fence.room ||
      command.provider !== "omp" ||
      command.terminalId !== t.terminalId ||
      command.incarnation !== t.incarnation ||
      command.runEvidence !== t.runEvidence ||
      command.taskId !== g.taskId ||
      command.revision !== t.taskRevision ||
      command.resource !== g.resource ||
      command.candidate !== g.candidate ||
      command.planRevision !== g.planRevision
    )
      throw new Error("OMP dispatch does not match the activation contract");
    this.assertTarget();
    const attemptId = `KZ-OMP-${command.id}`;
    const payload = { contract: this.contract!, attemptId, text };
    this.instructionVersions = new Map(instructions.map(({ subject, path, hash }) => {
      const version = this.journal.executionProvenance.currentRecord("source", subject);
      if (!version || version.data.hash !== hash || version.data.reference !== path)
        throw new Error("OMP dispatch instruction version missing or mismatched");
      return [subject, version.id];
    }));
    const nativePayload = { ...payload, instructions };
    const request = this.native
      ? {
          type: "native_dispatch",
          payload: nativePayload,
          proof: this.proof("dispatch", nativePayload),
        }
      : {
          type: "prompt",
          id: attemptId,
          message: `/kz-suv-dispatch-v1 ${JSON.stringify(payload)}`,
        };
    const bytes = Buffer.from(JSON.stringify(request) + "\n");
    if (bytes.length > OMP_FRAME_BYTES)
      throw new Error("OMP dispatch exceeds frame limit");
    const hash = payloadHash(bytes);
    this.journal.commands.prepare({ ...command, payloadHash: hash });
    const state = {
      kind: "omp-dispatch-attempt",
      attemptId,
      sessionId: this.contract!.sessionId,
      epoch: this.epoch,
    };
    const event: Observation = {
      id: `${attemptId}:write`,
      aggregateId: command.id,
      aggregateSequence: 1,
      sourceId: this.sourceId,
      connectionEpoch: this.epoch,
      lifetime: this.contract!.sessionId,
      observedAt: new Date().toISOString(),
      payloadVersion: 1,
      payload: state,
    };
    this.journal.commitAttempt(
      event,
      { version: 1, state },
      {
        id: attemptId,
        commandId: command.id,
        targetSessionId: t.terminalId,
        targetIncarnation: t.incarnation,
        runEvidence: t.runEvidence,
        payloadHash: hash,
      },
      fence,
      () => {
        this.assertTarget();
        if (!this.input.writable || this.phase !== "bound")
          throw new Error("OMP channel is no longer writable");
        this.sentAttempt = attemptId;
        this.input.write(bytes, (error) => {
          if (error) this.disconnect();
        });
      },
    );
    return attemptId;
  }

  private assertTarget(): void {
    this.assertOwner();
    this.native?.assertLive();
    const t = this.target;
    this.journal.policy.assertOmpActivation(
      t.grant,
      t.taskRevision,
      t.terminalId,
      t.incarnation,
      t.runEvidence,
    );
    const pane = this.journal.canonical.entity(t.paneId);
    const terminal = this.journal.canonical.entity(t.terminalId);
    const mapping = this.journal.canonical
      .mappingHistory()
      .findLast((m) => m.relation === "pane-terminal" && m.from === t.paneId);
    if (
      pane?.kind !== "pane" ||
      pane.identity !== "verified" ||
      terminal?.kind !== "terminal" ||
      terminal.identity !== "verified" ||
      terminal.incarnation?.id !== t.incarnation ||
      mapping?.to !== terminal.id ||
      mapping.freshness !== "fresh"
    )
      throw new Error("OMP pane binding is not verified");
  }

  private readonly disconnect = () => this.close("OMP channel disconnected");
  private readonly receive = (chunk: Buffer) => {
    try {
      this.frames.push(chunk, (raw) => this.onFrame(frame.parse(raw)));
    } catch (error) {
      this.close(error instanceof Error ? error.message : "Invalid OMP frame");
    }
  };

  private send(type: string, id: string, fields?: object): void {
    this.input.write(
      JSON.stringify({ ...fields, type, id }) + "\n",
      (error) => {
        if (error) this.disconnect();
      },
    );
  }

  private onFrame(f: z.infer<typeof frame>): void {
    if (this.phase === "closed") return;
    if (this.native) return this.onNativeFrame(f);
    if (f.type === "ready") {
      if (this.phase !== "starting" || f.protocolVersion !== 1)
        throw new Error("Unsupported OMP RPC startup");
      this.phase = "commands";
      this.send("get_available_commands", "commands");
      return;
    }
    if (
      f.type === "response" &&
      f.id === "commands" &&
      this.phase === "commands"
    ) {
      const result = z
        .object({
          commands: z.array(z.object({ name: z.string(), source: z.string() })),
        })
        .safeParse(f.data);
      if (
        f.success !== true ||
        !result.success ||
        !result.data.commands.some(
          (c) => c.name === "kz-suv-bind-v1" && c.source === "extension",
        )
      )
        throw new Error("OMP activation extension is unavailable");
      this.dispatchAvailable = result.data.commands.some(
        (c) => c.name === "kz-suv-dispatch-v1" && c.source === "extension",
      );
      this.phase = "state";
      this.send("get_state", "state");
      return;
    }
    if (f.type === "response" && f.id === "state" && this.phase === "state") {
      if (f.success !== true) throw new Error("OMP state query failed");
      const state = z.object({ sessionId: z.uuid() }).parse(f.data);
      this.assertTarget();
      const g = this.target.grant;
      const contract = (this.contract = {
        nonce: randomUUID(),
        sessionId: state.sessionId,
        taskId: g.taskId,
        revision: this.target.taskRevision,
        scope: JSON.stringify(g),
      });
      this.phase = "ack";
      this.send("prompt", "bind", {
        message: `/kz-suv-bind-v1 ${JSON.stringify(contract)}`,
      });
      return;
    }
    if (
      f.type === "extension_ui_request" &&
      f.method === "notify" &&
      typeof f.message === "string" &&
      f.message.startsWith(marker)
    ) {
      const text = f.message.slice(marker.length);
      if (text === "switch")
        throw new Error("OMP session switched; explicit rebind required");
      if (this.phase === "ack") {
        const echoed = receipt.parse(JSON.parse(text));
        const expected = this.contract!;
        for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
          if (echoed[key] !== expected[key])
            throw new Error("OMP activation acknowledgment mismatch");
        }
        this.acknowledged = true;
      } else if (this.phase === "bound" && this.sentAttempt) {
        const accepted = z
          .strictObject({ contract: receipt, attemptId: z.string() })
          .parse(JSON.parse(text));
        if (
          accepted.attemptId !== this.sentAttempt ||
          JSON.stringify(accepted.contract) !== JSON.stringify(this.contract)
        )
          throw new Error("OMP dispatch acknowledgment mismatch");
        this.journal.commands.reconcile({
          id: `${accepted.attemptId}:ack`,
          attemptId: accepted.attemptId,
          delivery: "acknowledged",
          evidence: `OMP extension accepted ${this.contract!.sessionId} on ${this.epoch}`,
          observedAt: new Date().toISOString(),
        });
      }
    }
    if (this.phase === "ack" && f.type === "response" && f.id === "bind") {
      if (f.success !== true)
        throw new Error("OMP activation command was not admitted");
      this.admitted =
        (f.data as { agentInvoked?: boolean } | undefined)?.agentInvoked ===
        false;
    }
    if (this.phase === "ack" && f.type === "prompt_result" && f.id === "bind") {
      if (f.agentInvoked !== false || f.status !== "completed")
        throw new Error("OMP activation did not complete locally");
      this.admitted = true;
    }
    if (this.phase === "ack" && this.acknowledged && this.admitted) {
      this.phase = "verify";
      this.send("get_state", "verify");
      return;
    }
    if (this.phase === "verify" && f.type === "response" && f.id === "verify") {
      const sessionId = this.contract!.sessionId;
      if (
        f.success !== true ||
        z.object({ sessionId: z.uuid() }).parse(f.data).sessionId !== sessionId
      )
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

  private get sourceId(): string {
    return this.native ? "omp-native-v1" : "omp-rpc-v1";
  }

  private proof(
    role: Parameters<typeof nativeProof>[1],
    payload?: object,
  ): string {
    return nativeProof(
      this.native!.key,
      role,
      this.challenge!,
      this.contract?.nonce ?? this.epoch,
      this.native!.identity,
      payload,
    );
  }

  private onNativeFrame(f: z.infer<typeof frame>): void {
    if (this.phase === "starting" && f.type === "native_challenge") {
      this.challenge = z.uuid().parse(f.challenge);
      const identity = nativeIdentity.parse(f.identity);
      const expected = this.native!.identity;
      if (
        identity.sessionId !== expected.sessionId ||
        identity.terminal !== expected.terminal ||
        identity.pid !== expected.pid ||
        identity.cwd !== expected.cwd ||
        !verifyNativeProof(this.proof("receiver"), f.proof)
      )
        throw new Error("OMP native receiver rejected");
      this.assertTarget();
      const g = this.target.grant;
      this.contract = {
        nonce: this.epoch,
        sessionId: identity.sessionId,
        taskId: g.taskId,
        revision: this.target.taskRevision,
        scope: JSON.stringify(g),
      };
      this.phase = "ack";
      this.send("native_bind", "bind", {
        contract: this.contract,
        proof: this.proof("sender", this.contract),
      });
      return;
    }
    if (
      this.phase === "ack" &&
      f.type === "native_bound" &&
      verifyNativeProof(this.proof("bound", this.contract), f.proof)
    ) {
      this.assertTarget();
      this.persist("activation-ack", { contract: this.contract });
      this.dispatchAvailable = true;
      this.phase = "bound";
      clearTimeout(this.timer);
      this.result.resolve({
        sessionId: this.contract!.sessionId,
        aggregateId: this.aggregateId,
      });
      return;
    }
    if (this.phase === "bound" && f.type === "native_usage") {
      const nativeMessage = z
        .strictObject({
          type: z.literal("native_usage"),
          message: z.unknown(),
          proof: z.string(),
        })
        .safeParse(f);
      if (!nativeMessage.success)
        throw new Error("Invalid OMP native usage envelope");
      const payload = {
        type: "native_usage",
        message: nativeMessage.data.message,
      };
      if (
        !verifyNativeProof(
          this.proof("usage", payload),
          nativeMessage.data.proof,
        )
      )
        throw new Error("Invalid OMP native usage proof");
      const messageData = z
        .object({
          ...costOrigin,
          messageId: z.string().min(1),
          role: z.literal("assistant"),
          usage: usageFields,
          responseId: z.string().optional(),
          attemptId: z.string().optional(),
        })
        .safeParse(nativeMessage.data.message);
      if (!messageData.success) {
        this.observe({
          type: "message_end",
          message: nativeMessage.data.message,
        });
        return;
      }
      this.observe({
        type: "message_end",
        message: { ...messageData.data, messageId: messageData.data.messageId },
      });
      return;
    }
    if (
      this.phase === "bound" &&
      this.sentAttempt &&
      f.type === "native_accepted" &&
      f.attemptId === this.sentAttempt &&
      verifyNativeProof(
        this.proof("accepted", { attemptId: this.sentAttempt }),
        f.proof,
      )
    ) {
      this.assertTarget();
      this.journal.commands.reconcile({
        id: `${this.sentAttempt}:ack`,
        attemptId: this.sentAttempt,
        delivery: "acknowledged",
        evidence: `OMP native extension accepted ${this.contract!.sessionId} on ${this.epoch}`,
        observedAt: new Date().toISOString(),
      });
      // The accepted text names each pinned file; that offers it without proving it was read.
      for (const [subject, sourceVersionId] of this.instructionVersions)
        this.journal.executionProvenance.record({
          kind: "exposure",
          subject: `${subject}:available`,
          instruction: subject,
          sourceVersionId,
          level: "available",
          task: this.target.grant.taskId,
          briefRevision: this.target.taskRevision,
          assignment: this.target.grant.id,
          execution: this.sentAttempt,
          source: this.sourceId,
          sourceIdentity: `${subject}:available`,
          evidence: `${this.sentAttempt}:ack`,
          observedAt: new Date().toISOString(),
          coverage: "observed",
        });
      return;
    }
    if (
      this.phase === "bound" &&
      this.sentAttempt &&
      f.type === "native_tool" &&
      verifyNativeProof(
        this.proof("tool", { type: "native_tool", call: f.call }),
        f.proof,
      )
    ) {
      const call = nativeTool.parse(f.call);
      if (call.attemptId !== this.sentAttempt)
        throw new Error("OMP native tool attempt mismatch");
      const loaded = call.instruction?.subject;
      const sourceVersionId = loaded ? this.instructionVersions.get(loaded) : undefined;
      if (loaded && !sourceVersionId) throw new Error("OMP native tool instruction mismatch");
      this.assertTarget();
      this.recordTool(call, sourceVersionId);
      return;
    }
    if (
      this.phase === "bound" &&
      this.sentAttempt &&
      f.type === "native_assignment_ack" &&
      f.attemptId === this.sentAttempt &&
      typeof f.text === "string" &&
      verifyNativeProof(
        this.proof("assignment_ack", { type: "native_assignment_ack", attemptId: f.attemptId, text: f.text }),
        f.proof,
      )
    ) {
      this.assertTarget();
      const actor = `worker:${this.contract!.sessionId}`;
      // A duplicate or stale acknowledgment for this revision is refused by the store; it never overwrites.
      if (!this.journal.workflow.hasAcknowledgment(this.target.grant.taskId, this.target.taskRevision, actor))
        this.journal.workflow.acknowledge(
          this.target.grant.taskId,
          this.target.taskRevision,
          actor,
          `OMP native assignment acknowledgment on ${this.epoch}; attempt ${this.sentAttempt}: ${f.text}`,
        );
      return;
    }
    if (
      this.phase === "bound" &&
      this.sentAttempt &&
      f.type === "native_turn_end" &&
      f.attemptId === this.sentAttempt &&
      verifyNativeProof(
        this.proof("turn_end", { attemptId: this.sentAttempt }),
        f.proof,
      )
    ) {
      this.assertTarget();
      const attemptId = this.sentAttempt;
      const evidence = `OMP native turn ended ${this.contract!.sessionId} on ${this.epoch}; attempt ${attemptId}`;
      this.journal.commands.reconcile({
        id: `${attemptId}:turn_end`,
        attemptId,
        execution: "execution_observed",
        evidence,
        observedAt: new Date().toISOString(),
      });
      this.journal.recordDispatchTurnEnd(
        this.target.grant.taskId,
        this.target.taskRevision,
        attemptId,
        evidence,
      );
      return;
    }
    throw new Error("Invalid OMP native frame or proof");
  }

  private get aggregateId(): string {
    return `omp:${this.epoch}`;
  }

  private recordTool(call: z.infer<typeof nativeTool>, sourceVersionId: string | undefined): void {
    const { attemptId, toolCallId, toolName, startedAt, endedAt, outcome, instruction, audit } = call;
    const evidence = `${this.aggregateId}:${this.sequence + 1}`;
    // Providers may reuse call IDs; the journal sequence keeps each execution distinct.
    const subject = `${evidence}:${toolCallId}`;
    const identity = {
      task: this.target.grant.taskId,
      briefRevision: this.target.taskRevision,
      assignment: this.target.grant.id,
      execution: attemptId,
      source: this.sourceId,
      sourceIdentity: subject,
      evidence,
      observedAt: new Date().toISOString(),
      occurredAt: startedAt,
      coverage: "observed" as const,
    };
    this.persist("tool_call", call, undefined, () => {
      const provenance = this.journal.executionProvenance;
      provenance.record({
        ...identity,
        kind: "call",
        subject,
        tool: toolName,
        operation: "tool_execution",
        ...(audit ? { audit } : {}),
      });
      provenance.record({
        ...identity,
        kind: "attempt",
        subject: `${subject}:1`,
        call: subject,
        attempt: 1,
        startedAt,
        endedAt,
        outcome,
        attribution: "unknown",
        nativeCorrelation: toolCallId,
      });
      if (instruction && sourceVersionId)
        provenance.record({
          ...identity,
          kind: "exposure",
          subject: `${subject}:loaded`,
          instruction: instruction.subject,
          sourceVersionId,
          level: "loaded",
          coverage: instruction.coverage,
        });
    });
  }

  private persist(
    kind: string,
    fields: object,
    sample?: UsageSample,
    onInsert?: () => void,
  ): void {
    const n = this.sequence + 1;
    const payload = {
      kind,
      coverage: "partial",
      sessionId: this.contract!.sessionId,
      paneId: this.target.paneId,
      terminalId: this.target.terminalId,
      incarnation: this.target.incarnation,
      taskId: this.target.grant.taskId,
      revision: this.target.taskRevision,
      ...fields,
    };
    const observedAt = sample?.observedAt ?? new Date().toISOString();
    this.journal.ingest(
      {
        id: `${this.aggregateId}:${n}`,
        aggregateId: this.aggregateId,
        aggregateSequence: n,
        sourceId: this.sourceId,
        sourceSequence: n,
        connectionEpoch: this.epoch,
        lifetime: this.contract!.sessionId,
        observedAt,
        payloadVersion: 1,
        payload,
      },
      { version: n, state: payload },
      undefined,
      undefined,
      sample
        ? () => {
            this.journal.usage.record(sample);
          }
        : onInsert,
    );
    this.sequence = n;
  }

  private observe(f: z.infer<typeof frame>): void {
    if (f.type === "agent_start") this.run = this.sequence + 1;
    const run = this.run;
    if (run === undefined && !(this.native && f.type === "message_end")) return;
    let details: object;
    let sample: UsageSample | undefined;
    let usageMessageId: string | undefined;
    switch (f.type) {
      case "agent_start":
      case "turn_start":
      case "turn_end":
        details = {};
        break;
      case "agent_end":
        details = { terminal: f.isTerminal === true };
        break;
      case "tool_execution_start":
      case "tool_execution_end":
        if (typeof f.toolCallId !== "string" || typeof f.toolName !== "string")
          return;
        details = {
          toolCallId: f.toolCallId,
          tool: f.toolName,
          error: typeof f.isError === "boolean" ? f.isError : null,
        };
        break;
      case "extension_ui_request":
        if (
          f.method !== "select" ||
          f.approval !== true ||
          typeof f.toolCallId !== "string"
        )
          return;
        details = {
          toolCallId: f.toolCallId,
          requestId: f.id,
          status: "requested",
        };
        break;
      case "message_end": {
        const m = z
          .object({
            ...costOrigin,
            role: z.literal("assistant"),
            messageId: z.string().min(1).optional(),
            usage: usageFields,
            responseId: z.string().optional(),
            attemptId: z.string().optional(),
          })
          .safeParse(f.message);
        if (!m.success) {
          details = { gap: "omp:unsupported-message-usage" };
          break;
        }
        const {
          input,
          output,
          cacheRead,
          cacheWrite,
          totalTokens,
          reasoningTokens,
          tokensMissing,
          cost,
        } = m.data.usage;
        const { provider, model, timestamp } = m.data;
        const messageId = z
          .string()
          .min(1)
          .safeParse(f.messageId ?? m.data.messageId);
        details = {
          responseId: m.data.responseId,
          messageId: messageId.success ? messageId.data : undefined,
          usage: {
            input,
            output,
            cacheRead,
            cacheWrite,
            totalTokens,
            reasoningTokens,
            tokensMissing,
          },
          semantics: messageId.success
            ? "delta-per-message"
            : "unverified-missing-message-id",
        };
        if (!messageId.success) {
          details = { ...details, gap: "omp:unsupported-message-id" };
          break;
        }
        if (this.seenMessages.has(messageId.data)) return;
        usageMessageId = messageId.data;
        const sequence = this.usageSequence;
        sample = {
          schemaVersion: 1,
          provider: "omp",
          nativeSession: this.contract!.sessionId,
          sourceSample: `${this.epoch}:${messageId.data}`,
          epoch: this.epoch,
          sequence,
          observedAt: new Date().toISOString(),
          semantics: "delta",
          counters: {
            input: tokensMissing ? null : (input ?? null),
            output: tokensMissing ? null : (output ?? null),
            reasoning: tokensMissing ? null : (reasoningTokens ?? null),
            cacheRead: tokensMissing ? null : (cacheRead ?? null),
            cacheWrite: tokensMissing ? null : (cacheWrite ?? null),
          },
          tokenContract: {
            cache: "disjoint",
            reasoning: "included-in-output",
            evidence:
              "OMP 19.8.6 Usage contract: input excludes cache; reasoningTokens included in output",
          },
          ...(cost &&
          provider &&
          model &&
          timestamp &&
          !tokensMissing &&
          input !== undefined &&
          output !== undefined
            ? {
                cost: {
                  kind: "estimate" as const,
                  amountMicros: Math.round(cost.total * 1e6),
                  currency: "USD",
                  model: `${provider}/${model}`,
                  priceRevision: "not reported by OMP",
                  effectiveAt: new Date(timestamp).toISOString(),
                  method:
                    "OMP usage.cost.total: server-reported when available, otherwise OMP model pricing",
                  evidence: `${this.aggregateId}:${this.sequence + 1}`,
                },
              }
            : {}),
          ...(this.native &&
          this.sentAttempt &&
          m.data.attemptId === this.sentAttempt
            ? {
                attribution: {
                  taskId: this.target.grant.taskId,
                  assignmentId: this.target.grant.id,
                  executionId: this.sentAttempt,
                  briefRevision: this.target.taskRevision,
                  evidence: `${this.aggregateId}:${this.sequence + 1}:attempt:${this.sentAttempt}`,
                },
              }
            : {}),
          evidence: `${this.aggregateId}:${this.sequence + 1}`,
          coverage: "partial",
        };
        break;
      }
      default:
        return;
    }
    this.assertTarget();
    this.persist(
      f.type === "extension_ui_request" ? "approval-requested" : f.type,
      { ...(run === undefined ? {} : { observedRun: run }), ...details },
      sample,
    );
    if (sample) {
      this.usageSequence++;
      this.seenMessages.add(usageMessageId!);
    }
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
      try {
        this.persist("binding-invalidated", {
          reason: "connection or authority no longer verified",
        });
      } catch (error) {
        this.onClose(error);
        return;
      }
    }
    this.onClose();
  }
}
