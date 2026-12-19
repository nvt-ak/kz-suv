# KZ-05 supervision runtime trial r2

## Authority and candidate

Human selected `bounded_gui_trial` on 2026-12-19: isolated temporary gui-domain LaunchAgent, one bootstrap, at most three daemon executions, exact-owner crash injection and cleanup, no root, production service, Herdr/provider controls, login or reboot. Main terminal `t1tb` is accepting Lead and sole writer under the current-checkout exception. Independent Peer review remains separate.

Checkout HEAD at trial: `7ee9f45f7d841859eabdf58c1f8fba3006f4f62b`, branch `master`. Existing deletions of AGENTS.md and two local-qualification reports were not touched. Node v24.15.0; actual executable `/Users/nvt/.asdf/installs/nodejs/24.15.0/bin/node`. Trial used existing `runtime/dist/cli.js`; no pre-trial source/dist equivalence check was performed. Therefore this is installed-artifact operational evidence, not proof of an independently frozen source snapshot. Subsequent build/check results do not retroactively prove that equivalence.

## Retained artifacts

Local evidence directory: `/tmp/kz05-supervision-r2.Cf1wgU`. It retains `trial.plist`, `metadata.json`, numbered command outputs, first/crash owner records, stale lock/state copies, stdout/stderr, daemon logs, `result.txt` and `recovery-result.txt`. The first result correctly records an interrupted/blocked trial, not PASS. No temporary plist was copied into Library/LaunchAgents. Metadata records the exact target `gui/501/dev.kz-suv.kz05.r2.Cf1wgU` and isolated data directory.

## Observed results

Evidence distinction: this report is Main's operator account, including the Human grant. The API session transcript captured the inline harness, its 10-second subprocess deadline, exact-owner `ps` comparison, SIGKILL, ESRCH loop, unchanged-generation comparison and removals. These checks were not each persisted as individual files in the trial directory and were not independently verified by Peer. Treat those steps and the timeout interpretation as **operator-reported execution**, not independently corroborated artifact proof. The first stale-start exit 5 was printed in the session but its file was subsequently overwritten by successful `final-start.txt`; `recovery-result.txt` is an operator summary, not a replacement raw transcript. Three ready PIDs occur in the daemon log; this alone cannot rule out an unlogged attempted execution.

| Operation | Actual result | Interpretation |
| --- | --- | --- |
| Read gui/501 | exit 0 | GUI domain available in this session |
| plutil -lint temporary plist | exit 0 | Plist syntax valid |
| launchctl bootstrap gui/501 temporary plist | exit 0 | One registration succeeded; historical user-domain exit 5 root cause remains unresolved |
| RunAtLoad=true, KeepAlive=false initial execution | PID 77769; matching lock/state generation; status exit 0, ready | Initial launch in an existing login session, not login-start proof |
| CLI stop | exit 0; lock removed; job retained without running daemon | Graceful owned shutdown |
| launchctl kickstart exact target | killed by command's 10-second timeout; status null | No second daemon observed in daemon logs; restart outcome unproven, no inferred root cause |
| launchctl bootout exact target | exit 0; subsequent print exit 113 | Job unloaded; no bootstrap retry |
| Direct CLI start after unload | exit 0; PID 78019 | Second daemon execution, not launchd recovery |
| SIGKILL exact second owner | ps lstart matched lock startedAt; kernel ESRCH observed afterward | Authorized isolated crash |
| status with stale lock | exit 4, not_started, no capabilities, stale-owner notes | Fail-closed status; initial harness incorrectly expected 5 and stopped here |
| start with stale lock | exit 5; no runtime started | No auto-reclaim |
| Manual cleanup | target absent exit 113, owner ESRCH, full lock record unchanged; copied evidence then removed exact trial lock/state | Offline generation-checked manual action, not a general atomic reclaim implementation |
| Direct CLI start/status/stop | exit 0/0/0; PID 78158; lock/state absent afterward | Third and final daemon execution; manual recovery PASS |

The harness expectation was corrected without runtime source edits; only remaining steps were executed. No second bootstrap, fourth daemon, KeepAlive retry loop, root retry, other domain mutation, login/reboot, or shared-process signal occurred. Temporary data/log evidence is retained; registered job is absent. The original trial harness was passed on stdin and left no executable script to delete.

## Read-only timeout diagnosis from retained artifacts

A subsequent artifact-only inspection found the post-stop `launchctl print` in **06.txt**, not 08.txt: `state = not running`, `runs = 1`, `last exit code = 0`, `minimum runtime = 10`. File 07.txt records kickstart with `exit=null`; 08.txt records successful bootout. Both stdout.log and stderr.log are empty. Daemon logs show the initial ready/clean-stop pair, then only the two later direct CLI ready PIDs.

[INFERENCE] The 10-second harness subprocess deadline may have interrupted a pending launchctl operation; a harness/wait-path issue, or a new daemon attempt not reaching logger readiness, remains possible. The retained print predates kickstart, so its `runs=1` neither proves nor disproves a subsequent execution. No post-kickstart/pre-bootout print or subprocess error/signal fields were retained. Consequently there is no basis to attribute the timeout to launchd failure, to certify that a second supervised daemon started, or to identify the root cause. No live retry or service mutation was performed for this diagnosis.

## Checks and independent review disposition

After documentation edits, Main ran current-source `npm run typecheck` and `npm run build`: PASS; scoped Vitest cleanup/continuation/fixr3/lifecycle: 70/70 PASS, four files, 2.49s. No runtime source changed. These checks do not prove pre-trial dist equivalence.

Independent Peer `t1v5`, report `/tmp/kz05-r2-peer.md`, returned FINDINGS, not PASS: retained artifacts did not independently establish every operator-reported crash/cleanup step, and generic launchd restart rationale contradicted KeepAlive=false. Main qualified the evidence and corrected the rationale. Independent Peer `t1v6` re-reviewed both corrections and returned PASS limited to those two corrections in `/tmp/kz05-r2-peer-final.md`. Main accepts this scoped documentation correction; no full-task acceptance is claimed. Keep reviewer pane/evidence intact; no cleanup grant for that pane.

## Decision and limits

Propose native per-user LaunchAgent registration in `gui/$UID`, with **automatic retries disabled** and manual fail-closed crash recovery. RunAtLoad is an opt-in future installation policy, not enabled persistently here. KeepAlive.SuccessfulExit=false is rejected for the current lock protocol: an abrupt crash leaves a stale lock, and throttling does not bound refusal retries. Never auto-unlink to make restart appear successful.

Partial runtime validation: registration, initial readiness and clean stop observed; direct crash/stale refusal/manual recovery observed separately. LaunchAgent kickstart, automatic crash restart and actual login startup are not validated. No production supervision enablement or G14 closure. This report does not by itself satisfy the existing full-task supervision acceptance gate. A new trial requires a new bounded grant after diagnosing the kickstart timeout; do not silently retry or reclassify direct CLI recovery as supervised restart.
