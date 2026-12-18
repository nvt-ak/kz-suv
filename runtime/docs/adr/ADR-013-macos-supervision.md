# ADR-013 — macOS daemon supervision (design only, not enabled)

- Status: **Proposed, design only.** No service is installed, loaded or enabled by KZ-05.
- Scope: how a future milestone should supervise the kz-suv daemon on macOS for login start, crash restart and clean stop.
- Supersedes nothing. Related: plan §7 (operational lifecycle), §14 item 5 (H5), G14, ADR-007 (single-writer daemon).

## Context

Plan §7 requires a persistent daemon that is independent of the browser and provider windows, plus a *survey* of macOS service supervision for startup/login/crash recovery. Plan §14 keeps "service supervision and permission model" open (H5). KZ-05 therefore implements the process lifecycle itself and records a supervision design it does not activate.

Constraints the lifecycle already enforces and that supervision must respect:

1. **Started ≠ ready.** `start` waits for a durable `ready` state file written after the ownership lock, log sink and state file are in place.
2. **One owner per data directory.** A lock file records `(pid, start time)`; a second start is refused with exit 3.
3. **Only owned resources are stopped.** `stop` re-verifies `(pid, start time)` immediately before `SIGTERM` and never escalates to `SIGKILL`.
4. **No false readiness.** Capabilities owned by KZ-06/07/08 are reported `not_implemented`; a supervisor restarting the process cannot change that.
5. **Herdr is not ours to restart.** The shared Herdr runtime and any provider sessions must never be restarted, adopted or killed by supervision.

## Decision (proposed)

Supervise with **one per-user `launchd` LaunchAgent**, in the `gui/<uid>` domain, running `node <install>/dist/cli.js __daemon` directly. Rationale: `launchd` is the only macOS facility that starts at login, restarts on crash, and survives the UI closing without a third-party supervisor dependency.

Proposed plist shape (illustrative, not installed):

| Key | Proposed value | Why |
| --- | --- | --- |
| `Label` | `dev.kz-suv.daemon` | Per-user identity, namespaced |
| `ProgramArguments` | `["/abs/path/node", "/abs/path/dist/cli.js", "__daemon", "--data-dir", "/Users/<user>/.local/share/kz-suv"]` | Absolute paths; `launchd` has no shell, no `PATH` |
| `RunAtLoad` | `true` | Start at login |
| `KeepAlive` | `{ "SuccessfulExit": false }` | Restart after a crash, **not** after a clean `stop` (exit 0) |
| `ThrottleInterval` | `10` | Bounds restart storms; `launchd` default is 10s |
| `ExitTimeOut` | `20` | Upper bound on `SIGTERM`→`SIGKILL` escalation by `launchd` |
| `ProcessType` | `Background` | Lower scheduling priority than interactive apps |
| `WorkingDirectory` | data dir | Deterministic relative-path behaviour |
| `EnvironmentVariables` | `{ "KZ_SUV_DATA_DIR": "…" }` | Keep the data root explicit, no secrets |
| `StandardOutPath` / `StandardErrorPath` | `<data-dir>/logs/launchd.{out,err}.log` | Captures pre-logger crashes |

Manual operations (documented, **not executed** by this task): `launchctl bootstrap gui/$UID <plist>`, `launchctl print gui/$UID/dev.kz-suv.daemon`, `launchctl bootout gui/$UID/dev.kz-suv.daemon`.

## Consequences and required follow-up before enabling

- **`ExitTimeOut` versus `stop`.** `launchd` escalates to `SIGKILL` after `ExitTimeOut`; the CLI deliberately does not. A service-managed daemon therefore has a hard stop bound that a manual one does not. Keep `ExitTimeOut` above the configured `stopTimeoutMs`.
- **`KeepAlive` versus single-writer.** `launchd` may start the daemon while a stale lock exists. Start refuses (exit 5) and never auto-clears: KZ-05 has no serialization primitive spanning cleanup and acquisition, so an in-band unlink could remove a lock a concurrent start just created. Reclaim is a human action performed with the unit unloaded.
- **`KeepAlive` versus unverifiable ownership.** If the recorded pid is alive but `ps` cannot report its start time, the daemon refuses to start (exit 6) and `launchd` will retry on its throttle interval. The unit must not be configured to escalate past that refusal.
- **Crash restart is not reconciliation.** A restart must re-establish ownership, reconcile state and *then* consider dispatch; that is KZ-07/KZ-08 work. Until it lands, a restarted daemon is process-ready only.
- **No `SIGKILL` on shared runtime.** The unit supervises only the kz-suv daemon. Herdr and provider processes are outside the unit and must not be added to `KeepAlive` or `ProgramArguments`.
- **Permissions.** The data root stays `0700`; `launchd` plist lives under `~/Library/LaunchAgents` with default user-only ownership. The UDS is not a sandbox against same-user processes (plan §7, S7).
- **Unverified.** `launchd` semantics here are read from local `man launchd.plist`/`man launchctl` on this machine; no service was installed, loaded or crash-tested. Enabling requires its own authorization, a real install path and runtime evidence — this ADR is not that evidence, and it does not close G14.

## Alternatives considered

| Option | Verdict |
| --- | --- |
| `launchd` LaunchAgent (proposed) | Native login/crash handling, no new dependency |
| `launchd` LaunchDaemon (system domain) | Runs as root or needs extra config; a per-user daemon does not need system scope |
| `pm2` / `forever` | Extra dependency and its own state; duplicates what `launchd` provides |
| Shell `while true` loop | No login integration, no crash semantics, invisible to operators |
| Herdr pane as supervisor | Violates "daemon independent of browser/provider window" and couples lifecycle to a terminal surface |
