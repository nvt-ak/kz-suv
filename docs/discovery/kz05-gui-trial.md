# KZ-05 bounded GUI supervision trial

Human explicitly selected `bounded_gui_trial`: one isolated temporary GUI-domain LaunchAgent trial, no production/root/RunAtLoad/reboot, stop on registration failure, cleanup exact resources. Main was sole operator and accepting Lead; no implementation delegation.

## Observed result

**INCOMPLETE, not supervision PASS.** `plutil -lint` PASS. `launchctl bootstrap gui/501` returned 0 and exact service print showed running. Unlike the old user-domain trial, registration succeeded; this does not establish why the historical user-domain registration failed.

After a fixed 1s wait, isolated CLI status returned `not_started` (exit 4). Graceful-stop call had no daemon ownership to stop. A later kickstart returned 0, but the trial harness read the lock after a fixed 600ms and got ENOENT. No lock/state/log files were observed in the isolated data directory. **Readiness, actual graceful daemon stop and crash/restart were not verified; SIGKILL was not reached.** Service registration/running state is not application readiness. The harness timing is a limitation; no daemon-source defect is inferred from absent state. No second trial was attempted.

Exact receipt retained at `/tmp/kz-suv-gui-trial.hGofxStr/receipt.json`. Exact target `gui/501/dev.kz-suv.trial.hGofxStr`; isolated data `/tmp/kz-suv-gui-trial.hGofxStr/data`. Runtime invoked through absolute Node 24.15.0 and built CLI paths, `__daemon`, isolated data root, 100ms heartbeat.

## Cleanup

Exact `launchctl bootout` returned 0; subsequent exact print returned 113 (absent). Temporary plist removed. Scoped process listing after cleanup found no daemon argv matching this trial data directory. Empty isolated data directory and stdout/stderr plus receipt retained as evidence; no production directory, permissions or service modified.

## Acceptance

Main accepts this as a completed bounded experiment, **not** KZ-05 completion. G14/ADR supervision acceptance remains open. Any new service trial requires fresh Human authority. Next trial, if authorized, must use bounded readiness-condition observation rather than fixed sleeps and retain full startup state/exit evidence. No automatic stale-lock removal or restart-success claim permitted.
