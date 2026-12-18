import { existsSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { StringDecoder } from 'node:string_decoder';
import type { Context } from '../config/load.js';
import { EXIT } from '../errors.js';
import { redactLogLine } from '../logging/redact.js';

export interface LogsOptions {
  readonly context: Context;
  /** Maximum number of trailing lines to return. */
  readonly lines?: number;
  readonly follow?: boolean;
  /** Test seam: write each redacted line here instead of stdout. */
  readonly write?: (line: string) => void;
  /** Test seam: bound follow mode (ms). Defaults to following until signalled. */
  readonly followForMs?: number;
}

export interface LogsResult {
  readonly kind: 'ok' | 'missing_file';
  readonly emitted: number;
}

/** Reads only the tail of the log file: no full-file scan for large logs. */
async function tailSnapshot(file: string, lines: number): Promise<{ buffer: Buffer; offset: number }> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const chunkSize = 64 * 1024;
    let position = size;
    let buffer = Buffer.alloc(0);
    let count = 0;
    while (position > 0 && count <= lines) {
      const readSize = Math.min(chunkSize, position);
      position -= readSize;
      const chunk = Buffer.alloc(readSize);
      await handle.read(chunk, 0, readSize, position);
      buffer = Buffer.concat([chunk, buffer]);
      count = 0;
      for (const byte of buffer) if (byte === 0x0a) count += 1;
    }
    return { buffer, offset: size };
  } finally {
    await handle.close();
  }
}

/** Emits lines appended after `startOffset` until the window ends or a signal arrives. */
async function followFile(
  file: string,
  startOffset: number,
  decoder: StringDecoder,
  pending: string,
  emit: (line: string) => void,
  followForMs: number | undefined,
): Promise<void> {
  let offset = startOffset;
  let stopped = false;
  const stop = (): void => {
    stopped = true;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const deadline = followForMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + followForMs;
  try {
    while (!stopped && Date.now() < deadline) {
      await delay(250);
      let size: number;
      try {
        size = statSync(file).size;
      } catch {
        continue; // rotated or removed; keep polling until the window ends
      }
      if (size < offset) {
        // Truncated/rotated: restart from the beginning of the new file.
        offset = 0;
        pending = '';
        decoder = new StringDecoder('utf8');
      }
      if (size === offset) continue;
      const handle = await open(file, 'r');
      try {
        const length = size - offset;
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, offset);
        offset += bytesRead;
        pending += decoder.write(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
      const parts = pending.split('\n');
      pending = parts.pop() ?? '';
      for (const part of parts) if (part.length > 0) emit(part);
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

/**
 * Prints redacted log lines. Redaction is applied again on read: the file may
 * predate a redaction rule or have been written by another writer.
 */
export async function readLogs(options: LogsOptions): Promise<LogsResult> {
  const { context } = options;
  const { config } = context;
  const file = config.logging.file;
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const extraKeys = config.logging.redactExtraKeys;

  if (!existsSync(file)) return { kind: 'missing_file', emitted: 0 };

  const lines = Math.max(1, Math.min(options.lines ?? 200, 100_000));
  let emitted = 0;
  const snapshot = await tailSnapshot(file, lines);
  const decoder = new StringDecoder('utf8');
  const text = options.follow ? decoder.write(snapshot.buffer) : snapshot.buffer.toString('utf8');
  const initial = text.split('\n');
  const pending = initial.pop() ?? '';
  if (!options.follow && pending.length > 0) initial.push(pending);
  for (const line of initial.slice(-lines)) {
    write(redactLogLine(line, extraKeys).trimEnd());
    emitted += 1;
  }

  if (options.follow) {
    await followFile(
      file,
      snapshot.offset,
      decoder,
      pending,
      (line) => {
        write(redactLogLine(line, extraKeys).trimEnd());
        emitted += 1;
      },
      options.followForMs,
    );
  }

  return { kind: 'ok', emitted };
}

export function exitCodeForLogs(result: LogsResult): number {
  return result.kind === 'ok' ? EXIT.ok : EXIT.notRunning;
}
