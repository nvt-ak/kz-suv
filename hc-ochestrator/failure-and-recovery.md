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
Inspect the verified caller and worker identity, current state and delivery evidence before any retry. A timeout or failure to observe a start does not prove non-delivery. Correlate task, attempt, revision and candidate; if uncertainty persists, block and ask for direction rather than duplicating a launch or prompt. Waits do not cancel jobs or prove success.

After interruption, re-establish identity, runtime, applicable settings, permissions, cwd, revision, candidate and pending jobs before resuming. Preserve evidence and dirty work. Never spoof identity, adopt another owner's pane, restart shared services, kill broadly, discard work or silently substitute a runtime. Cleanup is limited to authorized task-owned resources with established ownership.

## Stopping
Pause affected work for Human stop, authority conflict, unsafe action, exhausted bound or invalid foundation. Continue independent authorized work if safe. A no-progress condition should produce a concrete blocker/question, not repeated promises or unbounded retries.
