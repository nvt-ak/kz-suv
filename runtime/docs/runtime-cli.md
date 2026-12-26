# kz-suv runtime — daemon lifecycle (KZ-05)

Process lifecycle bootstrap for the kz-suv daemon: `start`, `status`, `stop`, `config`, `logs`.
Node.js 24.15.0, TypeScript, Zod-validated configuration, Pino structured logs with redaction.

This package owns **process lifecycle only** (setup/uninstall only edit instruction files). Persistence, single-writer fencing beyond the local
lock, local IPC, command ledger, provider adapters and dispatch belong to KZ-06/KZ-07/KZ-08 and are
reported as `not_implemented`. `process: ready` never means dispatch-ready.

## Build and run

```bash
cd runtime
npm ci            # or: npm install
npm run build     # tsc -> dist/
node dist/cli.js start
node dist/cli.js status
node dist/cli.js stop
```

`npm test` builds first, then runs the scoped Vitest suites (config, redaction, lifecycle).

## Commands

| Command | Behaviour |
| --- | --- |
| `start` | Acquires the ownership lock, spawns a detached daemon, waits until it publishes `ready`, prints the pid. Never removes an existing lock |
| `status` | Reports process lifecycle (`not_started`, `starting`, `ready`, `stopping`, `unresponsive`, `unknown`), pid, heartbeat age, capability status and notes |
| `stop` | Sends `SIGTERM` to the lock owner only, after re-verifying `(pid, start time)`; waits for exit |
| `config` | Prints the effective configuration (file + env + flags), redacted |
| `logs` | Prints trailing log lines, re-redacted on read; `--follow` streams new lines |
| `setup` | Not a lifecycle command. `setup --scope project\|global [--project <dir>] [--data-dir <path>] [--yes]` merges kz-suv guidance into `AGENTS.md`/`CLAUDE.md` (project) or `~/.agents/AGENTS.md`/`~/.claude/CLAUDE.md` (global). Prompts for scope and confirmation when interactive; non-TTY requires `--scope` and `--yes`. Existing files get exclusive `.bak` backups; repeat runs are idempotent; refuses on symlinked parents, non-regular files or tampered manifest/backup/block. Prints the `kz-suv-audit` MCP stdio entry. Does not start, stop, or change the daemon |
| `uninstall` | Same flags as `setup`. Restores exact originals when unchanged; otherwise removes only the unchanged managed block and keeps external edits. Refuses tampered backups or block. Leaves daemon, data, credentials and the npm package untouched (`npm uninstall -g kz-suv` removes the package) |

Exit codes: `0` ok · `1` error · `2` invalid configuration · `3` already running · `4` not running ·
`5` stale lock · `6` refused (ownership/authority) · `7` Node version mismatch · `8` timeout.

## Configuration

Precedence, lowest to highest: built-in defaults → config file → environment → flags.

Default config file: `<data-dir>/kz-suv.config.json` (JSON, strict: unknown keys are rejected).

```json
{
  "web": { "port": 4310 },
  "logging": { "level": "info", "file": "~/kz-suv-logs/daemon.log", "redactExtraKeys": ["tenantIdentifier"] },
  "lifecycle": { "heartbeatIntervalMs": 2000, "startTimeoutMs": 10000, "stopTimeoutMs": 10000 },
  "runtime": { "enforceExactNodeVersion": true, "expectedNodeVersion": "24.15.0" }
}
```

| Flag | Environment | Meaning |
| --- | --- | --- |
| `--data-dir` | `KZ_SUV_DATA_DIR` | Data root, default `~/.local/share/kz-suv` |
| `--config` | `KZ_SUV_CONFIG` | Config file path |
| `--web-port` | `KZ_SUV_WEB_PORT` | Dashboard port (1–65535), default `4310` |
| `--log-level` | `KZ_SUV_LOG_LEVEL` | `trace`…`fatal` |
| `--log-file` | `KZ_SUV_LOG_FILE` | Log file, default `<data-dir>/logs/daemon.log` |
| `--heartbeat-ms` | `KZ_SUV_HEARTBEAT_MS` | Heartbeat interval (100–60000) |
| `--start-timeout-ms` | `KZ_SUV_START_TIMEOUT_MS` | Ready timeout for `start` |
| `--stop-timeout-ms` | `KZ_SUV_STOP_TIMEOUT_MS` | Exit timeout for `stop` |
| `--no-enforce-node-version` | `KZ_SUV_ENFORCE_NODE_VERSION=false` | Allow an unexpected Node version |

A leading `~` is expanded. Paths are resolved before use. Invalid values fail with exit 2 and a
per-field issue list; secret-looking values are never echoed.

### Web dashboard

After starting the daemon, open `http://127.0.0.1:4310`. The dashboard binds only to
loopback. Change the port with `web.port`, `KZ_SUV_WEB_PORT`, or
`node dist/cli.js start --web-port 4311`; restart the daemon to apply changes.
Each concurrently running data directory needs a distinct port. If the port is occupied,
startup fails with `EADDRINUSE` in the daemon log rather than choosing another port.
The active address is published in `<data-dir>/runtime/web.json`.

Dashboard login survives daemon restarts and page reloads for the remainder of its
30-minute session. Sessions are stored in `runtime/web.sessions.json` with `0600`
permissions; the browser keeps only an HttpOnly cookie, not the operator credential.
Logout, expiry, or changing/removing the operator credential requires login again.

## Data directory layout

```text
<data-dir>/
  kz-suv.config.json        # optional
  kz-suv.db                 # reserved (KZ-06, not created here)
  logs/daemon.log
  artifacts/
  snapshots/
  runtime/
    daemon.sock             # reserved (KZ-08, not created here)
    daemon.lock             # ownership record: pid + process start time
    daemon.state.json       # phase, heartbeat, capability report
```

Directories are created `0700`; the lock and state files are `0600`.

Existing paths are validated before use, not repaired (plan §7 requires checking existing path
permissions). A managed directory that is a symlink, is not a directory, is owned by another uid, or
grants any group/other permission bit makes every command exit 6 with the offending mode. Nothing is
chmodded — tightening a shared path silently is not this command's decision. Intermediate directories
created by the tool get `0755`; only the managed leaf gets `0700`.

## Retained daemon ownership recovery

`stop` returning `not running` does not release a retained SQLite owner. A failed or uncertain owned OMP pane close deliberately retains that fence and logs `omp.close_failed` with the pane, terminal and cause. A pane already absent from Herdr App counts as closed only when its OMP process is gone too. `restart` stops the current owned daemon and starts another; for a retained generation from a prior daemon with recorded process identity, it automatically takes over **only** if that process is proven gone and there are no uncertain commands, held writer resources or unresolved OMP provisions. Older generations without recorded process identity and any ambiguous work still require operator recovery. The new generation starts with dispatch disabled. `start` never reclaims a retained owner. Do not edit `daemon_ownership`, remove an unverified lock, or retry a prepared command.

After independently confirming the previous daemon has stopped, inspect every unresolved command/attempt, retained writer resource, OMP process and pane via Herdr App/Core. Preserve task/worktree evidence. Recovery requires an existing operator credential (`runtime/policy.operator.json`, principal and token) and an owner-only (`0600`) JSON manifest prepared by that operator, for example:

```json
{
  "generation": 10,
  "principal": "operator-principal",
  "token": "<existing 64-hex operator token>",
  "evidence": "Verified prior daemon stopped and reconciled all owned targets; incident reference",
  "commands": [{ "id": "command:...", "evidence": "Verified command disposition; no retry authorized" }],
  "resources": [{ "id": "resource-ownership-id", "evidence": "Verified writer disposition; preserve workspace" }],
  "provisions": [{ "id": "omp-provision:...", "evidence": "Verified provision pane and receipt disposition" }]
}
```

The IDs must exactly cover all nonterminal command records, held writer resources and nonterminal provision receipts in that data directory. The command's recorded OMP terminal must be absent from App and its recorded PID dead; failures or an ambiguous listing refuse recovery. An absent pane/PID is a safety check, **not** evidence of task completion: the operator must reconcile outcome separately. The manifest token is a secret: do not put it on the command line, into logs or into version control. Protect and remove the manifest using the operator's approved retention procedure.

Use `node dist/cli.js recover --recovery-file /absolute/path/to/manifest.json` only after the required checks and authorization. The child revalidates the current generation under its own lock and passes the explicit prior disposition to `acquireDaemon`, which records it in ownership history with dispatch disabled. A successful process-ready report does not authorize dispatch or resolve the command. A mismatched generation, live pane/process or missing evidence refuses without replacing the retained owner. Do not run this command as a trial against a live data directory.

## Lifecycle semantics

- **Started ≠ ready.** `start` returns only after the daemon writes `phase: "ready"` with a fresh
  heartbeat. A process that exits first yields exit 1; no ready within the timeout yields exit 8.
- **One owner per data directory.** The lock is created with `O_EXCL`. A live owner means exit 3.
- **Stale locks require manual intervention.** A dead owner, or a pid whose start time no longer
  matches (recycled pid), is reported as stale with exit 5. KZ-05 never unlinks a lock it did not
  create: a check-then-unlink would race a concurrent `start` that has just acquired the same path,
  and no proven serialization primitive spans cleanup and acquisition yet. Inspect the process, then
  delete `<data-dir>/runtime/daemon.lock` manually. There is no `--clear-stale-lock` flag.
- **Unverifiable ownership blocks everything.** If the recorded pid is alive but its start time
  cannot be read (`ps` missing, failing, timing out, or contradicting `kill(pid, 0)`), the lock is
  `unverified`, not stale. `start` refuses (exit 6), `stop` refuses without signalling, and `status`
  reports `process: unknown` with no capabilities. Only proof of death (kernel `ESRCH`, or a reused
  pid) permits treating an owner as gone.
- **Stop touches only owned resources.** Ownership is verified immediately before `SIGTERM`; a
  mismatched, reused or unverifiable pid is refused (exit 6) and never signalled. `stop` does not
  escalate to `SIGKILL`, does not restart Herdr, and does not touch provider processes.
- **Unresponsive is not ready.** A stale heartbeat reports `process: unresponsive` with a note.
- **State must belong to the current owner.** Phase and capabilities are reported only when the
  state file matches the lock owner on pid, process start time *and* boot id. A mismatch reports
  `process: unknown`, no capabilities and a note naming the differing fields.
- **Clean shutdown** removes state and lock, closes the log sink and exits 0.

## Logging and redaction

Structured Pino JSON lines with ISO timestamps and a `component` base field. Redaction is applied
twice: when a line is written and again when `logs` reads it.

Redacted: field names matching password/secret/token/api-key/authorization/cookie/credential/
private-key/session-id patterns (camel, snake, kebab), URL credentials, `Bearer`/`Token`/`Basic`
credentials, known provider token prefixes, and `key=value` pairs inside free-form text. Errors keep
`name`, `code` and a redacted `message`/`stack`. Circular structures, buffers and deep objects are
bounded.

Add project-specific names with `logging.redactExtraKeys`.

A sink failure emits one sanitized stderr diagnostic and stops the daemon;
flush/close reject instead of silently claiming success. Detached `start` does
not capture child stderr: operators should retain stderr under their supervisor.
Embedded callers own injected loggers and must close them; the daemon closes
only loggers it creates. Shutdown is idempotent and returns the same completion.

State/lock cleanup compares the owner generation before removal. This is not a
filesystem compare-and-unlink primitive: manual replacement must happen only
with writers quiescent. In-band stale reclaim remains disabled.

## Known limits (not acceptance gaps hidden)

- Capabilities for KZ-06/07/08 are hard-coded `not_implemented` in the state file; no runtime probe.
- No socket, no IPC, no command dispatch, no provider activation.
- No service installation. The macOS supervision design is documented in
  [`adr/ADR-013-macos-supervision.md`](adr/ADR-013-macos-supervision.md) and is **not**
  enabled; enabling needs separate authorization and runtime evidence.
- The lock is advisory against other kz-suv processes; it is not a sandbox against same-user
  processes that write files directly.
