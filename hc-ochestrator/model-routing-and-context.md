# Model routing and context

## Delegation profiles and reasoning effort
This file owns profile and effort routing. Classify the responsibility first. These are capability requirements, not portable runtime profile names:

| Delegated responsibility | Required capability |
| --- | --- |
| Lead | coordination and technical judgment |
| Peer doing investigation, design or implementation | relevant investigation or implementation capability |
| Reviewer / independent reviewer, including a Peer assigned review | independent review capability |

Reviewer routing takes precedence over Peer membership in the SLP model. Classify the assignment before launch; do not infer review capability merely from Peer membership.

Select reasoning effort for the assignment: low for bounded lookup or routine edits; medium for multi-step implementation or analysis; high for difficult debugging, architectural synthesis or consequential independent review. Use a more specific Human instruction when one exists. Verify the installed provider's supported effort values and syntax rather than assuming these labels are universal. If the chosen setting or required profile cannot be verified or applied, report the limitation and obtain direction for a material routing change; do not silently substitute defaults.

Record the responsibility, selected profile, model/kind, supported effort setting and selection rationale in the ownership record and worker brief. Recheck them when reusing or resuming an agent.

## Choose capability within the required routing
Discover each provider’s supported options from installed help and configuration, then validate the actual route. Honor the Human’s requested model and any explicit effort instruction. Select task-appropriate effort as above only where supported; do not invent flags, profiles, models, pricing, quotas or context sizes, or inherit options from another provider. Provider settings belong to provider adapters, not the tmux transport.

Record responsibility, capability, runtime, model, supported effort where applicable, rationale, uncertainty and resource bound. If a required capability or setting cannot be verified or applied, report the blocker and obtain direction rather than silently substituting a provider, profile or effort. Security and payment decisions still require appropriate evidence and independent review.

## Independent context
Give each worker enough outcome context to challenge the premise, but not the entire conversation by default. Separate:
1. Human requirements and their provenance.
2. Current technical proposal, explicitly revisable.
3. Relevant source pointers and measured facts.
4. Known unknowns, conflicts, prior failures and excluded surfaces.

An independent reviewer receives the objective, constraints, exact candidate, mandate and relevant evidence without a desired verdict. Different models can diversify judgment but do not establish independence by themselves.

## Context budget
Keep summaries compact with retrievable evidence pointers. Never summarize away unresolved dissent, authority limits or failure-path details. Ask for a focused follow-up instead of restarting with an enormous transcript.

Before reuse after interruption/compaction, refresh task revision, identity, permissions, repository HEAD, pending jobs and unresolved decisions. A historical summary is navigation, not proof of current state.

## Cost and stop conditions
Set a task-specific effort/time bound before launch; no universal agent count is mandatory. Start with the fewest workers that provide genuinely independent progress. Stop spawning when coordination exceeds useful work.

Use bounded review/fix cycles with a concrete new hypothesis per retry. Exhausted budget means report incomplete evidence, not relax acceptance. Do not force mechanical brevity that hides a material objection.
