# M0 delegation execution receipt

## Grant and ownership

Human request: “Spawn sub-agents với model room-peer-lite để xử lý”, referring to the task backlog. Main is coordinating and the accepting Lead; no technical acceptance yet. Reserved policy changes, external publication, destructive operations and Core-control trials remain unapproved. No recursive delegation. Initial concurrency bound: three docs-only workers, one initial discovery pass each, requested 15-minute bound (not an enforced runtime timeout). Main implementation fallback is stop.

## Selected route

Interactive `herdr-app do pane.split`, explicit Main pane, current Main tab; no new tab or space. Cwd set by argv to `/Users/nvt/Documents/Workspace/kz-suv`. Selected argv: `omp --no-session --model kz/room-peer-lite` plus intended positional assignment. Installed OMP reports 19.8.0. `omp models find room-peer-lite --json` returned exact selector `kz/room-peer-lite`; selected model is not independently attested inside workers.

Main binding: terminal `t1pk`, pane `pf5391539046bb894b4168d33f74d9842`, tab `tb003b7d23df25646b14bf319376ba6b50`, space `sp63b61ed80e411fb00264837c38c976a0`.

| Assignment | Returned terminal | Returned pane | Exclusive intended writable scope |
| --- | --- | --- | --- |
| KZ-01 authority/contracts | t1sh | pb8795bdb564ee2935f4f5cf6c76c894b | docs/discovery/authority-contracts.md |
| KZ-02 bounded Herdr discovery | t1sj | pc4af93f93381ce5cd12a3065a3c7bbb4 | docs/discovery/herdr-capability-matrix.md; docs/discovery/herdr-runtime-map.md |
| KZ-03 bounded provider discovery | t1sk | p9d677ea4795a9c570838841a780fc3d3 | docs/discovery/provider-capability-matrix.md |

KZ-02/03 are restricted to independent source/local-help research while KZ-01 authority decisions remain unresolved. No code-writing worktree was provisioned: these assignments are docs-only. Intended brief revision `m0-r1` requires explicit acknowledgment of sender Main, task, scope and revision before substantive work; reports remain visible in worker terminals. Main owns this receipt only.

## Observed versus unresolved

- All three split calls returned pane/terminal IDs; subsequent `herdr-app ls` showed all three as `working`, app `omp`, alongside Main.
- Main was focused explicitly for Human access. Window screenshot `/tmp/kz-suv-m0-workers.png` showed the four panes but blank terminal surfaces. This is not readiness or acknowledgment evidence. Tool issue reported through `report_issue`.
- Later surface inspection showed all three interactive prompts idle and asking for a task: the startup brief was not delivered. The launch trace expands `$1` in the outer shell before reaching worker argv. Do not reuse that construction; future authorized launches must use `jq -cn --arg brief …` and pass `--argv "$argv_json"`.
- Existing panes were reused, not relaunched. Main delivered each assignment via explicit pane focus, clipboard paste and terminal-targeted lowercase `enter`. Uppercase `Return` was rejected without submission. Paste first appeared as a text attachment; the subsequent Enter submitted it. No duplicate task turn was observed.
- Screenshot `/tmp/kz-suv-m0-ack-final.png` shows KZ-01 and KZ-02 explicitly acknowledging Main, task, revision m0-r1, owned paths and restrictions, then reading their source files. KZ-03 shows the intended task and begins source reads; its explicit ACK is not yet observed in that screenshot.
- No restart, kill, adoption, policy expansion or alternate Core interface was attempted. Worker startup surfaces report GitLab MCP failure (missing executable); no repair or credential inspection authorized. Model was selected by argv/catalog, not independently runtime-attested.
- Readiness/ack verification complete for all three assignments. Screenshot `/tmp/kz-suv-provider-ack-current.png` shows KZ-03 explicitly acknowledging sender Main, KZ-03, m0-r1, its exclusive output path and restrictions, and confirms continuation without task duplication. KZ-01/02 ACK evidence is above. No relaunch occurred. Model selection remains argv/catalog evidence rather than independent runtime attestation; task-result acceptance is separate.
- KZ-03 is now blocked on an actual tool approval UI: `Allow tool: bash`, command beginning `cd /Users/nvt/Documents/Workspace/kz-suv && ls docs docs/plans tasks -r -f …`, options `Approve`, `Approve bash for this session`, `Deny`. Main did not approve or impersonate the Human. Full command is truncated in the visible UI; inspect/expand it before a Human decision. The approval blocker does not invalidate the observed ACK.
- Running worker processes have not been stopped. No worker result accepted; no GAP closed; no implementation claimed.

## Implementation continuation and layout direction

Human authorized discovery workers to continue toward implementation using exact `kz/room-peer-lite`, then explicitly changed layout direction: workers must use separate tabs, not splits in Main tab. This supersedes the earlier Main-tab layout instruction for this task; no global operating-policy edit implied. Current inventory no longer resolves the three earlier worker terminals; no assumption they remain active or were cleaned up by Main. Their artifacts exist but are not yet accepted.

A new bounded KZ-04 docs/spec worker was launched in separate tab `tb1a7818fbcf59e75c864948953c0422d2`, terminal `t1sp`, same space, using correctly quoted `jq -cn --arg brief` argv construction. Screenshot `/tmp/kz-suv-kz04-tab.png` shows complete startup brief m0-r2, cwd kz-suv and model `room-peer-lite` in status bar. Explicit ACK not yet observed. Exclusive outputs: terminal-session-lifecycle.md and integration-decisions.md. Worker must establish discovery gaps/contracts and prepare KZ-05 handoff, not write code in Main. Code-changing continuation requires a dedicated verified worktree and exclusive code scope before edits. No duplicate code writer launched.

## KZ-05 worktree input boundary

Observed base HEAD is `7279d6d258503c33448d39fc0b236389c74bcf10`; the Main checkout has a modified orchestration plan and untracked tasks/discovery. A worktree created from that HEAD alone does not contain the operative contracts. Before KZ-05 code authorization, Main must inspect and accept the relevant inputs, then provide an explicit input manifest with original path, content hash, acceptance/limitations and snapshot location outside the code candidate. Supply those pinned snapshots to the worker as read-only reference inputs; do not let it silently read evolving Main files as its contract. Refreshing an input requires a new manifest revision and worker acknowledgment. Existing discovery output is not accepted merely because it exists.

Keep the task worktree's tracked code base separate from reference inputs. Do not stage, commit, copy wholesale into the candidate or attribute the preexisting dirty plan/untracked tasks/discovery as KZ-05 implementation changes. The implementation receipt must distinguish code base/candidate, reference-input revision and post-integration verification. No accepted-input manifest has yet been produced; this remains a prerequisite for code handoff.

## KZ-05 implementation launch — impl-r1

Main reviewed KZ-04 handoff sections 5–10 and accepts only the source-backed runtime foundation requirements for implementation: Node 24.15.0, TypeScript modular monolith, validated configuration, structured redacted logs, lifecycle operations and truthful readiness. This is not full M0 acceptance or proof of discovery capabilities. Open Core/security/SQL decisions remain gates for their dependent tasks. Supervision design may be implemented/documented without installing or enabling a shared login service.

Dedicated worktree `/tmp/kz-suv-kz05-runtime`, branch `task/kz-05-runtime`, base `7279d6d258503c33448d39fc0b236389c74bcf10`, initially clean. Reference snapshots at `/tmp/kz-suv-kz05-inputs.SF0nxS`, read-only permissions, `MANIFEST.sha256` records original relative paths and content hashes. Contains operating instructions, relevant plan, coverage, KZ-05 task and authority/integration/lifecycle discovery contracts; these are reference inputs, not candidate code changes. Node observed v24.15.0. Inputs are bounded acceptance as stated above, not blanket acceptance of proposals.

Worker launched via correctly quoted argv with exact `kz/room-peer-lite`, separate tab `tbbc204754d949809116afc72197525eba`, terminal `t1ss`. Screenshot `/tmp/kz-suv-kz05-start.png` shows full brief impl-r1, correct task branch/worktree and `room-peer-lite` model in status bar. ACK pending at this observation. Own runtime manifest/lock/tsconfig, source, scoped edge-case tests and CLI user docs inside worktree only. No commit/integration, recursive delegation, model substitution, service installation or Core probes authorized. Main retains status/acceptance ownership. Requested bounded 30-minute pass, not enforced process timeout. Integration and post-integration checks remain outstanding.

### KZ-05 latest observed gate

Initial manifest generation accidentally included its own empty-file hash. Main removed only that self-entry and restored read-only permissions; all nine reference files then passed `shasum -a 256 -c MANIFEST.sha256`. Correction revision impl-r1a was placed in worker input, but screenshot `/tmp/kz-suv-kz05-ack-current.png` shows an intervening tool-approval dialog; do not claim the correction was submitted or acknowledged. Worker visibly said it would ACK/verify inputs, but full requested ACK is still pending. No code acceptance claimed.

Human approval required: `Allow tool: bash`, command `cd /tmp/kz-suv-kz05-inputs.SF0nxS && shasum -a 256 -c MANIFEST.sha256; echo "---"; cat MANIFEST.sha256`. Main did not approve. Choices include Approve, Approve bash for this session, and Deny and send message. Task is blocked on that gate; model status bar shows room-peer-lite and correct worktree/branch. Main has not executed project checks while worker edits are pending.

### KZ-05 verification denial observed

Screenshot `/tmp/kz-suv-kz05-gate-latest.png` supersedes the earlier pending-first-approval observation: worker's initial bash verification returned `Tool call denied by user: bash`. Worker then requested another bash manifest verification and is awaiting approval again. Main has not approved either request. Do not treat the denial as a transient error or permission to retry through a different route. Full identity/scope/revision ACK remains unverified (worker said it would ACK, not the required explicit receipt). KZ-05 remains blocked; verification work cannot be completed without resolving the Human denial/approval boundary. Do not send additional duplicate verification instructions.

### KZ-05 handback and Human approval follow-up

Human said `approve` for the previously reported pending verification. On inspecting the bound worker terminal, no approval dialog remained: worker was idle with implementation handback. No approval keystroke was sent to an idle prompt. Screenshot `/tmp/kz-suv-kz05-before-approve.png` shows candidate summary and limitations; status bar room-peer-lite, correct task worktree. The intervening approval history is not inferred.

Main independently executed in candidate `runtime/`: `npm run typecheck` PASS; `npm test` (including build) PASS, 3 files / 33 tests in 1.96 seconds. npm emitted existing configuration warnings; checks succeeded. Candidate moved to in_review, not done. No source acceptance, integration, service install or Core GAP closure claimed. Worker says no service installed, IPC/SQLite/dispatch unimplemented by design for later tasks, logs follow unavailable, and Node mismatch branch cannot execute on the matching host. These limits need source review against KZ-05 acceptance before integration.

### KZ-05 review/fix ownership

Main source review found mismatched-state readiness, failed identity lookup treated as dead process, and absent existing directory/symlink validation. These are source-backed acceptance blockers, not reproduced results. Assigned fix-r1 and targeted regressions to existing author t1ss only. No Main code edits or integration while author is active. Independent reviewer launched with exact kz/room-peer-lite in separate tab `tb642b60697ae2c5ae4359a1005356b655`, terminal `t1sz`, read-only candidate, exclusive report `/tmp/kz-suv-kz05-review.md`. Screenshot `/tmp/kz-suv-review-progress.png` shows correct model and complete review brief; ACK/result pending. Reviewer must identify candidate changes during review; final review must cover the corrected candidate. Prior green checks do not certify subsequent edits.

## Model constraint follow-up

Human reiterated exact required selector `kz/room-peer-lite`. Screenshot `/tmp/kz-suv-worker-model-error.png` identifies the failing session as KZ-01 (`t1sh`), not KZ-03. Its visible history includes `Session-only model: kz/room-peer-lite`, followed by another request error `All credentials for model gemini-3.8-flash-high are cooling down`. Thus selected client model and failed backend model differ; the screenshot alone does not establish alias mapping, fallback or which backend served previous requests. Do not claim all workers' actual backend models are attested. No alternate model, credential/config change, relaunch or additional retry was performed by Main. KZ-01 marked blocked pending route resolution; KZ-03 visibly progressed to matrix checks, superseding its earlier approval blocker. All future worker selections must remain exactly `kz/room-peer-lite`; no silent substitution.
