# Model routing and context

## Mandatory delegation profiles and effort
Every delegated agent must use the profile assigned to its responsibility:

| Delegated responsibility | Required profile |
| --- | --- |
| Lead | `lead` |
| Peer | `dev` |
| Reviewer / independent reviewer | `lead` |

Every delegated model must use low reasoning effort. This applies regardless of provider, model, task size or responsibility. Before launch, verify the installed `hc` and provider-native syntax supports the required profile and low-effort setting. If either setting cannot be verified or applied, do not silently substitute defaults, another profile or another effort level; report the blocker or ask the Human for a material routing change.

Record the delegated responsibility, selected profile, model/kind and confirmed low-effort setting in the ownership record and worker brief. Recheck them when reusing or resuming an agent.

The required profiles and low effort are workflow settings passed to Codex launched by `hc run`, or encoded in a verified template; they are not native `hc` flags. Recheck installed Codex help and actual profile configuration before launch. Codex must use `--no-daemon` to keep execution inside its terminal. Do not infer endpoint/model capability from configuration alone.

## Choose capability within the required routing
Discover supported agent kinds and provider-native options from installed help/configuration. Honor the Human’s requested model while preserving the mandatory profile and low-effort settings above. Do not invent available models, pricing, quotas, context sizes or reasoning options.

Choose a model capable of the assigned work at low effort. If low effort is insufficient to produce required evidence, escalate the task or routing decision to the Human rather than increasing effort automatically. Security/payment decisions still require appropriate evidence and independent review, not simply a large model label.

Record chosen responsibility/profile/kind/model, the low-effort setting, why the route fits, capability uncertainty and resource limit. If selection cannot be verified, ask or report the blocker; do not silently substitute another provider, profile or effort level.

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
