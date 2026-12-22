import { createWriteStream, type WriteStream } from "node:fs";
import { finished } from "node:stream/promises";
import pino, { type DestinationStream, type Logger } from "pino";
import type { LogLevel } from "../config/schema.js";
import { redactLogLine, redactValue } from "./redact.js";

export interface LoggerOptions {
  readonly level: LogLevel;
  readonly file?: string;
  /** Test/embedded sink; when given, `file` is ignored. Caller owns its lifetime. */
  readonly destination?: DestinationStream;
  readonly redactExtraKeys?: readonly string[];
  readonly base?: Record<string, unknown>;
}

export interface RuntimeLogger {
  readonly pino: Logger;
  /** Resolves on the first sink failure; shared by child loggers. */
  readonly failure: Promise<Error>;
  info(bindings: Record<string, unknown> | string, message?: string): void;
  warn(bindings: Record<string, unknown> | string, message?: string): void;
  error(bindings: Record<string, unknown> | string, message?: string): void;
  debug(bindings: Record<string, unknown> | string, message?: string): void;
  child(bindings: Record<string, unknown>): RuntimeLogger;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** Stream wrapper enforcing redaction on every line before it reaches the sink. */
class RedactingDestination implements DestinationStream {
  private readonly inner: DestinationStream;
  private readonly extraKeys: readonly string[];
  private readonly onError: (error: Error) => void;

  constructor(
    inner: DestinationStream,
    extraKeys: readonly string[],
    onError: (error: Error) => void,
  ) {
    this.inner = inner;
    this.extraKeys = extraKeys;
    this.onError = onError;
  }

  write(line: string): void {
    try {
      this.inner.write(redactLogLine(line, this.extraKeys));
    } catch (error) {
      this.onError(error as Error);
    }
  }
}

export function createLogger(options: LoggerOptions): RuntimeLogger {
  const extraKeys = options.redactExtraKeys ?? [];
  const failed = Promise.withResolvers<Error>();
  let sinkError: Error | null = null;
  const onError = (error: Error): void => {
    if (sinkError) return;
    sinkError = error;
    // Never echo sink error text: it can contain operator paths or credentials.
    process.stderr.write("kz-suv: log sink failed; stopping daemon\n");
    failed.resolve(error);
  };
  const ownedFile: WriteStream | null = options.destination
    ? null
    : createWriteStream(options.file ?? "/dev/null", {
        flags: "a",
        mode: 0o600,
      });
  ownedFile?.on("error", onError);
  const sink = new RedactingDestination(
    options.destination ?? ownedFile!,
    extraKeys,
    onError,
  );
  let closePromise: Promise<void> | null = null;

  const pinoLogger = pino(
    {
      level: options.level,
      base: { component: "kz-suv", ...(options.base ?? {}) },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label }),
      },
    },
    sink,
  );

  const wrap = (logger: Logger): RuntimeLogger => ({
    pino: logger,
    failure: failed.promise,
    info(bindings, message) {
      if (typeof bindings === "string") logger.info(redactValue(bindings));
      else
        logger.info(
          redactValue(bindings),
          message === undefined ? undefined : redactTextValue(message),
        );
    },
    warn(bindings, message) {
      if (typeof bindings === "string") logger.warn(redactTextValue(bindings));
      else
        logger.warn(
          redactValue(bindings),
          message === undefined ? undefined : redactTextValue(message),
        );
    },
    error(bindings, message) {
      if (typeof bindings === "string") logger.error(redactTextValue(bindings));
      else
        logger.error(
          redactValue(bindings),
          message === undefined ? undefined : redactTextValue(message),
        );
    },
    debug(bindings, message) {
      if (typeof bindings === "string") logger.debug(redactTextValue(bindings));
      else
        logger.debug(
          redactValue(bindings),
          message === undefined ? undefined : redactTextValue(message),
        );
    },
    child(bindings) {
      return wrap(
        logger.child(redactValue(bindings) as Record<string, unknown>),
      );
    },
    async flush() {
      if (sinkError) throw sinkError;
      pinoLogger.flush();
      if (ownedFile) {
        const barrier = Promise.withResolvers<void>();
        ownedFile.write("", (error) =>
          error ? barrier.reject(error) : barrier.resolve(),
        );
        await barrier.promise;
      }
      if (sinkError) throw sinkError;
    },
    close() {
      if (closePromise) return closePromise;
      closePromise = (async () => {
        pinoLogger.flush();
        if (ownedFile) {
          const done = finished(ownedFile);
          ownedFile.end();
          await done;
        }
        if (sinkError) throw sinkError;
      })();
      return closePromise;
    },
  });

  return wrap(pinoLogger);
}

function redactTextValue(value: string): string {
  return redactValue(value) as string;
}
