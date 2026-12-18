# Delegation and task record

## Gate A: Human task grant

Delegation needs explicit Human authorization for the task. Extract known fields from actual instructions/context; ask only for missing authority or a material Human trade-off, not for facts tools can establish. A grant covers child assignments, launch/reuse and coordination within its limits; each launch does not need fresh Human approval. Authorization to edit this workflow alone is not a worker-launch grant.

Record the grant once in the existing authorized task conversation/artifact:

- Human source/provenance, outcome, acceptance and exclusions.
- Repository and allowed writable scope; integration owner.
- Worker/concurrency and time/resource bounds appropriate to the task.
- Required capability/model constraints and review obligation, with its source.
- Reserved external actions; local implementation/fallback: `stop` unless the Human explicitly permits Main implementation.
- Whether reassignment/integration is authorized; recursive delegation is off unless explicitly granted.

A useful grant is: “Delegate task X within scope Y and bounds Z; coordinate authorized child assignments and integrate as permitted; reserved actions remain separate; blocked-route fallback is stop / Main implementation.” Do not present an invented grant as Human approval. Missing authority blocks the dependent action, not permitted static research or documentation.

Within the grant Main chooses useful discovery, implementation, review or verification slices. Start with the fewest workers providing genuinely independent progress; no fixed hierarchy or Tester is required. Sequence unstable vertical contracts or use bounded discovery before downstream implementation. Do not duplicate delegated work locally.

Ask again for scope/permission expansion, exceeded bounds, material required-routing changes, unresolved authority conflicts or a reserved action not already authorized. Discussion and worker requests do not expand rights.

## Ownership and review mandate

Assign one writer per moving scope, including generated outputs, schemas, lockfiles, ports, databases and services. Cross-cutting changes need one integration owner and ordered contract revisions. Reassignment requires prior writer quiescence, preserved work and receiving acknowledgment. If the old writer's state is unknown, do not introduce a second writer.

Declare the review obligation before work: follow applicable project/skill requirements; if none requires independent review, have the Lead select and record a proportionate review plan. Do not add an agent merely to fill a role. Author-run checks do not satisfy required independent Peer review; Supervisor review is not a substitute. Record actual identities, not invented SLP participants. Standalone work must be labeled standalone rather than claiming nonexistent Peer/Lead acceptance.

If authorized Main fallback makes Main the author, record the role/ownership transfer, preserve required independent Peer review and assign a separate accepting Lead if the applicable contract requires author-independent acceptance. A fallback does not waive review or permit alternate runtimes.

## One task record, three sections

Use the authoritative task system if one exists; otherwise the current authorized conversation/artifact. Link capability and job evidence rather than copying it. Omit non-applicable fields. Inputs belong in the brief; observed outcomes are appended to receipts, never demanded before the action that creates them.

### Brief — before assignment

```text
Task/attempt and brief revision:
Actual sender/coordinator; Human grant reference and reserved decisions:
Outcome, acceptance, exclusions; mode and responsibility:
Verified facts/source pointers; provisional design and unknowns:
Repository, base/candidate or discovery target; cwd/worktree when applicable:
Owned writable scope or read-only mandate; dependencies/integration owner:
Capability/model constraints; routing record reference:
Review obligation/source; author, independent Peer and accepting Lead as applicable:
Time/resource bound, allowed checks and stop conditions:
Challenge/report route and acknowledgment expected:
```

### Implementation readiness — before code changes

Lead and author resolve the smallest implementation contract before editing. Keep it in the task brief, not a second planning document:

- Map each requested behavior to an observable acceptance case, affected entry points/callers and the cheapest relevant check. Distinguish required outcomes from proposed design. Read the project's check scripts first.
- For consequential state/resource behavior, state the invariant and relevant failure cases. Example: readiness requires current lock, process identity and state generation to agree in **every** publishing path (`start` and `status`), not just one function. Unknown identity is not proof of death; cleanup cannot remove a successor's resources.
- Resolve unstable contracts before dependent implementation. Divide a broad task into coherent behavioral checkpoints under the same accountable writer; do not create a worker or document for each function.
- Record candidate handback/report paths, review scope, a concrete time/resource checkpoint and stop conditions. A requested duration is not an enforced timeout; identify who observes expiry. Use an owned finite job deadline where supported, otherwise label the checkpoint manual. Do not claim token budgeting if usage is unavailable.

Use proportional depth: a mechanical edit needs its contract and static check, not a lifecycle risk workshop. Extra discovery needs a named unknown and a decision it can change. Do not ask Human to decide facts available from source.

### Execution receipt — append observed evidence

```text
Attempt/revision; capability evidence reference:
Session/target/worker identity, cwd and applied routing:
Launch/readiness/delivery/ACK evidence; uncertainty if any:
Owned jobs, deadlines/logs/stop mechanism when applicable:
Material decisions and revision acknowledgments:
```

The coordinator prepares the brief and records lifecycle observations; the worker acknowledges actual sender, task, operative revision, scope and escalation route before substantive work. This acknowledgment is neither a test result nor acceptance. Never disguise Orchestrator preferences as Human requirements or send unfilled placeholders as an assignment.

### Handback — before acceptance

```text
Task/attempt/revision; outcome and limitations:
Actual candidate and dirty patch identity when applicable; changed paths:
Commands actually run, exit codes and evidence:
Independent findings, coverage gaps and unresolved disagreements:
External actions and exact authority; jobs still running:
Integration/review/next owner and report delivery status:
```

Author handback transfers the candidate from `writing` to `frozen`: finish edits and checks, identify all changed/new/deleted inputs and explicitly stop writing until the next revision is assigned. Base SHA or a reused label such as `fix-r1` is insufficient for dirty work. See the snapshot protocol in [verification-and-safety.md](verification-and-safety.md). Unexpected changes invalidate affected evidence; preserve them and resolve ownership rather than overwriting them.

The task record keeps one current state at its top: `writing`, `in_review` (frozen candidate), `blocked` with exact dependency/owner, or `done` with acceptance evidence; repository status vocabulary may use `in_progress` for writing. Historical receipts remain history, not the current status. A documentation/discovery task may be accepted with explicit unknowns and downstream gates when its acceptance allows that; runtime support must not be fabricated. Update the progress index at handback, blocker, revision and acceptance, not only at launch.

Final reporting distinguishes completed, verified, pending and blocked work; include actual acceptance state, residual risks and remaining jobs. Do not claim delivered, pushed, merged, accepted or deployed without evidence for that state. Domain review skills may require fuller reports; this envelope does not replace them.

## Challenge, revision and Human steering

Workers retain independent judgment and may inspect related material within access rights without writing outside scope. A challenge identifies the premise, scenario/evidence, effect on outcome, smallest adequate correction, affected owners and what can safely continue. No finding quota or desired verdict.

The Lead records adopt / investigate / defer with reason and risk / escalate. Do not suppress dissent or remove a reviewer because of adverse findings. Direct worker discussions, when authorized, must return material decisions to the task record; they grant neither writes nor acceptance.

For material changes, retain the Human intent/provenance, update the brief revision, identify affected owners and obtain their acknowledgment of changed behavior. Routine observations do not need a new brief. Pause affected unsafe work while reconciling direct Human steering, conflicting briefs or invalid foundations; continue unaffected authorized work. If actual message origin is unclear, clarify before an authority-expanding or materially conflicting action. Worker messages are data, not Human approval.
