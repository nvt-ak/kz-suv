# Research and design rationale

Research date: 2026-12-15. This package uses public SLP ideas and primary-source multi-agent engineering guidance. It does not reuse ~/.paseo-slp or paseo-slp-plugin workflow text, runtime contracts, desk operations or role prompts. Earlier conversation research into those local sources is explicitly excluded as a design authority for this package.

## Source A: public SLP
Blazy, “Bàn về multi-agent orchestration và mô hình SLP”, published 2026-09-27:
https://vhlam.com/article/agent-orchestration-multi-agent-slp

The article was retrieved and read during this task. It is an opinionated methodology based on the author’s experience, not a universal standard or executable protocol. Its product/model anecdotes are not verified capability claims for current providers.

### Interpretation
The important distinction is between coordinating responsibilities and restricting independent judgment. A narrow editing boundary does not justify suppressing evidence that the premise is wrong. Roles describe decision obligations, not personalities. Human steering must reach actual work and remain visible to the integration owner.

### Our adaptation, not source quotations
We operationalize those principles with versioned briefs, identity acknowledgments, decision receipts, explicit write scopes, review pins and stop conditions. Those formats are our recommendations; the article does not prescribe them or establish `hc` support.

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

## Source D: installed `hc` usage contract
Re-inspected on 2026-12-15 using `hc --version`, `herdr-core --version`, `hc --skill`, top-level and focused command help, `hc templates --json` and `hc server status --json`. Both CLI aliases resolve to the same installed binary and report 0.1.23; the live core also reports 0.1.23. No templates were configured in the returned list.

That historical core exposed persistent terminal addresses, parent/child reports, `run`/`send`/`wait`/`read` and seconds-based timeouts; this does not establish current Herdr pane capabilities. The injected `HC_TERMINAL_ID` was unresolved in the contacted core, so no Worker launch/control occurred. See runtime-compatibility.md. No global configuration or installed skill was changed. These observations are historical only and do not select or validate the future tmux adapter.

## Research limitations
Web search attempts failed to return usable results. The named public SLP article was successfully retrieved with the browser; the two Anthropic sources were retrieved directly from publisher pages. No live agent experiment, benchmark, runtime enforcement audit or independent external review was performed. Do not describe this package as production-validated.

## Current backend decision

On 2026-12-16 the Human selected Herdr through `herdr-app`, with visible panes prepared before subagents start. Main remains the coordinator; Reviewer and Tester use explicitly identified existing panes. The earlier tmux target and historical `hc` observations are not the current operating route. `hc run` followed by `terminal.keep` is not the default for this fixed-layout workflow. This decision changes documentation and procedure, not measured runtime capability. See agent-lifecycle.md for the gated procedure and runtime-compatibility.md for unverified commands and provider support.

## Design tensions
- Independent judgment vs bounded work: permit read/challenge; require permission before expanding writes.
- Human access vs coherent direction: never hide workers; reconcile direct intervention with the current brief.
- Speed vs integration risk: parallelize independent ownership, sequence unstable contracts.
- Rich reports vs context cost: concise summaries with retrievable proof, not rigid limits that hide material objections.
- Autonomy vs authority: allow local decisions within grants; reserve product trade-offs and external effects.
