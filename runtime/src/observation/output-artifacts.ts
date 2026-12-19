import { randomUUID, createHash } from "node:crypto";
import {
  mkdirSync,
  lstatSync,
  chmodSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { Journal } from "../persistence/journal.js";
import { redactText } from "../logging/redact.js";
import type { OutputSink } from "./output.js";

export interface DiagnosticPolicy {
  directory: string;
  ttlMs: number;
  maxFiles: number;
  maxBytes: number;
  /** Explicit domain scrubber: generic patterns cannot identify arbitrary terminal secrets. */
  redact: (text: string) => string;
}
/** Exclusive owned directory. Files are bounded redacted diagnostics, never transcripts. */
export class OutputArtifacts implements OutputSink {
  private readonly policy: DiagnosticPolicy;
  constructor(
    policy: DiagnosticPolicy,
    private journal: Journal,
  ) {
    if (
      !path.isAbsolute(policy.directory) ||
      !Number.isSafeInteger(policy.ttlMs) ||
      policy.ttlMs < 1 ||
      policy.ttlMs > 604800000 ||
      !Number.isSafeInteger(policy.maxFiles) ||
      policy.maxFiles < 1 ||
      policy.maxFiles > 1000 ||
      !Number.isSafeInteger(policy.maxBytes) ||
      policy.maxBytes < 1 ||
      policy.maxBytes > 1048576
    )
      throw new Error("Explicit bounded diagnostic policy required");
    this.policy = { ...policy };
    mkdirSync(policy.directory, { recursive: true, mode: 0o700 });
    const dir = lstatSync(policy.directory);
    if (
      !dir.isDirectory() ||
      dir.isSymbolicLink() ||
      dir.uid !== process.getuid?.()
    )
      throw new Error("Artifact directory not owned");
    chmodSync(policy.directory, 0o700);
    this.prune();
  }
  private files(): { name: string; expires: number }[] {
    return readdirSync(this.policy.directory)
      .map((name) => {
        const m = /^(\d+)-([0-9a-f-]{36})\.txt$/.exec(name);
        if (!m) throw new Error("Unrecognized artifact directory entry");
        const stat = lstatSync(path.join(this.policy.directory, name));
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          stat.uid !== process.getuid?.()
        )
          throw new Error("Unsafe artifact entry");
        return { name, expires: Number(m[1]) };
      })
      .sort((a, b) => a.expires - b.expires || a.name.localeCompare(b.name));
  }
  private record(id: string, state: Record<string, unknown>): void {
    const now = new Date().toISOString();
    this.journal.ingest(
      {
        id: randomUUID(),
        aggregateId: `output-artifact-event:${randomUUID()}`,
        aggregateSequence: 1,
        sourceId: "output-artifacts",
        connectionEpoch: "local",
        lifetime: id,
        observedAt: now,
        payloadVersion: 1,
        payload: { id, ...state },
      },
      { version: 1, state: { id, ...state } },
    );
  }
  /** Call at maintenance/startup and before every write; expired references remain explicit. */
  prune(reserve = 0): void {
    const files = this.files();
    let remaining = files.length;
    for (const file of files) {
      if (
        file.expires <= Date.now() ||
        remaining + reserve > this.policy.maxFiles
      ) {
        unlinkSync(path.join(this.policy.directory, file.name));
        remaining--;
        this.record(file.name, {
          state: "deleted",
          reason: file.expires <= Date.now() ? "expired" : "quota",
        });
      }
    }
  }
  save(text: string): string {
    // Scrub before applying the final byte bound; a cut must not expose a secret prefix.
    const redacted = redactText(this.policy.redact(text));
    const bytes = Buffer.from(redacted);
    const body = bytes.subarray(0, this.policy.maxBytes);
    this.prune(1);
    const expires = Date.now() + this.policy.ttlMs;
    const id = `${expires}-${randomUUID()}.txt`;
    const file = path.join(this.policy.directory, id);
    writeFileSync(file, body, { flag: "wx", mode: 0o600 });
    try {
      this.record(id, {
        state: "retained",
        reference: file,
        expiresAt: new Date(expires).toISOString(),
        bytes: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
        redacted: true,
        truncated: bytes.length > body.length,
        coverage: "diagnostic-only",
      });
    } catch (error) {
      unlinkSync(file);
      throw error;
    }
    return id;
  }
}
