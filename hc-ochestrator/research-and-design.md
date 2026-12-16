# Research and design rationale

Research date: 2026-12-15. This package uses public SLP ideas and primary-source multi-agent engineering guidance. It does not reuse ~/.paseo-slp or paseo-slp-plugin workflow text, runtime contracts, desk operations or role prompts. Earlier conversation research into those local sources is explicitly excluded as a design authority for this package.

## Source A: public SLP
Blazy, “Bàn về multi-agent orchestration và mô hình SLP”, published 2026-09-27:
https://vhlam.com/article/agent-orchestration-multi-agent-slp

The article was retrieved and read during this task. It is an opinionated methodology based on the author’s experience, not a universal standard or executable protocol. Its product/model anecdotes are not verified capability claims for current providers.

### Interpretation
The important distinction is between coordinating responsibilities and restricting independent judgment. A narrow editing boundary does not justify suppressing evidence that the premise is wrong. Roles describe decision obligations, not personalities. Human steering must reach actual work and remain visible to the integration owner.

### Our adaptation, not source quotations
We operationalize those principles with task-level Human grants, one versioned task record, explicit ownership, independent review obligations and evidence-based acceptance. Runtime safeguards are applied to the dependent phase, not repeated as prerequisites for every action. These mechanics are local design choices, not prescriptions of the article or proof of runtime support.

### What not to import
No mandatory three-agent hierarchy; no dissent quota; no presolved review verdict; no “green tests therefore accepted”; no unbounded redesign. Our detailed mechanics in the other files are original safeguards rather than an attribution of every rule to SLP.

## Source B: simple orchestrator-worker patterns
Anthropic, “Building effective agents”:
https://www.anthropic.com/engineering/building-effective-agents

Retrieved directly from the publisher during this task. The article recommends starting simply, distinguishes orchestrator-workers from predefined parallelization, and describes evaluator-optimizer feedback. We use this to justify proportional delegation, useful task decomposition and bounded review loops—not automatic agent proliferation.

## Source C: research-system experience
Anthropic, “How we built our multi-agent research system”:
https://www.anthropic.com/engineering/multi-agent-research-system

Retrieved directly; the publisher redirected to /research/multi-agent-research-system. The paper describes an orchestrator-worker research architecture, context/cost trade-offs and prompt-driven coordination failure modes. Research workloads are not evidence that tightly coupled coding tasks parallelize equally well.

## Source D: herdr-app discovery and identity contract

The application source at revision `3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885`
distinguishes local discovery from live window inspection:

- [src/SKILL.md](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/SKILL.md) documents the terminal address as distinct from a pane ID, identifies `ls`/`status` as live-window requests and `commands` as a local catalog, and limits the application's role to window control rather than a complete agent lifecycle.
- [src/control.rs](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/control.rs) handles the built-in command catalog before the socket connection.

These sources justify allowing local discovery without an environment-marker gate;
they do not authorize live inspection or establish installed-version support.
A historical terminal-address candidate could not be resolved against the
contacted runtime on 2026-12-15. No Worker launch/control occurred; that failed
mapping is not a valid current caller identity. See runtime-compatibility.md.

## Research limitations
Web search attempts failed to return usable results. The named public SLP article was successfully retrieved with the browser; the two Anthropic sources were retrieved directly from publisher pages. No live agent experiment, benchmark, runtime enforcement audit or independent external review was performed. Do not describe this package as production-validated.

## Current backend decision

The Human retained `herdr-app` as the only orchestration interface and approved removal of the full-layout barrier. Targets are prepared incrementally; independent authorized workers need not wait for unrelated panes. Main remains available for coordination and Human steering. Reviewer and Tester are assignments, not mandatory agents. No alternate CLI or background-worker route is authorized by this policy.

This remains a procedural choice, not proof of installed launch, loading, messaging or lifecycle support. The operating guide owns the three phase gates; [agent-lifecycle.md](agent-lifecycle.md) owns controlled validation and evidence reuse, while [runtime-compatibility.md](runtime-compatibility.md) records observed facts and gaps. Task-specific launch and fallback authority still come from the Human grant.

Simplification removes repeated checks and competing records, not authority or independence: capability evidence can survive unchanged versions/configuration, live bindings must remain valid, and candidate changes invalidate affected acceptance evidence. A blocker applies only to dependent actions. Project/skill obligations and reserved external approvals remain intact.

## Design tensions
- Independent judgment vs bounded work: permit read/challenge; require permission before expanding writes.
- Human access vs coherent direction: never hide workers; reconcile direct intervention with the current brief.
- Speed vs integration risk: parallelize independent ownership, sequence unstable contracts.
- Rich reports vs context cost: concise summaries with retrievable proof, not rigid limits that hide material objections.
- Autonomy vs authority: allow local decisions within grants; reserve product trade-offs and external effects.
