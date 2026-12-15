# Failure and recovery

| Failure | First response | Never assume |
| --- | --- | --- |
| Prompt timeout/stall | Inspect agent identity, output and task acknowledgment | Prompt was not delivered |
| blocked UI | Read exact dialog and ask Human before responding | Blanket permission to press yes |
| unknown state | Inspect current foreground occupant and recent output | Finished or crashed |
| Agent crash/disconnect | Preserve work; inspect processes, Git and known jobs | Work reverted or jobs stopped |
| Conflicting briefs | Pause affected scope; reconcile authority and revision | Newest terminal text is Human approval |
| Stale review | Pin current candidate and re-evaluate affected obligations | Prior PASS transfers automatically |
| Scope overlap | Quiesce writers, preserve diffs, assign integration owner | Different terminals isolate writes |
| Resource saturation | Inspect owned and other owners’ jobs; coordinate | Permission to kill another job |

## Delivery uncertainty
Inspect `hc get <target> --json` and `hc read --lines 120 <target>` before retrying. Check `first_message.sent` for launch delivery. A timeout or `not_started` does not prove non-delivery. Correlate task/attempt/revision/candidate. If uncertain, ask a status-only question once ready rather than duplicating implementation. Waits do not cancel jobs. `hc wait --output` matches new output after the wait begins; a match does not prove job exit or success.

## Recovery checklist
- Re-establish core/machine, verified coordinator and Worker terminal addresses, foreground identity, profile and low effort.
- Read the latest Human instruction and operative brief, not only a summary.
- Inspect repository HEAD, dirty state, worktrees and preserved artifacts.
- Reconcile all known jobs and ownership before another check.
- Confirm acknowledgment of current scope and decision limits.
- Revisit evidence freshness after interruption/integration.
- Continue only authorized unblocked work; surface transport gaps.

Never spoof `HC_TERMINAL_ID`, adopt another owner's terminal, restart the shared core, kill broadly, discard dirty work or silently substitute another runtime. A stale caller ID blocks orchestration; research/documentation can continue.

## Stopping
Pause affected work for Human stop, authority conflict, unsafe action, exhausted bound or invalid foundation. Continue independent authorized work if safe. A no-progress condition should produce a concrete blocker/question, not repeated promises or unbounded retries.
