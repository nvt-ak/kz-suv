# Provider capability matrix — OMP, Claude Code, Codex (M0 / KZ-03)

Status: **documentation matrix technically accepted by Main t1t4, not functional/runtime-accepted.** Independent Peer t1tp scoped PASS on authority/dimensions/unknown baseline; disclosed per-row display limitation, bounded row-detail follow-up PASS with disclosed display-elision limits. This is not full row-level independent acceptance or provider runtime proof.
Task: [KZ-03](../../tasks/03-m0-provider-discovery.md), current documentation revision `provider-r1`, retaining historical `m0-r1` evidence. [KZ-01](../../tasks/01-m0-authority-contracts.md) documentation contract is technically accepted; Human conditionally approved published Core integration, not live provider probes. The baseline pass made **no provider launches, hook/config edits, session adoption or live probes**. Current revision does not refresh installed versions or persisted schema observations. Every capability below keeps runtime status `not_discovered`; static evidence is **not** runtime proof. Main's separate independent OMP reviewer launches prove neither provider activation/ack nor recovery/usage contracts for these bridges.

Source contract: [plan §4 D07–D09](../plans/brief-orchestration.md), §8 activation/execution, §10.1 accountability, §10.2 provenance; [COVERAGE.md](../../tasks/COVERAGE.md). GAPs in scope: G04, G06, G07, G13, G15, G20, G24 ([§11 GAP register](../plans/brief-orchestration.md)).

## 1. Evidence baseline (2026-12-18, read-only)

Installed binaries observed on this machine:

| Provider | Path | Observed version | Kind |
| --- | --- | --- | --- |
| OMP | `/Users/nvt/.local/bin/omp` | `omp v19.8.0` (`omp --version`) | Mach-O arm64, single binary |
| Claude Code | `/opt/homebrew/bin/claude` → `/opt/homebrew/Caskroom/claude-code/2.1.332/claude` | `2.1.332 (Claude Code)` | Mach-O arm64, single binary |
| Codex | `/Users/nvt/.local/bin/codex` → `~/.codex/packages/standalone/current/bin/codex` | `codex-cli 0.166.0` | Mach-O arm64, standalone package (`codex-package.json`: layoutVersion 1, `bin/codex`, `bin/codex-exec-server`) |

Commands actually run (all read-only, short-lived): `--version`, `--help` on each binary and on selected subcommands (`omp session|usage|stats|ps|models|plugin|agents|acp|render-system|config`, `claude` top-level, `codex resume|fork|exec|app-server|agents|debug|remote-control|doctor`), `omp config path|get`, `omp render-system -p` (output inspected for section headings only), `ls`/`jq`/`sqlite3` schema reads of local config and session stores, and `grep -c` cost-field checks. No binary was launched in an agent session. Bare `omp usage` returned only: No credentials found. Run omp and use /login to add accounts. That is a local credential check, no provider call, so no usage/limit data was observed.

Not run, by constraint: `claude` or `codex` interactive/print/escalated sessions, `omp` TUI sessions, `omp acp`, any `--resume`, `serve`/app-server/daemon starts, `codex login`, any socket connection, any pane/adoption action. `omp usage` without creds shows the subcommand exists but is not a runtime usage proof.

Local stores inspected for *schema shape only* (no values copied, no secrets recorded): `~/.omp/agent/sessions/**/*.jsonl`, `~/.omp/stats.db`, `~/.omp/agent/models.db`, `~/.claude/projects/**/*.jsonl`, `~/.claude/settings.json` (keys only; env values omitted), `~/.codex/sessions/**/*.jsonl`, `~/.codex/config.toml` (section names only); `~/.codex/hooks.json`; `~/.claude/hooks/herdr-agent-state.sh`; `~/.codex/herdr-agent-state.sh`. Environment values (API keys, gateway tokens) exist in these files; they are deliberately not reproduced here.

`omp` installed harness docs were read via local `omp://` topics: `cli-reference`, `session`, `session-operations-export-share-fork-resume`, `hooks`, `extensions`, `extension-loading`, `approval-mode`, `context-files`, `config-usage`. These are upstream docs shipped with the installed binary; they describe source contracts, not local runtime acceptance.

## 2. Status and evidence-level legend

Runtime capability status uses the plan vocabulary ([§4.1](../plans/brief-orchestration.md)): `supported | partially_supported | unsupported | not_discovered | unsafe`. **Every capability axis is `not_discovered`** in this pass because no provider execution was authorized or attempted. §3 records the static candidate evidence (installed help, installed config shape, persisted schema) so later bounded tests target the right surface; §4 records per-provider scope limitations.

Evidence levels kept separate per [§10.2](../plans/brief-orchestration.md): `source-doc` (installed upstream doc), `installed-help`, `installed-config-shape`, `persisted-schema`, `runtime-verified` (none this pass).

## 3. Cross-provider summary

Each provider column is an independent capability record per axis: mode `read` for detection/observation/usage/pricing/instruction/trace; mode `control` for attach/registration/ack/resume. All runtime test evidence is `none`; tested runtime version is `none`. Adapter installed-version baseline is in §1; each cell names its local-help/schema evidence, with provider-specific limitations and invalidation in §4 and shared invalidation in §7. Presence of stored usage fields does not establish cumulative-versus-delta semantics or replay-safe dedup; those remain unknown until bounded provider-specific proof. A trace ID candidate is not a verified replay key.

All runtime statuses `not_discovered`; static evidence summarized below.

| Axis (task / plan) | OMP | Claude Code | Codex |
| --- | --- | --- | --- |
| Detection (binary, model list) | `omp --version`; `omp models ls`, `omp models find <pat> --json` present in help | `claude --version` | `codex --version` |
| Explicit attach / auto registration | No registration interface in installed help. Upstream extension event hooks exist (`omp://hooks`, `omp://extensions`); candidates only | No registration interface in installed help; `--bg/--background` + `claude agents` manage background sessions locally; herdr hook script exists in user config | `codex agents` browses sessions on app-server daemon; `codex app-server` (experimental); herdr hook script exists in user config |
| Native session identity | `--session-id <uuid>`, `--session-dir`, `--no-session`, `--profile`; persisted JSONL header `{type:"session", version, id, cwd, timestamp}` | `--session-id <uuid>`, `--resume`, `--continue`, `--fork-session`, `--no-session-persistence` (print only); persisted JSONL has `sessionId` | `codex resume [SESSION_ID] --last`, `codex fork`; persisted JSONL `session_meta.payload.session_id` |
| Registration/grant/revision ack | Not found in help (no ack contract) | Not found in help | Not found in help |
| Execution & approval observation | `--approval-mode` flag; upstream approval-policy doc; `tools.approval.*` settings; `stats.db` tables `tool_calls`, `tool_approvals` | `--permission-mode` (acceptEdits, auto, bypassPermissions, manual, dontAsk, plan), `--permission-prompts host or none`, `--permission-prompt-tool`, `--allowed-tools`; hook events PreToolUse/Notification | `-a/--ask-for-approval` with values `on-request` or `never`, `-s/--sandbox`, `--approve-for-me`; hooks in `~/.codex/hooks.json` (PreToolUse/PostToolUse/PermissionRequest/Stop/UserPromptSubmit/SessionStart) |
| Resume / recovery | `-c/--continue`, `-r/--resume <id or path>`, `--restore` (resume and finish interrupted turn), `--from-claude`, `--from-codex`; `omp session` pack/unpack/moved/lease/import-claude | `-c/--continue`, `-r/--resume <id>`, `--fork-session`, `claude attach <id or name>`, `claude rm <id>` | `codex resume <UUID> --last`, `codex fork`, `codex exec resume` |
| Cumulative / delta usage | `model_usage` JSONL entries with per-request `usage`; `stats.db` tables `session_rollup`, `message_rollup`, `tool_rollup`, `session_dirty`; `omp stats --json` | assistant JSONL entries carry `message.usage` (input/output/cache_creation/cache_read, `iterations`, `service_tier`); `cost-state` summary records; `--output-format json`/`stream-json` in print mode | `token_usage_record` entries with `usage`, `turn_token_usage`, `thread_token_usage`; `codex exec --json` emits JSONL events |
| Pricing evidence | `model_usage.usage.cost` per request; model catalog cache holds per-model `cost` fields (`input`, `output`, `cacheRead`, `cacheWrite`); `omp usage --json/--history/--days/--redact` provider-acceptance usage (needs auth) | `cost-state.totalCostUSD` and per-model `modelUsage.<model>.costUSD`; `hasUnknownModelCost: true` marks unpriced model cost as partial | No cost field found in sampled persisted session (`grep -c cost` → 0); usage only |
| Instruction visibility | `--system-prompt`, `--system-prompt-template`, `--append-system-prompt`, `--no-context-files`, `--no-rules`, `--skills`, `--skill`; `omp render-system -p` renders effective system prompt sections | `--system-prompt`, `--append-system-prompt`, `--settings`, `--setting-sources`, `--bare`; hooks per settings | `codex debug prompt-input` ("Render the model-visible prompt input list as JSON"); `config.toml` features (`hooks = true`) |
| Trace/replay IDs | JSONL `id`/`parentId` tree, `model_usage.id`; `omp session pack` archives; no replay tool found in help | `sessionId` + `requestDigest`, `shapeHash`, `api-request` entries; no replay tool found in help | `session_meta.session_id`, `token_usage_record.response_id/thread_id/turn_id`; `--enable/--disable` feature flags |
| OSC app/status as identity | **Not identity evidence.** OSC status/ app state is presentation only; per [KZ-03 acceptance](../../tasks/03-m0-provider-discovery.md) never used as native identity or consent | same | same |

## 4. Per-provider detail

### 4.1 OMP (v19.8.0)

- **Detection**: `omp --version`, `omp models ls|find|--json|--kind`, `omp config path` (`~/.omp/agent`). Model catalog cache table `model_cache` (`~/.omp/agent/models.db`) stores composed models as JSON with `id`, `api`, `provider`, `reasoning`, `cost{input,output,cacheRead,cacheWrite}`, `contextWindow`, `thinking`. Static only.
- **Activation/hooks**: installed help shows no herdr registration hook or socket integration in `~/.omp/agent` (`extensions/`, `hooks/` absent). Upstream docs describe extension/hook runtime with events `session_before_switch`, `session_switch`, `tool_call`, `tool_result`, `before_agent_start`, etc. — candidates for later research, not a selected route. No ack/operative-revision contract observed.
- **Identity/resume**: `--session-id` (must be lowercase UUID), `--no-session` (ephemeral), `--session-dir`. Persisted JSONL version 3 header carries `id` and `cwd`. `--restore` claims to resume "the interrupted turn and the subagents it was running" — requires runtime verification, not accepted.
- **Usage/pricing**: `model_usage` entries record per-call `usage{input,output,cacheRead,cacheWrite,totalTokens,cost{...}}`, `"provider":"kz","model":"room-lead"` (observed in a persisted session), `stopReason`, `duration`, `ttft`. `stats.db` has `messages`, `session_rollup` with `cost_total`, `unpriced`, `requests`, token columns. Missing values remain unknown, not zero.
- **Tools/instructions**: `--tools` / `--no-tools`; approval tiers in upstream `approval-mode` doc; settings `tools.approvalMode` values `always-ask`, `always-ask-cached`, `write`, `yolo`. `--no-rules`, `--no-context-files`, `--append-system-prompt`, `--system-prompt-template`. `omp render-system -p` exists and printed effective instructions for cwd (including repo rules), an observation of the renderer surface only.
- **Limits**: no herdr hook installed; no runtime resume test; `omp usage` unauthenticated locally. Invalidation: OMP version change, session JSONL `version`/`CURRENT_SESSION_VERSION` change, docs path change.

### 4.2 Claude Code (2.1.332)

- **Detection**: `claude --version` only in help; no JSON model-discovery subcommand observed in top-level help. `claude doctor` exists (not run: may write diagnostics).
- **Activation/hooks**: top-level help lists `--settings`, `--setting-sources`, `--plugin-dir`, `--agents`. Installed `~/.claude/settings.json` has a `hooks` map with events `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `Stop`, `StopFailure`, `SessionEnd`, `Notification`; includes a herdr integration script (`~/.claude/hooks/herdr-agent-state.sh`, `HERDR_INTEGRATION_ID=claude`, version 7) plus paseo/codeburn hooks. **Observation only** — that script is owned by herdr integration, not edited or invoked here. No ack or revision-contract interface in help.
- **Identity/resume**: `--session-id <uuid>`, `--resume <id>`, `--continue`, `--fork-session`, `--no-session-persistence` (print only), `--bg/--background`, `claude agents`, `claude attach`, `claude rm`. Persisted transcripts (`~/.claude/projects/<slug>/<sessionId>.jsonl`) carry `sessionId` in records. Native identity is provider-side; OSC/status must not substitute.
- **Usage/pricing**: assistant records contain `message.usage{input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, output_tokens_details.thinking_tokens, iterations, service_tier}`. Session contains `cost-state` summaries with `totalCostUSD`, `totalAPIDuration`, `modelUsage.<model>.costUSD`, and `hasUnknownModelCost: true` — so cost must be treated as partial/estimated, not billed truth. `--output-format json|stream-json` exists for `--print`.
- **Tools/instructions**: `--permission-mode` values listed; `--permission-prompts host or none`, `--permission-prompt-tool`, `--allowed-tools`. `--system-prompt`, `--append-system-prompt`, `--settings/--setting-sources`, `--bare`, `--strict-mcp-config`. `CLAUDE.md` context files documented by preference; project `CLAUDE.md` absent in this repo.
- **Limits**: no runtime resume proof; `--no-session-persistence` restricts resume by design (print only); no local pricing table observed. Invalidation: Claude version change, settings hook shape change, transcript schema change.

### 4.3 Codex (codex-cli 0.166.0)

- **Detection**: `codex --version`; `codex debug models` renders raw model catalog JSON (subcommand exists, not executed); `codex doctor` diagnoses config/runtime (not run).
- **Activation/hooks**: `~/.codex/config.toml` sets `[features] hooks = true` and `~/.codex/hooks.json` defines hooks for `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PermissionRequest`, `Stop`; includes a herdr integration script (`~/.codex/herdr-agent-state.sh`, `HERDR_INTEGRATION_ID=codex`, version 10) plus paseo/impeccable hooks. Observation only; not edited or invoked. `codex app-server` is `[experimental]`, with `daemon/proxy/generate-ts/generate-json-schema`, `--listen stdio, unix, ws, off`. `codex agents` browses sessions on shared app-server daemon. `remote-control` manages that daemon with remote control; `codex remote-control start|stop|pair` exist — restricted material, not exercised.
- **Identity/resume**: `codex resume [SESSION_ID] [PROMPT]` (`--last`), `codex fork [SESSION_ID]`, `codex exec resume`. Persisted rollout JSONL has `session_meta.payload.session_id`, `cwd`, `cli_version`, `runtime_workspace_roots`, `model_provider`. Note sampled persisted session recorded `cli_version: "0.172.0"` vs installed `0.166.0`: a different install/version wrote it; mismatch must be tracked in later proof.
- **Usage/pricing**: `token_usage_record` entries carry `payload.usage{input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens, reasoning_output_tokens, total_tokens}`, plus `turn_token_usage`, `thread_token_usage`, `thread_id`, `turn_id`, `session_id`, `response_id`. No cost field found in the sampled session JSONL (`grep -c` = 0). `codex exec --json` emits JSONL events.
- **Tools/instructions**: `-a/--ask-for-approval` with values `on-request` or `never`; `-s/--sandbox` with values `read-only`, `workspace-write`, `danger-full-access`; `--approve-for-me`; `--search`; `codex debug prompt-input [PROMPT]` renders model-visible prompt input as JSON (exists, not executed). `~/.codex/config.toml` projects/model_providers are present (contents redacted here).
- **Limits**: no runtime resume proof; app-server is experimental; no pricing evidence. Invalidation: Codex version change, hooks schema change, rollout JSONL schema change.

## 5. Cross-cutting constraints carried from the contract

- **Approval observation ≠ Human authorization** ([§8.1/§8.3](../plans/brief-orchestration.md), D09). Provider permission modes (`--approval-mode`, `--permission-mode`, `-a/--ask-for-approval`) are execution-policy knobs, not evidence of Human consent. No matrix cell may be promoted to `supported` on help output alone.
- **No OSC app/status as native identity** ([KZ-03 acceptance](../../tasks/03-m0-provider-discovery.md)). Native identity candidates are only provider session IDs (`--session-id`/session JSON `id`, `sessionId`, `session_meta.session_id`) plus provider-side ownership evidence.
- **No OMP native TSP dependency** ([G15](../plans/brief-orchestration.md)). TSP proposals are out of scope; this matrix does not rely on them.
- **Hooks/wrappers/extensions are candidates only** ([§8.1](../plans/brief-orchestration.md)). The herdr-installed agent-state hook scripts in Claude/Codex user config are observed facts about installed configuration, not an approved route; OMP ships its own extension/hook subsystem with no installed herdr hook. None may be selected as a bridge without provider-specific source + bounded runtime proof under KZ-01 authority.
- **Usage gaps**: missing fields stay `unknown`/partial, never 0 ([§10.1](../plans/brief-orchestration.md)). Claude's `hasUnknownModelCost` and Codex's absent cost fields require that rule. Token field overlap (Anthropic cache fields, Codex cached/reasoning subfields) needs normalization before summing.
- **Provenance separation** ([§10.2](../plans/brief-orchestration.md), G24): `installed-help`/`installed-config-shape`/`persisted-schema` claims here are not runtime-verified. Skill/rule visibility exists as render surfaces (`omp render-system`, `codex debug prompt-input`), but compliance/effectiveness cannot be claimed.

## 6. Blocked / pending

The rows below describe the `provider-r1` baseline. Subsequent Human-authorized [isolated OMP 19.8.2 probes](kz16-omp-probe.md) verify native session identity, RPC/extension lifecycle, model/tool events and cancellation at a tool approval prompt. They do not establish daemon registration, revision ack, or functional acceptance and do not update Claude/Codex authority or evidence.

| Item | State | Reason |
| --- | --- | --- |
| Runtime verification of any provider axis (launch, resume, usage capture, approval observation, ack) | blocked | KZ-01 documentation accepted, but no isolated provider-probe grant; independent reviewer launches are not bridge acceptance. Session adoption/probes and hook edits remain unauthorized |
| Activation/registration contract (grant, revision, ack) | pending | No provider interface observed; must be designed against KZ-01 + per-provider source evidence |
| `supported`/`partially_supported` promotions | pending | Require bounded execution evidence in an isolated owned target with Human-authorized grant |
| Reproducing quota/usage refresh (`omp usage`, `codex` app-server, Claude usage API) | blocked | Would require authenticated live calls / external network actions not authorized |

## 7. Invalidation conditions

Re-run this bounded discovery (not every task) when: any provider version changes; installed help output or hook/config files change; session storage schema (`version`, `session_meta`, transcript record types) changes; KZ-01 resolves an authority/attachment route; any claim is contradicted by later runtime observation.

## 7.1 Bounded OMP 19.8.6 live delivery update (2026-12-22)

This is a versioned addendum, not a rewrite of the `v19.8.0` discovery baseline or other providers' statuses. `runtime-verified` only for the owned one-shot native App/Core canary: the OMP extension identified session `01a29b85-86b9-76ec-9ee9-b3150f795300` and terminal `t1xs`, acknowledged a matching operative grant/revision, emitted `message_start` for the exact agent-attributed task, and the real daemon journal resolved attempt `omp:bdc2351e-24fd-4cfb-bdf8-c8c826f0b81d` to `delivery: acknowledged`, `execution: unknown`. See [KZ-16 live acceptance record](../../tasks/16-m5-omp-bridge.md#live-dispatch-gate--owned-canary-verified-production-route-pending). This is historical evidence for the pre-review candidate only: Peer found its `message_start` receipt could match an unrelated agent-attributed message with identical text. The revised adapter injects a per-delivery marker; an owned App/Core canary with OMP 19.8.6 on pane `pb994e6d6c9123b59a6e63ed24f4345bd` reached durable `delivery: acknowledged`, `execution: unknown` for attempt `omp:f6b72546-971e-4f16-bfba-c4fac297e2f6` (receipt `/var/folders/qd/vtnp582d5xbdh46zr2dmx1x80000gn/T/kz16-live-authorized-eoXnSE/receipt.json`). Independent Peer acceptance for the revised candidate is pending. No automatic registration, recovery, assistant completion or general production dispatch is claimed. Invalidate on OMP event/extension API, App/Core identity/launch, policy, model or target-session change.

## 8. Historical checks performed for baseline m0-r1

- Every relative Markdown link above resolves from `docs/discovery/` to an existing repo file.
- No file outside `docs/discovery/provider-capability-matrix.md` was written by this pass; `docs/discovery/m0-launch-receipt.md` (Main-owned) was read only.
- No credentials, tokens or API keys copied into this file.
