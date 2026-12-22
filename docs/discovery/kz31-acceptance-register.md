# KZ-31 — Acceptance and regression register

**Baseline snapshot:** `delegated-r1` at `c516f849326686456410a0303e10502593cab8cc`. Independent Peer `t1vn` approved and Main accepted that bounded documentation baseline. **Current receipt reconciliation (2026-12-22):** [delta below](#current-receipt-reconciliation-2026-12-22) and [E13–E30](kz31-evidence.md#post-baseline-receipts-e13e30) supersede baseline-only status statements, not historical checks. No integrated KZ-31 runtime acceptance or Human acceptance; no GAP closed by this register.

[Plan](../plans/brief-orchestration.md) §1 defines authority and evidence levels; §2 defines the numbered invariants; §§11–13 define the GAPs, milestone exits and scenarios below. Each G/T ID links to its exact source wording and implementation owners in the [coverage register](../../tasks/COVERAGE.md). Owner numbers are KZ task IDs, not evidence IDs. E01–E12 resolve to the baseline [candidate evidence index](kz31-evidence.md#candidate-records); E13–E30 resolve to its [post-baseline receipts](kz31-evidence.md#post-baseline-receipts-e13e30) for task-linked candidate, checks/results and limits. Coverage register is authoritative for ownership; any additional related evidence below does not reassign it. Apply [operating policy](../../HC_OCHESTRATOR.md) and [verification policy](../../hc-ochestrator/verification-and-safety.md) in addition to the plan.

- **Scoped**: named historical check passed only at a local boundary, fixture or identified artifact; outstanding proof stays listed. **Pending**: no matching pinned candidate/check/result for the required path; `—` means all three are absent, not failed. **Blocked**: an identified prerequisite (authority, verified capability, environment or failed validation) prevents advancing the named check. Every GAP is open. Invalidation triggers below add to the candidate-level rules; changed inputs require rechecking the affected callers and required independent review, not relabeling earlier receipts.
- On a fresh receipt, record source/owner, exact integrated candidate or pinned manifest, command/exit/result and evidence path, coverage/limits, obligation source, actual author/Peer/Lead decision and unresolved findings separately. Use scoped behavior/caller checks and actual browser/terminal surfaces where applicable. Reconcile a changed plan/owner map before changing coverage; keep superseded evidence with its original scope. Promote only the verified boundary; missing source data remains unknown. Keep Human steering, reserved actions and cleanup grants separate. No authorization to probe/control a target, launch/restart a service, inject faults or publish follows from this register.

## GAP coverage — plan §11

| GAP | Owners | Evidence / status | Open coverage and invalidation trigger |
| --- | --- | --- | --- |
| [G01](../../tasks/COVERAGE.md#g01) | 02,10 | E02 source/help; E10 scoped negotiation PASS | Installed endpoint hello/OpenRPC/version/capabilities blocked pending bound, authorized observation; new Core/endpoint/API version. |
| [G02](../../tasks/COVERAGE.md#g02) | 02,10 | E02 inventory limits; E10 scoped projection/opaque schema PASS | All configured machines and real non-terminal/orphan topology pending; changed scope, App doc schema or machine mapping. |
| [G03](../../tasks/COVERAGE.md#g03) | 06,10,15 | E06 atomic cursor and source lifetime; E10 scoped missed/epoch/refetch PASS | Live restore/reconciliation pending; source sequence/lifetime, reconnect, schema, journal or recovery changes. |
| [G04](../../tasks/COVERAGE.md#g04) | 09,16,17,18 | E09 scoped identity separation; E03 discovery only | Verified provider/run binding missing for all three; changed native identity/attach semantics or registry keys. |
| [G05](../../tasks/COVERAGE.md#g05) | 02,12 | E02 reports race limits; E12 scoped uncertainty/no resend PASS | Live dispatch and capability-specific check/send race not proven; change in transport/binding, command bytes or actual write boundary. |
| [G06](../../tasks/COVERAGE.md#g06) | 15,19 | E03/E04 source/spec only; pending recovery work | Terminal survival is not native resume. Per-provider verified session/context plus explicit degraded outcomes; resume/provider identity changes. |
| [G07](../../tasks/COVERAGE.md#g07) | 03,16,17,18 | E03 matrix accepted as docs; runtime not discovered | Prove per-provider activation, grant/revision/ack and manual-adoption gates; provider hooks, approval or consent semantics change. |
| [G08](../../tasks/COVERAGE.md#g08) | 09,10,24 | E09/E10 scoped freshness and no closure from partial source PASS | Live source conflict and browser display pending; source priority, coverage, freshness rules or read model changes. |
| [G09](../../tasks/COVERAGE.md#g09) | 07,12 | E07 concurrent acquisition/fencing; E12 local trigger dedup PASS | Integrated recovery/live delivery not claimed; authority/generation, restart, trigger key or dispatch caller changes. |
| [G10](../../tasks/COVERAGE.md#g10) | 01,08,13,23 | E01 conditional design authority; E08 local UDS fail-closed PASS; 13 pending | Policy and web gates pending, live Core control blocked; endpoint/actor/auth/grant/binding or gateway change; no same-user sandbox claim. |
| [G11](../../tasks/COVERAGE.md#g11) | 14,15 | E07 related local disposition/CAS tests; scope pending | Verify actual non-overlapping handover and old writer disposition, not lease expiry; worktree/resource graph, owner or recovery change. |
| [G12](../../tasks/COVERAGE.md#g12) | 11 | E11 isolated observer/read constraints PASS | Installed read/attach effects and gaps pending; permission, source method, framing, epoch or retention/redaction change. |
| [G13](../../tasks/COVERAGE.md#g13) | 03,10,16,17,18 | E03 discovery; E09/E10 related scoped unknown and partial-source handling | Missing OSC not idle/not-agent/completed; native bridge coverage pending; OSC/provider visibility, identity or parsing change. |
| [G14](../../tasks/COVERAGE.md#g14) | 05,08,23 | E05 scoped lifecycle; gui trial partially observed, kickstart timed out; E08 local readiness PASS | Supervised relaunch/login blocked pending authorized validation; browser-close independence missing; launchd/domain/executable or readiness/gateway change. |
| [G15](../../tasks/COVERAGE.md#g15) | 02,03,16 | E02/E03 historical research only | No installed native TSP capability proved or required as fallback; verify OMP bridge independently; changed route/provider/TSP contract. |
| [G16](../../tasks/COVERAGE.md#g16) | 13,21 | E01 review/authority contract only; 13 active, no result | Persist source-backed review plan and separately enforce independence/approval; policy, obligation, actor, action or candidate revision changes. |
| [G17](../../tasks/COVERAGE.md#g17) | 14,20 | E07 related local generation/CAS; room and registry pending | Single coordinator, resource exclusion and isolated parallel scopes; room lifecycle/registry/ownership rule change. |
| [G18](../../tasks/COVERAGE.md#g18) | 01,20 | E01 Main-tab policy documented; no runtime room candidate | Logical rooms must not create layout; out-of-policy auto-layout requires Human decision; policy or room-layout binding change. |
| [G19](../../tasks/COVERAGE.md#g19) | 15,19,20,21 | E04 spec; E12 local reopen only | Workflow/room continuity across session close or provider swap pending; checkpoint, room, grant, provider identity or recovery change. |
| [G20](../../tasks/COVERAGE.md#g20) | 25,26,27,29,30 | E03 unknown usage semantics; E06 schema checks only | Normalization, time unions, quality and audit validation plus browser evidence pending; identity/pricing, coverage/denominator, rubric, attribution or UI changes. |
| [G21](../../tasks/COVERAGE.md#g21) | 13 | E07/E12 prerequisite boundaries only; active, no receipt | No policy-path stop/revocation, serialized final-write or reconnect result; actor/grant/revision, queue, write boundary or stop contract changes. |
| [G22](../../tasks/COVERAGE.md#g22) | 22 | E06 pre-upgrade backup/manifest scoped; restore pending | Fresh generation, post-snapshot gap, reconciliation and missing-ledger no-resend; snapshot scope, grant history, storage or owner change. |
| [G23](../../tasks/COVERAGE.md#g23) | 06,22 | E06/E12 transaction/clean reopen PASS; failure-class proof blocked | Actual process-crash and OS/power separately; no WAL-only proof. SQLite/writer settings, storage, fault model or restore changes. |
| [G24](../../tasks/COVERAGE.md#g24) | 03,28,29,30 | E03 visibility discovery; E06 provenance schema PASS only | Runtime trace/identity, evidence levels, causal limits and browser drill-down pending; source semantics, retention, attribution/rubric or UI change. |

## Scenario coverage — plan §13

| Scenario | Owners | Candidate/check result | Required residual coverage and invalidation trigger |
| --- | --- | --- | --- |
| [T01](../../tasks/COVERAGE.md#t01) | 10 | E10 scoped topology/subscription PASS | Installed pane-open mapping; App schema, binding or observer change. |
| [T02](../../tasks/COVERAGE.md#t02) | 10 | E10 scoped partial inventory is not closure PASS | Confirm live closure without killing terminal/session; source authority/lifetime change. |
| [T03](../../tasks/COVERAGE.md#t03) | 15 | — pending | Unexpected process exit must not complete workflow; process and acceptance source changes. |
| [T04](../../tasks/COVERAGE.md#t04) | 06 | E06 atomic/COMMIT/reopen PASS; crash blocked | Actual interrupted ingestion preserves committed history; storage/transaction/crash condition changes. E05 is not this test. |
| [T05](../../tasks/COVERAGE.md#t05) | 12 | E12 scoped missing response/write throw → uncertain, no resend PASS | No bound live socket proof; actual delivery/response, recovery or send caller changes. |
| [T06](../../tasks/COVERAGE.md#t06) | 10,15 | E10 scoped epoch/missed/refetch PASS | Core restart with daemon running pending; Core lifetime, machine, refetch or daemon recovery change. |
| [T07](../../tasks/COVERAGE.md#t07) | 15 | E12 local startup/reopen evidence only; scenario pending | Restart daemon with surviving Core; restore before dispatch without duplicates. Startup/barrier/binding change. |
| [T08](../../tasks/COVERAGE.md#t08) | 06 | E06 duplicate ACK/no repeat publish PASS; E12 trigger dedup PASS separately | Integrated projection→trigger consumer idempotence unverified; ingestion/dedup key or caller change. |
| [T09](../../tasks/COVERAGE.md#t09) | 06 | E06 late event keeps authoritative projection/cursor PASS | Historical local boundary only; changed source ordering/version policy or transaction caller reopens. |
| [T10](../../tasks/COVERAGE.md#t10) | 19 | E03 discovery only; pending | Verify unsupported/failed resume and degraded/manual gate per provider; resume or failure semantics change. |
| [T11](../../tasks/COVERAGE.md#t11) | 19 | E03 discovery only; pending | Verify native identity/context per provider; session/run binding or version change. |
| [T12](../../tasks/COVERAGE.md#t12) | 14 | — pending | Overlapping writable scopes refuse conflicting assignment; scope/preparation or registry/gateway change. |
| [T13](../../tasks/COVERAGE.md#t13) | 09 | E09 missing PID/identity remains unknown PASS local | No adoption/send on stale identity through integrated policy; PID lifetime, canonical binding or adoption changes. |
| [T14](../../tasks/COVERAGE.md#t14) | 09,10 | E09/E10 scope and partial-source no-false-closure PASS | Live unavailable workspace/machine pending; source scope, epoch or freshness changes. |
| [T15](../../tasks/COVERAGE.md#t15) | 09,16,17,18 | E09 distinct execution/binding with same terminal ID PASS local | Real rerun evidence for each provider pending; provider run identity or canonical rebinding change. |
| [T16](../../tasks/COVERAGE.md#t16) | 12,15 | E12 semantic-cause dedup after reopen PASS | Recovery caller must use stable cause and not redispatch on snapshots/reconnect; cause key, trigger path or restore change. |
| [T17](../../tasks/COVERAGE.md#t17) | 10,15 | E10 scoped failed doc/projection with terminal health preserved PASS | Integrated dependent action gate with stale topology pending; doc failure, health projection or gating caller change. |
| [T18](../../tasks/COVERAGE.md#t18) | 07 | E07 two concurrent temporary SQLite acquisitions; one refused PASS | Not live supervised startup/dispatch; lock, ownership generation, write gateway or deployment change. |
| [T19](../../tasks/COVERAGE.md#t19) | 14 | E07 local lease/CAS prerequisite only; scenario pending | Writer still running after lease expiry cannot be overlapped; disposition and resource isolation changes. |
| [T20](../../tasks/COVERAGE.md#t20) | 21 | — pending | Provider done without verified artifact remains unaccepted; state/verification source changes. |
| [T21](../../tasks/COVERAGE.md#t21) | 19,21 | — pending | Provider swap keeps grants/checkpoints/uncertain commands; runtime, provider or transfer/restore change. |
| [T22](../../tasks/COVERAGE.md#t22) | 16,17,18 | E09/E10 related local separation, E03 discovery | Verify mod pane/orphan preserved without forced binding across provider integrations; topology, identity or activation changes. |
| [T23](../../tasks/COVERAGE.md#t23) | 11 | E11 repaint, local truncation, gap, no passive-read fallback PASS | Installed read/attach and browser consumers (24/30 as applicable) unverified; protocol, permission, retention or projection change. |
| [T24](../../tasks/COVERAGE.md#t24) | 08,22,23 | E08 UDS permission/protocol fail-closed PASS; E06 migration snapshot PASS | Restore history/artifact coverage, post-snapshot gap, recovery barrier and web errors pending; schema/snapshot/auth/transport changes. |
| [T25](../../tasks/COVERAGE.md#t25) | 12 | E12 marker visible in separate reader and clean reopen uncertain PASS | Actual daemon crash after socket write before response/submitted **not run**; write timing, startup or storage changes. |
| [T26](../../tasks/COVERAGE.md#t26) | 06,12 | E06/E12 deferred-FK commit rejects callback; E12 pre-write throw/reopen uncertain PASS | Actual crash between marker and write **not run**; marker transaction, transport or recovery changes. |
| [T27](../../tasks/COVERAGE.md#t27) | 20,21 | E01 documented contract; runtime pending | Conversation-only vs minimal registered room, no invented pane/agent/reviewer/acceptance; intake rule changes. |
| [T28](../../tasks/COVERAGE.md#t28) | 21 | E01 documented independent vs proportionate obligation; runtime pending | Obligation source differs by actual requirement, never docs/code alone; reviewer identity, obligation source or gate changes. |
| [T29](../../tasks/COVERAGE.md#t29) | 20 | — pending | Two rooms same repo: reject shared writable resources, permit verified isolation; allocation/registry/room binding changes. |
| [T30](../../tasks/COVERAGE.md#t30) | 20 | — pending | Coordinator closes/reopens into same room/grant/checkpoint, no redispatch; attachment, checkpoint or trigger changes. |
| [T31](../../tasks/COVERAGE.md#t31) | 07,20 | E07 stale coordinator/generation checks PASS local | Reconnected room coordinator fenced until explicit handover; coordinator lifecycle, generation or dispatch path changes. |
| [T32](../../tasks/COVERAGE.md#t32) | 13,21,23 | E01 contract only; 13 active, no result | Verify both independent review/approval gate orderings block only their dependent action; grant, actor, revision, gate or gateway changes. |
| [T33](../../tasks/COVERAGE.md#t33) | 20 | E01 current Main-tab policy; runtime pending | Room creation cannot create tab/space; out-of-policy layout blocked; room or Human layout policy changes. |
| [T34](../../tasks/COVERAGE.md#t34) | 13 | E07/E12 prerequisites only; active, no result | Queued/pre-admission stop; revoke after marker before write → known unsent; revoke after write begins → retain outcome; crash ambiguity stays uncertain, no unchecked handoff. Revocation/write serialization, durable marker, authorization or queue changes. |
| [T35](../../tasks/COVERAGE.md#t35) | 13 | — active, no result | Disconnected stop pending then reconnect; no false stopped, overlap or restored revoked authority; reconnect, stop and resource fences change. |
| [T36](../../tasks/COVERAGE.md#t36) | 22 | — pending | Reconcile stale backup missing later command/revocation before fresh-owner dispatch; snapshot, external history, old owner or auth changes. |
| [T37](../../tasks/COVERAGE.md#t37) | 06,22 | E06/E12 settings/atomic/reopen only; actual process and OS/power cases blocked | Verify committed events/attempts for each authorized failure class, at claimed storage boundary; storage/settings or failure conditions change. |
| [T38](../../tasks/COVERAGE.md#t38) | 16,17,18,19 | E03 documentation accepted, no functional/recovery PASS | An incomplete bridge/resume prevents functional three-provider exit; changed provider versions or approved scope changes. |
| [T39](../../tasks/COVERAGE.md#t39) | 20 | E01 policy only; runtime pending | Suspended zero-session room then attach preserves approval/owner/state, no dispatch; lifecycle/attachment gate change. |
| [T40](../../tasks/COVERAGE.md#t40) | 28 | E03 unknown trace identity; no runtime check | Replay/dedup, retries vs call count, missing coverage not zero; source ID/semantics or denominator change. |
| [T41](../../tasks/COVERAGE.md#t41) | 28 | — pending | Loaded/claimed not verified compliance; valid override not violation; identity/precedence/rule version change. |
| [T42](../../tasks/COVERAGE.md#t42) | 28 | E12 actual local ledger boundary only; scenario pending | Correct denial not agent fault; interpretation vs tool result; mediated timeout links actual ledger, native timeout uncertain without synthetic attempt; neither retried by analytics. Mediation/source/policy/projection changes. |
| [T43](../../tasks/COVERAGE.md#t43) | 28,29 | — pending | Skill presence not causal, no leaderboard/automatic policy writes, protect sensitive payloads; rubric, trace, authorized action and retention changes. |

## Architecture invariants — plan §2

I01–I14 index the numbered source list in order. Owner sets here identify the related implementation receipts; the source assigns cross-cutting accountability to KZ-01/KZ-31.

| Invariant | Related tasks | Candidate/check result | Open coverage / invalidation |
| --- | --- | --- | --- |
| I01 No terminal manager or replacement for an existing pane | 02,10,15,19 | E02/E04 design; E10 scoped read adapter | Verify recovery preserves existing terminal/default no replacement; creation authority, recovery action or target binding change. |
| I02 Pane, terminal, process, provider session and workflow execution distinct | 09,10,16–21 | E09/E10 local separation PASS | Integrated provider/workflow binding; entity keys, source schema or lifetime change. |
| I03 Disconnect ≠ termination; timeout ≠ stopped writer | 07,10,13–15 | E07 local stale/lease fence, E10 partial-source PASS | Worker disposition and disconnected stop/handover pending; stop status, timeout, ownership evidence or fencing change. |
| I04 No replay of uncertain command; ledger ≠ exactly-once | 06,12,13,15,22 | E06/E12 local marker/uncertainty/no resend PASS | Live/recovery/restore gates pending; protocol, command target, ledger/history, send boundary change. |
| I05 No committed-event loss or knowledge of unobserved events | 06,10,15,22 | E06 atomic/reopen, E10 gaps PASS scoped | Process/OS/power and restored gaps unverified; storage, epoch/sequence or restore change. |
| I06 UI/LLM/provider prompt not daemon state authority | 06,08,21,23,24 | E06 local journal/E08 auth boundary PASS | Integrated mutation and read model evidence pending; actor, routes, authority or provenance change. |
| I07 Missing OSC/provider status not idle, completed or not-agent | 03,09,10,16–18,21 | E03 discovery; E09/E10 local unknown handling | Provider/workflow integration pending; status visibility/source precedence/completion rule change. |
| I08 Provider done ≠ task accepted | 16–18,21 | E01 documented distinct gates; no runtime candidate | Verify artifact/technical/Human acceptance independently; provider-state or acceptance workflow change. |
| I09 Discovery does not grant adopt/dispatch authority | 01,08,13,16–18 | E01 conditional contract; E08 local rejection PASS | Live policy/capability/target gate pending; discovery/actor, binding, policy or route change. |
| I10 Source/menu availability ≠ supported runtime capability | 01–03,10,11,16–19 | E02/E03 negative discovery limits; E10/E11 fixtures only | Require bounded installed proof; version, machine, permission or route change. |
| I11 Preserve Human steering, independent Peer and Lead acceptance | 01,13,21 | E01 authority docs and bounded historical receipts; KZ-31 Peer/Lead pending | Enforced runtime workflow and actual combined candidate approval pending; Human grant, review obligation, actor or candidate changes. |
| I12 Predeclare review obligation; standalone without invented roles | 01,20,21 | E01 documented and scoped historical review evidence | Engine/receipt runtime checks pending; requirement source, plan or independence rule changes. |
| I13 Supervisor is portfolio loop; not mandatory per-task stop or dedicated Lead pane | 01,20,21 | E01 policy contract; runtime pending | Verify coordination never manufactures role/placement by default; policy/route or layout change. |
| I14 Room isolates state/authority/write scope, not a Core sandbox | 01,13,14,20,23 | E01 policy; E07/E08 scoped local enforcement PASS | Room integration/policy gateway pending; resource, authority, Core permissions or room model changes. |

## Milestone exits — plan §12

| Exit | Evidence status | Remaining exit proof |
| --- | --- | --- |
| M0 | E01–E04 documentation technically accepted within stated limits | Inventory, freshness/reconnect and activation runtime unknowns remain; bounded live discovery/authority gates are not waived. |
| M1 | E05–E08 scoped foundation PASS; supervision trial blocked | Supervision and durability by failure class; restart/recovery on actual integrated inputs. |
| M2 | E09–E11 scoped local/fixture PASS | Installed configured multi-machine coverage, non-terminal/offline/orphan/freshness evidence, final combined inputs. |
| M3 | E06–E08/E12 plus E13/E14 local policy/resource gates | Live bound send/revocation, disconnected worker disposition and affected caller integration remain unproven. |
| M4a | E04/E10/E12 plus E15 scoped recovery candidate `c2` | Live daemon/Core restarts and provider/checkpoint continuity remain unproven. |
| M5 | E16 scoped OMP delivery; E17 Claude static only; E18 Codex blocked | Three-provider activation/ack/identity/execution and unattended dispatch not accepted. |
| M4b | E19 per-provider review, no native resume accepted | Runtime native context/run binding and safe provider switch needed; terminal survival insufficient. |
| M6 | E20/E21 scoped room/workflow checks | Integrated provider continuity, review obligations and accepted workflow execution unproven. |
| M7 | E22 backup candidate with blocking Peer findings; E23/E24 scoped gateway/browser checks | Correct restore/retention, independent review, long-lived service and integrated browser authority/error coverage remain. |
| M8 | E25–E30 scoped local models; E29 partial; E30 isolated browser smoke | Provider source coverage, independent acceptance and integrated actual-browser/accounting/quality evidence remain. |

Cross-cutting exit remains **not accepted**: no false Completed, no duplicate execution across recovery/retry, and no lost committed events at the declared durability boundary. E06/E07/E12 and E13–E30 support bounded pieces, not end-to-end proof. An uncertain outcome plus blocked retry is valid; exactly-once target execution is not promised. Open M7/M8 surfaces are not minimum review gates for unrelated bounded tasks.

## Current receipt reconciliation — 2026-12-22

Rows G01–G24, T01–T43 and I01–I14 above are the historical baseline **plus** this delta; their `pending` labels describe the older snapshot, not absence of all subsequent implementation. Consult [E13–E30](kz31-evidence.md#post-baseline-receipts-e13e30) and the linked task receipts before any disposition. Implementation owners and exact scenario wording remain in [COVERAGE](../../tasks/COVERAGE.md); additional local evidence does not transfer ownership or close a GAP. This is a document-level reconciliation of task receipts, **not** an execution of their tests on the current integrated checkout.

| Related coverage | New bounded evidence | Unproven acceptance boundary |
| --- | --- | --- |
| G05,G10,G16,G21; T05,T25,T26,T32,T34,T35; I03,I04,I09,I10,I13; M3 | E13 policy/stop fence and E14 resource/first-dispatch gates; E16 bounded OMP send | Live Core revocation and old-worker disposition across reconnect/restart; no general exactly-once claim. |
| G03,G06,G19,G23; T03,T06,T07,T10,T11,T17,T24; I01,I03–I05; M4a/M4b/M7 | E15 local recovery `c2`, E19 explicit per-provider blocked outcome, E22 backup/restore candidate | Actual crash/power durability, native provider resume, restore integrity/reconciliation; E22 Peer requested changes, not accepted. |
| G04,G07,G13,G15,G20,G24; T15,T22,T38; I02,I06; M5 | E16 scoped live owned OMP delivery, E17 Claude static candidate, E18 Codex registration/ack still blocked | Native Claude/Codex verification; provider-wide binding and unattended dispatch. Do not convert OMP delivery into Claude acceptance. |
| G08,G09,G10,G11,G12,G14,G16,G17,G18,G19,G21; T12,T18,T20,T21,T27–T36; I06–I14; M6 | E20 room and E21 workflow/review/retry local checks | Cross-provider handover, real review/approval and integrated acceptance remain separate. |
| G02,G12,G22,G23; T24,T33,T37; I05,I06,I12; M7 | E22 restore, E23 authenticated gateway, E24 isolated browser dashboard | E22 review blockers; service/browser integrated operating proof, provider source coverage and independent acceptance pending. |
| G14,G20,G24; T37,T39–T43; I06,I11,I14; M8 | E25–E30 accounting, time/health, quality, tools, audit and dashboard local checks | Source-backed completeness and causal attribution unknown; E29 partial; E25–E30 independent acceptance not established in receipts. |

Coverage rows above are navigation, not an assertion that every listed T was exercised: task receipts distinguish covered local cases from residual scenarios. Any source/owner, grant, App/Core/provider version or binding, journal/migration/restore, send/policy, bridge, projection, review obligation or browser change invalidates its corresponding receipt and affected callers. Re-run scoped checks on the **actual combined candidate** before upgrading a row; isolated browser smoke and historical PASS do not carry over automatically.
