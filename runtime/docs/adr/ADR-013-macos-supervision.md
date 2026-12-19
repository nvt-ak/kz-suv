# ADR-013 — macOS daemon supervision (partially validated, not enabled)

- Status: **Proposed; partially runtime-validated, not enabled persistently.** Temporary gui-domain registration/start/stop succeeded; restart/login acceptance remains open. See [trial r2](../../../docs/discovery/kz05-supervision-r2.md).
- Scope: how a future milestone should supervise the kz-suv daemon on macOS for login start, crash restart and clean stop.
- Supersedes nothing. Related: plan §7 (operational lifecycle), §14 item 5 (H5), G14, ADR-007 (single-writer daemon).

## Runtime evidence and recovery decision

The [bounded r2 trial](../../../docs/discovery/kz05-supervision-r2.md) registered one temporary LaunchAgent in `gui/501`, observed initial readiness and clean stop, then timed out on `kickstart`. The job was unloaded and confirmed absent. Main reports separate direct CLI crash → stale-lock refusal → offline, generation-checked manual recovery; Peer corroborated stale status and final direct recovery artifacts, not each identity/signal/cleanup check. They do **not** prove launchd restart. Actual login/reboot remains untested. Historical `user/501` bootstrap exit 5 has no established root cause.

Select manual fail-closed recovery for the current lock protocol; reject `KeepAlive.SuccessfulExit=false`, which implies initial execution and can retry stale-lock refusal indefinitely. Do not auto-delete locks or enable a persistent service. A future installation must separately validate startup/login, manual relaunch and permission handling; full KZ-05 acceptance remains blocked under the existing supervision gate.

## Context

Plan §7 requires a persistent daemon that is independent of the browser and provider windows, plus a *survey* of macOS service supervision for startup/login/crash recovery. Plan §14 keeps "service supervision and permission model" open (H5). KZ-05 therefore implements the process lifecycle itself and records a supervision design it does not activate.

Constraints the lifecycle already enforces and that supervision must respect:

1. **Started ≠ ready.** `start` waits for a durable `ready` state file written after the ownership lock, log sink and state file are in place.
2. **One owner per data directory.** A lock file records `(pid, start time)`; a second start is refused with exit 3.
3. **Only owned resources are stopped.** `stop` re-verifies `(pid, start time)` immediately before `SIGTERM` and never escalates to `SIGKILL`.
4. **No false readiness.** Capabilities owned by KZ-06/07/08 are reported `not_implemented`; a supervisor restarting the process cannot change that.
5. **Herdr is not ours to restart.** The shared Herdr runtime and any provider sessions must never be restarted, adopted or killed by supervision.

## Decision (proposed)

Propose **one per-user `launchd` LaunchAgent**, in the `gui/<uid>` domain, running `node <install>/dist/cli.js __daemon` directly. Native launchd supports login startup and can restart crashes under a different configuration without coupling ownership to a UI. This proposal deliberately disables automatic crash restart with `KeepAlive=false`; manual fail-closed recovery is selected, and supervised relaunch remains unvalidated.

Candidate plist shape for future evaluation only — **not an accepted production configuration**. In particular, `RunAtLoad=true` with `KeepAlive=false` has only been exercised at temporary registration in an existing session, not at actual login. Login startup and supervised relaunch remain acceptance gates; the full combination must not be treated as validated installation policy.

| Key | Proposed value | Why |
| --- | --- | --- |
| `Label` | `dev.kz-suv.daemon` | Per-user identity, namespaced |
| `ProgramArguments` | `["/abs/path/node", "/abs/path/dist/cli.js", "__daemon", "--data-dir", "/Users/<user>/.local/share/kz-suv"]` | Absolute paths; `launchd` has no shell, no `PATH` |
| `RunAtLoad` | `true` (candidate only) | Requests execution at load; actual login behavior untested |
| `KeepAlive` | `false` | Fail closed after exit; recover manually only after unloading the job and verifying the stale owner is dead |
| `ThrottleInterval` | Omitted | Throttling is not a bounded retry policy; no automatic retries selected |
| `ExitTimeOut` | `20` | Upper bound on `SIGTERM`→`SIGKILL` escalation by `launchd` |
| `ProcessType` | `Background` | Lower scheduling priority than interactive apps |
| `WorkingDirectory` | data dir | Deterministic relative-path behaviour |
| `EnvironmentVariables` | `{ "KZ_SUV_DATA_DIR": "…" }` | Keep the data root explicit, no secrets |
| `StandardOutPath` / `StandardErrorPath` | `<data-dir>/logs/launchd.{out,err}.log` | Captures pre-logger crashes |

Production operations (documented, **not executed against this production label**): `launchctl bootstrap gui/$UID <plist>`, `launchctl print gui/$UID/dev.kz-suv.daemon`, `launchctl bootout gui/$UID/dev.kz-suv.daemon`. The isolated trial used a unique temporary label instead.

## Consequences and required follow-up before enabling

- **`ExitTimeOut` versus `stop`.** `launchd` escalates to `SIGKILL` after `ExitTimeOut`; the CLI deliberately does not. A service-managed daemon therefore has a hard stop bound that a manual one does not. Keep `ExitTimeOut` above the configured `stopTimeoutMs`.
- **`KeepAlive` versus single-writer.** `launchd` may start the daemon while a stale lock exists. Start refuses (exit 5) and never auto-clears: KZ-05 has no serialization primitive spanning cleanup and acquisition, so an in-band unlink could remove a lock a concurrent start just created. Reclaim is a human action performed with the unit unloaded.
- **Unverifiable ownership.** If the recorded pid is alive but `ps` cannot report its start time, the daemon refuses to start (exit 6). With the selected `KeepAlive=false`, no automatic retry follows. A future policy must not escalate past that refusal.
- **Crash restart is not reconciliation.** A restart must re-establish ownership, reconcile state and *then* consider dispatch; that is KZ-07/KZ-08 work. Until it lands, a restarted daemon is process-ready only.
- **No `SIGKILL` on shared runtime.** The unit supervises only the kz-suv daemon. Herdr and provider processes are outside the unit and must not be added to `KeepAlive` or `ProgramArguments`.
- **Permissions.** The data root stays `0700`; `launchd` plist lives under `~/Library/LaunchAgents` with default user-only ownership. The UDS is not a sandbox against same-user processes (plan §7, S7).
- **Partially verified.** Local manuals informed the design. Temporary gui-domain registration/readiness/stop were observed in r2; supervised relaunch and login remain unverified. The crash/manual recovery check ran directly after unloading, not under launchd. Persistent enablement requires separate authorization, a real install path and remaining runtime evidence; G14 stays open.

## Alternatives considered

| Option | Verdict |
| --- | --- |
| `launchd` LaunchAgent (proposed) | Native login/crash handling, no new dependency |
| `launchd` LaunchDaemon (system domain) | Runs as root or needs extra config; a per-user daemon does not need system scope |
| `pm2` / `forever` | Extra dependency and its own state; duplicates what `launchd` provides |
| Shell `while true` loop | No login integration, no crash semantics, invisible to operators |
| Herdr pane as supervisor | Violates "daemon independent of browser/provider window" and couples lifecycle to a terminal surface |
