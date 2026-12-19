import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Journal } from "../persistence/journal.js";
import { OutputWire, type OutputFrame } from "./output-wire.js";

const helloSchema = z.object({
  generation: z.literal(1),
  version: z.string().min(1),
  core: z.object({ id: z.string().min(1) }),
  methods: z.array(z.string()),
});
const readSchema = z.object({
  text: z.string(),
  complete: z.boolean(),
  how: z.enum(["screen", "history", "stitched"]),
  why: z.enum(["working", "blocked", "error", "gap", "unaligned"]).nullish(),
});
export interface OutputTarget {
  endpoint: string;
  coreId: string;
  version: string;
  terminal: string;
  incarnation: string;
  epoch: string;
  evidence: readonly string[];
}
export interface OutputPermission {
  /** Must revalidate canonical target/lifecycle and authority, including after async calls. */
  verify(
    target: Readonly<OutputTarget>,
    operation: "observe" | "interacting-read",
  ): boolean;
}
export interface OutputObservation {
  id: string;
  target: OutputTarget;
  observedAt: string;
  mode: "observe" | "read";
  complete: boolean;
  sourceComplete: boolean | null;
  how: "paint-stream" | "screen" | "history" | "stitched";
  why: string | null;
  gaps: string[];
  truncated: boolean;
  receivedBytes: number;
  repaint: "possible-unmarked";
  contextConfidence: "partial";
  artifactId: string | null;
}
export interface OutputSink {
  /** Diagnostic capture is opt-in; sink must enforce redaction, retention and bounds. */
  save(text: string): string;
}

/** One selected target per connection; no automatic reconnect or terminal.read fallback. */
export class OutputCollector {
  private readonly target: OutputTarget;
  private wire: OutputWire | undefined;
  private channel: number | undefined;
  private active = false;
  private streamEnded = false;
  private observation: OutputObservation;
  private retained: Buffer[] = [];
  private retainedBytes = 0;
  private sequence = 0;
  private readonly aggregate = `output:${randomUUID()}`;
  constructor(
    target: OutputTarget,
    private permission: OutputPermission,
    private journal: Journal,
    private maxBytes = 65536,
    private sink?: OutputSink,
  ) {
    if (
      !target.evidence.length ||
      !target.coreId ||
      !target.version ||
      !target.terminal ||
      !target.epoch ||
      !target.incarnation ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > 1048576
    )
      throw new Error("Bounded verified output target required");
    this.target = structuredClone(target);
    this.observation = {
      id: randomUUID(),
      target: this.target,
      observedAt: new Date().toISOString(),
      mode: "observe",
      complete: false,
      sourceComplete: null,
      how: "paint-stream",
      why: "paint-not-transcript",
      gaps: ["initial-history-not-covered"],
      truncated: false,
      receivedBytes: 0,
      repaint: "possible-unmarked",
      contextConfidence: "partial",
      artifactId: null,
    };
  }
  snapshot(): OutputObservation {
    return structuredClone(this.observation);
  }
  private allowed(op: "observe" | "interacting-read"): void {
    if (!this.permission.verify(structuredClone(this.target), op))
      throw new Error("Output authority or target binding invalid");
  }
  private async connect(
    op: "observe" | "interacting-read",
  ): Promise<OutputWire> {
    this.allowed(op);
    if (this.active) throw new Error("Collector already used");
    this.active = true;
    const wire = new OutputWire(this.target.endpoint, 3000, () => {
      if (this.wire !== wire) return;
      this.channel = undefined;
      this.gap("disconnected");
      this.persist();
    });
    this.wire = wire;
    try {
      const hello = helloSchema.parse(
        await wire.request("hello", { framed: true }),
      );
      this.allowed(op);
      if (
        hello.core.id !== this.target.coreId ||
        hello.version !== this.target.version ||
        !hello.methods.includes(
          op === "observe" ? "terminal.attach" : "terminal.read",
        )
      )
        throw new Error("Output capability mismatch");
      return wire;
    } catch {
      wire.close();
      throw new Error("Output negotiation failed");
    }
  }
  async observe(): Promise<OutputObservation> {
    const wire = await this.connect("observe");
    try {
      const attached = z
        .object({
          channel: z.number().int().positive(),
          terminal: z.object({ address: z.string(), state: z.literal("live") }),
        })
        .parse(
          await wire.request(
            "terminal.attach",
            {
              terminal: this.target.terminal,
              observe: true,
              cols: 0,
              rows: 0,
              history: 0,
            },
            (f) => this.frame(f),
          ),
        );
      this.allowed("observe");
      if (attached.terminal.address !== this.target.terminal)
        throw new Error("Attach target mismatch");
      if (!this.streamEnded) this.channel = attached.channel;
      this.persist();
      return this.snapshot();
    } catch {
      wire.close();
      throw new Error("Observer attach failed");
    }
  }
  /** Pinned API has no passive-only switch: require interacting-read authority BEFORE RPC. */
  async read(): Promise<OutputObservation> {
    const wire = await this.connect("interacting-read");
    try {
      const result = readSchema.parse(
        await wire.request("terminal.read", {
          terminal: this.target.terminal,
          lines: 0,
        }),
      );
      this.allowed("interacting-read");
      this.observation.mode = "read";
      this.observation.how = result.how;
      this.observation.sourceComplete = result.complete;
      this.observation.why = result.why ?? null;
      this.observation.gaps =
        result.complete && !result.why
          ? []
          : [result.why ?? "source-incomplete"];
      this.capture(Buffer.from(result.text));
      this.observation.complete =
        result.complete && !result.why && !this.observation.truncated;
      this.persist();
      return this.snapshot();
    } finally {
      this.wire = undefined;
      wire.close();
    }
  }
  private capture(bytes: Buffer): void {
    this.observation.receivedBytes = Math.min(
      Number.MAX_SAFE_INTEGER,
      this.observation.receivedBytes + bytes.length,
    );
    if (this.observation.receivedBytes > this.maxBytes) {
      this.observation.truncated = true;
      this.observation.complete = false;
      this.gap("collector-bound");
      // Never redact a truncated secret prefix as though it were a complete value.
      this.retained = [];
      this.retainedBytes = 0;
    }
    // No text retention at all by default. Opt-in capture copies only the bounded prefix.
    if (
      this.sink &&
      !this.observation.truncated &&
      this.retainedBytes < this.maxBytes
    ) {
      const part = Buffer.from(
        bytes.subarray(0, this.maxBytes - this.retainedBytes),
      );
      this.retained.push(part);
      this.retainedBytes += part.length;
    }
  }
  private frame(frame: OutputFrame): void {
    this.allowed("observe");
    if (frame.kind === 0) {
      this.capture(frame.payload);
      this.wire?.credit(frame.channel, frame.payload.length);
    } else if (frame.kind === 3 && frame.payload.length === 4)
      this.gap("resize-repaint");
    else if (frame.kind === 2) {
      this.streamEnded = true;
      this.channel = undefined;
      this.gap("stream-ended");
      this.persist();
    } else throw new Error("Unsupported observer frame");
  }
  private gap(reason: string): void {
    this.observation.complete = false;
    if (!this.observation.gaps.includes(reason))
      this.observation.gaps.push(reason);
  }
  private persist(): void {
    this.observation.observedAt = new Date().toISOString();
    this.journal.ingest(
      {
        id: randomUUID(),
        aggregateId: this.aggregate,
        aggregateSequence: ++this.sequence,
        sourceId: "herdr-output",
        connectionEpoch: this.target.epoch,
        lifetime: this.target.incarnation,
        observedAt: this.observation.observedAt,
        payloadVersion: 1,
        payload: this.snapshot(),
      },
      { version: this.sequence, state: this.snapshot() },
    );
  }
  /** Flush bounded diagnostic once, then discard memory. A fresh lifecycle verification needs a new collector. */
  close(): OutputObservation {
    const wire = this.wire;
    if (this.channel !== undefined) wire?.detach(this.channel);
    this.wire = undefined;
    this.channel = undefined;
    wire?.close();
    if (this.observation.mode === "observe") this.gap("observer-detached");
    try {
      if (this.sink && this.retainedBytes)
        this.observation.artifactId = this.sink.save(
          Buffer.concat(this.retained, this.retainedBytes).toString("utf8"),
        );
    } finally {
      this.retained = [];
      this.retainedBytes = 0;
    }
    this.persist();
    return this.snapshot();
  }
}
