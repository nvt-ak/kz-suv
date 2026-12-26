#!/usr/bin/env node
import { ensureDataLayout, inspectDataLayout } from "./config/dirs.js";
import { readFlags, loadContext, type Context } from "./config/load.js";
import { EXIT, OwnershipError } from "./errors.js";
import { createLogger } from "./logging/logger.js";
import { redactValue } from "./logging/redact.js";
import { startDaemon, RUNTIME_VERSION, type DaemonHandle } from "./daemon.js";
import { exitCodeForStart, startProcess } from "./lifecycle/supervisor.js";
import {
  exitCodeForStop,
  readStatus,
  stopProcess,
} from "./lifecycle/control.js";
import { exitCodeForLogs, readLogs } from "./commands/logs.js";
import { createHttpAuditBackend, serveAuditMcp } from "./mcp/audit.js";
import { readAuditExperiment } from "./commands/audit-experiment.js";
import { runSetupCommand } from "./commands/setup-cli.js";

const USAGE = `kz-suv runtime (KZ-05 lifecycle bootstrap)

Usage: kz-suv <command> [options]

Commands:
  start     Start the daemon and wait until it reports ready
  restart   Stop a running daemon, or start if absent; never bypass retained ownership
  recover   Explicit operator recovery; starts only after retained-owner checks
  status    Report process lifecycle state (never implies dispatch readiness)
  stop      Stop the daemon owned by this data directory
  config    Print the effective, redacted configuration
  logs      Print recent daemon log lines (redacted on read)
  audit-mcp Serve read-only audit tools over MCP stdio (JSON-RPC)
  audit-experiment Evaluate matched checkpoint evidence from JSON on stdin
  setup     Merge portable agent guidance with reversible .bak backups
  uninstall Remove setup-managed instructions; preserve daemon and data

Options:
  --data-dir <path>        Data root (default: $KZ_SUV_DATA_DIR or ~/.local/share/kz-suv)
  --scope <scope>          setup/uninstall: project or global (prompt if interactive)
  --project <path>         setup/uninstall project directory (default: current directory)
  --yes                   setup/uninstall: confirm changes without a prompt
  --recovery-file <path>   recover: owner-only reconciliation manifest (never for start)
  --config <path>          Config file (default: <data-dir>/kz-suv.config.json)
  --log-level <level>      trace|debug|info|warn|error|fatal
  --log-file <path>        Log file (default: <data-dir>/logs/daemon.log)
  --web-port <n>           Dashboard port (default: 4310, loopback only)
  --heartbeat-ms <n>       Heartbeat interval in ms
  --start-timeout-ms <n>   Ready timeout for start
  --stop-timeout-ms <n>    Exit timeout for stop
  --lines <n>              logs: number of trailing lines (default 200)
  --follow                 logs: keep streaming new lines
  --no-enforce-node-version  Do not refuse to run on an unexpected Node version
  --json                   Machine-readable output where supported
  --help                   Show this help

Exit codes:
  0 ok · 1 error · 2 invalid configuration · 3 already running · 4 not running
  5 stale lock (remove manually after confirming no runtime runs) · 6 refused
  (ownership/authority) · 7 node version mismatch · 8 timeout
`;

/** Flags that consume the following token as their value. */
const VALUE_FLAGS: Record<string, true> = {
  "--data-dir": true,
  "--config": true,
  "--log-level": true,
  "--log-file": true,
  "--web-port": true,
  "--heartbeat-ms": true,
  "--start-timeout-ms": true,
  "--stop-timeout-ms": true,
  "--lines": true,
  "--recovery-file": true,
  "--scope": true,
  "--project": true,
};

/** Flags that stand alone. Anything else is rejected, so removed options fail loudly. */
const BOOLEAN_FLAGS: Record<string, true> = {
  "--follow": true,
  "--yes": true,
  "--json": true,
  "--automatic-restart": true,
  "--help": true,
  "-h": true,
  "--enforce-node-version": true,
  "--no-enforce-node-version": true,
};

function flagName(token: string): string {
  const eq = token.indexOf("=");
  return eq === -1 ? token : token.slice(0, eq);
}

/** Returns the first unrecognised flag, or null. */
function unknownFlag(argv: readonly string[]): string | null {
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined || !token.startsWith("-")) continue;
    const name = flagName(token);
    if (VALUE_FLAGS[name] === true) {
      const hasInlineValue = name !== token;
      if (!hasInlineValue) index += 1;
      continue;
    }
    if (BOOLEAN_FLAGS[name] === true) continue;
    return name;
  }
  return null;
}

/** First bare token, skipping values consumed by value-taking flags. */
function firstPositional(argv: readonly string[]): string | null {
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (token.startsWith("-")) {
      if (VALUE_FLAGS[flagName(token)] === true && flagName(token) === token)
        index += 1;
      continue;
    }
    return token;
  }
  return null;
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function nodeVersionMismatch(context: Context): string | null {
  if (!context.config.runtime.enforceExactNodeVersion) return null;
  const actual = process.version.replace(/^v/, "");
  if (actual === context.config.runtime.expectedNodeVersion) return null;
  return (
    `expected Node ${context.config.runtime.expectedNodeVersion}, running ${actual}; ` +
    "use --no-enforce-node-version to override"
  );
}

async function runDaemonChild(
  context: Context,
  recoveryFile?: string,
  automaticRestart = false,
): Promise<number> {
  ensureDataLayout([
    context.paths.dataDir,
    context.paths.logsDir,
    context.paths.artifactsDir,
    context.paths.snapshotsDir,
    context.paths.runtimeDir,
  ]);
  const logger = createLogger({
    level: context.config.logging.level,
    file: context.config.logging.file,
    redactExtraKeys: context.config.logging.redactExtraKeys,
    base: { pid: process.pid },
  });

  let handle: DaemonHandle;
  try {
    handle = startDaemon({
      context,
      logger,
      loggerOwnership: "daemon",
      recoveryFile,
      automaticRestart,
    });
  } catch (error) {
    if (error instanceof OwnershipError) {
      logger.error(
        { event: "daemon.start_refused", reason: error.message },
        "refusing to start",
      );
      await logger.close();
      switch (error.inspectionKind) {
        case "held":
          return EXIT.alreadyRunning;
        case "stale":
        case "corrupt":
          return EXIT.stale;
        case "unverified":
          return EXIT.refused;
        case "absent":
          return EXIT.error;
      }
    }
    logger.error(
      { event: "daemon.start_failed", err: error },
      "daemon failed to start",
    );
    await logger.close();
    return EXIT.error;
  }

  const stop = (signal: string): void => {
    void handle.shutdown(signal).catch(() => {});
  };
  const onTerm = (): void => stop("SIGTERM");
  const onInt = (): void => stop("SIGINT");
  const onException = (error: Error): void => {
    logger.error(
      { event: "daemon.uncaught_exception", err: error },
      "uncaught exception",
    );
  };
  const onRejection = (reason: unknown): void => {
    logger.error(
      { event: "daemon.unhandled_rejection", err: reason },
      "unhandled rejection",
    );
  };
  process.on("SIGTERM", onTerm);
  process.on("SIGINT", onInt);
  process.on("uncaughtException", onException);
  process.on("unhandledRejection", onRejection);

  try {
    await handle.ready;
    const result = await handle.stopped;
    return result.failed ? EXIT.error : EXIT.ok;
  } finally {
    process.off("SIGTERM", onTerm);
    process.off("SIGINT", onInt);
    process.off("uncaughtException", onException);
    process.off("unhandledRejection", onRejection);
    await handle.shutdown("child_exit");
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const flags = readFlags(argv);
  if (flags.has("--help") || argv.includes("-h")) {
    process.stdout.write(USAGE);
    return EXIT.ok;
  }

  const rejected = unknownFlag(argv);
  if (rejected !== null) {
    process.stderr.write(`unknown option: ${rejected}\n\n${USAGE}`);
    return EXIT.config;
  }

  // Positional command; flags before it are allowed (see firstPositional).
  const command = firstPositional(argv) ?? "help";
  if (command === "help") {
    process.stdout.write(USAGE);
    return EXIT.ok;
  }

  const known = new Set([
    "start",
    "restart",
    "recover",
    "status",
    "stop",
    "config",
    "logs",
    "audit-mcp",
    "audit-experiment",
    "setup",
    "uninstall",
    "__daemon",
  ]);
  if (!known.has(command)) {
    process.stderr.write(`unknown command: ${command}\n\n${USAGE}`);
    return EXIT.config;
  }

  if (command !== "setup" && command !== "uninstall" && ["--scope", "--project", "--yes"].some(flag => flags.has(flag))) {
    process.stderr.write("--scope, --project and --yes are only valid with setup/uninstall\n");
    return EXIT.config;
  }

  if (command === "audit-experiment") {
    try {
      process.stdout.write(
        `${JSON.stringify(await readAuditExperiment(process.stdin))}\n`,
      );
      return EXIT.ok;
    } catch {
      process.stderr.write("Invalid audit experiment input\n");
      return EXIT.config;
    }
  }

  let context: Context;
  try {
    context = loadContext({ argv });
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    const issues = (error as { issues?: readonly string[] }).issues;
    if (issues)
      for (const issue of issues) process.stderr.write(`  - ${issue}\n`);
    return EXIT.config;
  }

  const mismatch = nodeVersionMismatch(context);
  if (mismatch !== null && command !== "__daemon") {
    process.stderr.write(`${mismatch}\n`);
    return EXIT.nodeMismatch;
  }

  if (command === "setup" || command === "uninstall") {
    return runSetupCommand(command, flags, context.paths.dataDir);
  }

  // Existing data/runtime paths must already be owner-only (plan §7). Validate
  // without creating or chmodding anything; refuse rather than relax.
  try {
    inspectDataLayout([
      context.paths.dataDir,
      context.paths.logsDir,
      context.paths.artifactsDir,
      context.paths.snapshotsDir,
      context.paths.runtimeDir,
    ]);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    const issues = (error as { issues?: readonly string[] }).issues;
    if (issues)
      for (const issue of issues) process.stderr.write(`  - ${issue}\n`);
    return EXIT.refused;
  }

  const json = flags.has("--json");
  const recoveryFile = flags.get("--recovery-file");
  if (
    (command === "recover" && !recoveryFile) ||
    (command !== "recover" &&
      command !== "__daemon" &&
      recoveryFile !== undefined) ||
    (flags.has("--automatic-restart") && command !== "__daemon")
  ) {
    process.stderr.write(
      "invalid recovery flags: --recovery-file is for recover; --automatic-restart is internal\n",
    );
    return EXIT.config;
  }

  switch (command) {
    case "audit-mcp":
      try {
        await serveAuditMcp(createHttpAuditBackend(context.paths.runtimeDir));
        return EXIT.ok;
      } catch {
        process.stderr.write("Audit transport unavailable\n");
        return EXIT.error;
      }

    case "__daemon":
      return runDaemonChild(
        context,
        recoveryFile,
        flags.has("--automatic-restart"),
      );

    case "start":
    case "restart":
    case "recover": {
      if (command === "restart") {
        const stopped = await stopProcess({ context });
        if (stopped.kind !== "stopped" && stopped.kind !== "not_running") {
          process.stderr.write(`${stopped.message}\n`);
          return exitCodeForStop(stopped);
        }
      }
      const result = await startProcess({
        context,
        ...(command === "recover" ? { recoveryFile } : {}),
        ...(command === "restart" ? { automaticRestart: true } : {}),
      });
      if (result.kind === "started") {
        if (json)
          printJson({ status: "ready", pid: result.pid, state: result.state });
        else
          process.stdout.write(
            `daemon ready (pid ${result.pid}, data ${context.config.dataDir})\n`,
          );
      } else if (result.kind === "already_running") {
        process.stderr.write(`already running (pid ${result.pid})\n`);
      } else {
        process.stderr.write(`${result.message}\n`);
      }
      return exitCodeForStart(result);
    }

    case "status": {
      const report = readStatus(context);
      if (json) {
        printJson(redactValue(report));
      } else {
        process.stdout.write(`data dir:  ${report.dataDir}\n`);
        process.stdout.write(`process:   ${report.process}\n`);
        process.stdout.write(`pid:       ${report.pid ?? "-"}\n`);
        if (report.heartbeatAgeMs !== null)
          process.stdout.write(`heartbeat: ${report.heartbeatAgeMs}ms ago\n`);
        process.stdout.write(
          `dispatch:  ${report.process === "ready" ? "requires_target_check (provider binding, grant/policy and dispatch fence)" : "unavailable (daemon is not ready)"}\n`,
        );
        if (report.capabilities) {
          for (const [name, status] of Object.entries(report.capabilities)) {
            process.stdout.write(`  ${name}: ${status}\n`);
          }
        }
        for (const note of report.notes)
          process.stdout.write(`note: ${note}\n`);
      }
      return report.process === "not_started" ? EXIT.notRunning : EXIT.ok;
    }

    case "stop": {
      const result = await stopProcess({ context });
      if (result.kind === "stopped")
        process.stdout.write(`stopped (pid ${result.pid})\n`);
      else if (result.kind === "not_running")
        process.stdout.write("not running\n");
      else process.stderr.write(`${result.message}\n`);
      return exitCodeForStop(result);
    }

    case "config": {
      const effective = {
        dataDir: context.config.dataDir,
        configFile: context.config.configFile,
        configFileExists: context.config.configFileExists,
        logging: {
          level: context.config.logging.level,
          file: context.config.logging.file,
        },
        lifecycle: context.config.lifecycle,
        runtime: context.config.runtime,
        herdr: context.config.herdr,
        version: RUNTIME_VERSION,
        paths: context.paths,
      };
      if (json) printJson(redactValue(effective));
      else {
        process.stdout.write(`data dir:   ${context.config.dataDir}\n`);
        process.stdout.write(
          `config:     ${context.config.configFile}${context.config.configFileExists ? "" : " (absent, defaults)"}\n`,
        );
        process.stdout.write(`log level:  ${context.config.logging.level}\n`);
        process.stdout.write(`log file:   ${context.config.logging.file}\n`);
        for (const [key, value] of Object.entries(context.config.lifecycle)) {
          process.stdout.write(`lifecycle.${key}: ${value}\n`);
        }
        for (const [key, value] of Object.entries(context.config.runtime)) {
          process.stdout.write(`runtime.${key}: ${value}\n`);
        }
      }
      return EXIT.ok;
    }

    case "logs": {
      const linesRaw = flags.get("--lines");
      const lines = linesRaw === undefined ? 200 : Number(linesRaw);
      if (!Number.isInteger(lines) || lines < 1) {
        process.stderr.write(`invalid --lines value: ${linesRaw}\n`);
        return EXIT.config;
      }
      const result = await readLogs({
        context,
        lines,
        follow: flags.has("--follow"),
      });
      if (result.kind === "missing_file")
        process.stderr.write(`no log file at ${context.config.logging.file}\n`);
      return exitCodeForLogs(result);
    }
  }
  return EXIT.error;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = EXIT.error;
  });
