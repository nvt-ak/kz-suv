# Installed `hc` / `herdr-core` audit

## Current-run capability check

This document is historical evidence, not a statement of current runtime health. Before each orchestration session, follow agent-lifecycle.md: inspect installed help, core version/status, caller identity, relevant command options and actual profile/template settings. Record the new observations with the task. A historical missing terminal or empty template list does not prove today's state; a historical success does not authorize or verify today's launch.

If a current check fails, block only the affected operation and report the evidence. Static research and documentation remain permitted. Updating this snapshot does not require launching a Worker; live launch/delivery validation requires explicit authorization.

## Historical snapshot: verified on 2026-12-15
- `hc --version` and `herdr-core --version` both returned `hc 0.1.23`.
- Both executable symlinks resolve to the same installed `herdr-core` binary.
- `hc --skill`, top-level help and focused run/send/wait/read/get/interrupt/keys/label/keep/events/templates help were inspected.
- `hc server status --json` reported a live core at version 0.1.23. This is not a claim about a separate GUI application's version/protocol.
- `hc templates --json` returned an empty template list; no ready-made role is available in that snapshot.
- `HC_TERMINAL_ID` was present, but `hc get` for that address returned `not_found`. The current environment therefore does not prove parent ownership or working child-message routing.
- Installed Codex help exposes `--profile`, `--config`, `--sandbox`, `--ask-for-approval` and `--no-daemon`. Actual `lead`/`dev` profile contents and model capability were not audited.

## Correct runtime contract
Invoke `hc`, not the legacy multiplexer CLI. Terminal addresses, parent/child reports, seconds-based waits and `first_message.sent` belong to this runtime. There are no inherited workspace/tab/pane APIs, injected pane variables or millisecond waits. `hc` does not arrange windows or create Git worktrees.

The installed manual requires interactive agents, `--bg` launches, initial briefs in `run`, and Codex `--no-daemon`. Waits are check-ins and do not cancel jobs. Read before retrying ambiguous delivery. Never stop/restart/update the shared core without Human authorization.

## Limits
No Worker was launched, prompted, interrupted or removed. No terminal was mutated, no server lifecycle/configuration was changed, and no global instruction or skill was edited. Live delivery, recovery, role execution and integration remain unverified. Historical filenames were renamed to match the selected CLI; the package/binary name remains `herdr-core`.
