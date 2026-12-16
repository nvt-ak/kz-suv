# ListDataTable horizontal-scroll investigation

## Human grant and scope — revision 1

Human request in current conversation: horizontal scrolling in `/Users/nvt/Documents/Workspace/Kaopiz/jwcsr/jwcsr-admin/` ListDataTable visibly jitters when dragging the horizontal scrollbar and when Shift+mouse wheel is used; investigate and comply with SLP delegation.

Interpretation: read-only diagnosis and independent review, not implementation. No product edits, commits, publication, dependency install, service startup/restart or shared browser manipulation. Human observation is accepted as fact; do not run the reported slow interaction just to reconfirm it. No recursive delegation. Main implementation fallback: stop. Main is accepting Lead and Supervisor; Human acceptance remains reserved.

Candidate: clean target checkout at HEAD `46458c663d9a244d25923b4de1e32cec80a030c2`; ListDataTable.tsx SHA-256 `29eb660de30a228446bf32207c1e45f007738d5519031d3283e1430be7c3f0cd`. No candidate modification authorized. Read-only workers may share this checkout; no task worktree needed. All documentation artifacts remain inside kz-suv.

Bounds: two read-only workers, maximum two concurrent; one investigation and one independent review cycle. Each owns only its named report below. No tests, benchmark, full suite, network actions or runtime launch; source evidence only. Escalate gaps, do not expand authority.

## Execution receipt / controlled bootstrap

Installed `herdr-app 0.1.21`; catalog verified `tab.new` supports explicit space/folder/argv/task/focus. Caller local `$HC_TERMINAL_ID=t1pk` matches space `sp63b61ed80e411fb00264837c38c976a0`, tab `tb003b7d23df25646b14bf319376ba6b50`, pane `pf5391539046bb894b4168d33f74d9842` in live ls. Leave Main and existing panes intact. Create each worker as a new visible tab in this exact space, focus false, explicit target cwd. Only herdr-app launches/control; no alternative orchestration route.

Provider discovery: installed omp 19.7.0 help supports `--model`, `--thinking`, `--print`, `--tools`; `omp models find room --json` exposes `kz/room-peer` and `kz/room-reviewer`, both reasoning-capable with high effort. Select Peer investigation `kz/room-peer` high; independent Peer review `kz/room-reviewer` high. Role labels are not acceptance; actual source-backed reports must demonstrate investigation and independent review capability.

Bootstrap trial: one task per owned new tab, exact cwd, first task reads this contract and writes only its report. Observable evidence: returned terminal/pane, worker-reported cwd/model/role plus substantive report. Stop dependent action on launch/cwd/route mismatch; do not retry blindly or adopt another pane. Read worker-authored report as task evidence; terminal/app status is not completion. Preserve worker panes/reports after completion. No supported machine-readable herdr-app terminal wait was found; no hc substitution allowed.

## Shared source context

Read target AGENTS.md, `.agents/rules/frontend-task-router.md`, package.json. Relevant source: `src/components/list/ListDataTable.tsx`, `src/components/list/ListDataTable.test.tsx`, `src/index.css`; trace imports/callers as needed. Respect target instructions; GitNexus only if available, no reindex/install or changes. Product editing/PLAN approval is out of scope. Do not inspect `.env`, secrets, user data or global settings.

Lead's preliminary hypothesis, not established conclusion: global capture scroll listener invokes all geometry callbacks, each recomputing all wrapper candidates, while native and sticky scrollbars synchronize bidirectionally without a designated scroll owner. Determine actual behavior and distinguish deterministic source findings from event-timing inference. Do not call this a confirmed infinite loop: equality checks exist. Assess potential late reverse scroll events and React layout/re-render overhead honestly.

## Peer investigator brief — read-only

Own `/Users/nvt/Documents/Workspace/kz-suv/docs/listdatatable-scroll-primary-20261216.md` only. Investigate scroll event flow, geometry/layout reads, registration multiplicity, synchronization timing, React state updates, relevant callers, PrimeReact and existing tests. Establish source-backed causes/risk for BOTH dragging scrollbar and Shift+wheel. Provide exact path:line evidence; identify alternatives and unknown browser/runtime factors. Propose minimal robust fix direction and verification cases without implementing it. No broad optimization, source changes or runtime execution. Read-only shell commands for identity/source navigation allowed; no tests. Report header: actual cwd, selected model/effort from launch, candidate identity, scope. Findings: observed facts vs hypotheses, affected consumers, existing tests and missing coverage, recommended checks, blockers. Final verdict and explicit limitations.

## Independent Peer reviewer brief — read-only

Own `/Users/nvt/Documents/Workspace/kz-suv/docs/listdatatable-scroll-review-20261216.md` only. Independently assess the same pinned source and Lead hypothesis. Do not merely repeat the investigator or rely on its report. Trace both input methods; validate/refute source-level risks, severity, geometry complexity, event scheduling, synchronization feedback, React state bailout behavior, existing test realism. Look for counterevidence/alternative causes including CSS/PrimeReact. Judge proposed fix direction: separate scroll position sync from geometry, avoid redundant global geometry, preserve clipping/multiple-table behavior, define safe ownership/order. No fixes or runtime execution. Report exact evidence, disagreements, confidence and missing browser evidence. Include independent verdict: accept source diagnosis / reject / needs more evidence, distinguishing diagnosis from confirmed runtime root cause. Header confirms actual cwd, model/effort and candidate.

## Execution observations

`herdr-app do tab.new` returned investigator tab `tb85a86e706bd9cf71a80d015411e2b655`, terminal `t1pw`, pane `pc91368c75ebab969f39790095449033b`; reviewer tab `tbab2825848b6ab18ffa7e687fa2d4c5af`, terminal `t1px`, pane `p93c5344075ea917a626994125fea74d7`. Both target cwd displays match jwcsr-admin, but views are blank. Live ls shows app/status null; read-only process inspection finds no matching worker omp processes. No report or acknowledgment was produced. These are created panes, NOT proven running agents. Screenshots preserved in this directory. Main focus restored through its explicit pane ID. `report_issue` recorded inconsistent launch observation.

Installed `herdr-app --skill` explicitly directs agent start/read/message/wait to hc, while this project's selected route forbids hc substitution. This is a material route conflict, not permission to bypass. No further blind launch retry. No independent review completed.

Lead source evidence: `ListDataTable.tsx:445` registers one capture scroll listener per mounted table. Each invokes `updateManagedScrollWrappers` (:375), which invokes every registered callback; each callback scans the whole Map (:396) and calls ancestor geometry/style reads (:334-356). With N mounted tables there are N global listeners, each doing N callbacks and each scanning N wrappers: geometry work can scale as O(N^3 * ancestor-depth), before arbitration costs. One table still does redundant geometry per horizontal scroll. Passive sync (:434-435) does not remove this computation. Source facts do not establish measured frame drops.

Bidirectional scroll writes at :434-435 and :470-477 have equality guards; no demonstrated infinite loop. Browser scheduling can interleave opposing scroll sources, but snapback needs runtime evidence. `setMetrics` returns previous object for unchanged metrics (:421-426), so claiming every event necessarily rerenders the whole table is incorrect. React state may nevertheless be called; actual commits not profiled.

Existing tests :453-510 use mocked layout and immediate fireEvent.scroll; they verify one-way position equality, not real drag/wheel scheduling, compositing or FPS. Clipping/multiple-proxy tests must be preserved in any later fix. LSP references found 108 references (including imports/tests, not 108 screens); shared consumers include MemberListTable, MemberPeriodicListTable, staff/dashboard/order components.

## Human steering and source-only conclusion — revision 2

Human response to route-conflict question: “Điều tra nguyên nhân trước” (investigate causes first). Continue read-only investigation; this does not authorize hc substitution, implementation, runtime resource use or waive independent review. Previous delegation/review remains blocked and is not technical acceptance.

### Event flow and high-confidence source defect

Both native wrapper and fixed proxy are document descendants. Window capture listener :445 receives their scroll events even though native scroll does not bubble. For wrapper scrolling, capture geometry work precedes target wrapper sync :434-435. Proxy drag invokes capture work, then React onScroll :656 writes wrapper scrollLeft :477; if wrapper position changes it also generates a scroll event, running capture work again and synchronizing back. Shift+wheel over wrapper generates wrapper scrolling and proxy mirroring, with the same redundant geometry path. Exact event coalescing and frame timing depend on browser and are not measured.

Per-table window capture registration plus per-callback full registry scan is a concrete redundant-work defect. Pure position synchronization needs no repeated viewport/ancestor geometry when horizontal scroll does not change that geometry. Current callbacks have no frame scheduler or event-target/axis filtering. Each callback allocates candidates, sorts and arbitrates, traverses ancestor styles/bounds, then calls setMetrics even when its equality bailout preserves identity. With N eligible wrappers and D ancestors, one event can do N^2(N+1) geometry evaluations from the nested registration/callback/candidate passes, with worst geometry traversal proportional to N^3 D; overlap arbitration has additional costs. This is structural count, NOT a measured benchmark. Hidden/non-overflowing wrappers may bail early.

Geometry reads may force synchronous style/layout only when dirty; do not claim every read forces reflow. No evidence of polling, infinite React render loop, network fetch per scroll, or custom Shift+wheel handler in ListDataTable. `passive: true` is applied to native sync, not a remedy for geometry cost. RAF alone would still leave registry duplication if added separately per table.

### Secondary risks and counterevidence

Two-way sync without explicit interaction ownership is a timing risk, not a confirmed feedback loop; both writes compare current positions. React same-state bailout exists; unconditional table rerender-per-event is not proven. Fixed proxy geometry state can change and rerender ListDataTable, which rebuilds columns/table props, but profiling is needed to attribute actual lag. CSS :444-471 gives fixed transparent proxy with 44px hit target and 18px scrollbar; source alone does not prove CSS is causing jitter. PrimeReact body/header frozen-column layout effects exist but are not inherently per-scroll handlers. No virtualScrollerOptions is provided; PrimeReact `isVirtualScrollerDisabled` :5916-5917 therefore disables virtualization. Larger mounted tables can increase layout/paint cost, but virtualization is not the first root-cause fix.

### Existing verification gaps and safe fix direction

Vitest uses jsdom (`vitest.config.ts`); ListDataTable tests mock geometry and dispatch individual scroll events. E2E merchandise-coupon :122-127 wheels horizontally then checks action header visibility; product remainder :196-216 assigns wrapper scrollLeft then checks frozen links. These do not cover real proxy dragging, Shift+wheel jitter, frame drops or event ownership. No tests were executed because this is investigation only, no source edits.

Recommended implementation, not applied: one shared global geometry dispatcher; gather each wrapper's geometry once per scheduled frame and arbitrate once; separate pure horizontal position sync from geometry invalidation, while retaining actual horizontal ancestor clipping changes, vertical ancestor/page scroll, resize, data/column changes, loading, scrollHeight and unmount ownership. Evaluate scroll source/guard timing with browser evidence before introducing a state machine. Preserve native-vs-proxy handoff, multi-table overlap arbitration, disjoint proxies, clipped scroll range, and frozen columns. Avoid blanket removal of window scroll observation and avoid stopPropagation/debounce hacks.

Runtime validation required before claiming fixed root cause: bounded actual-surface drag both directions, Shift+wheel on table and proxy, rapid direction changes and endpoints, native scrollbar visible/hidden handoff, multiple overlapping/disjoint tables and horizontally/vertically clipped ancestors. Correlate scroll event/geometry work, long tasks, React commits and position traces on the affected browser. No measured results currently available.

## State

Completed: source-only cause investigation under revised Human steering; SLP launch attempt and limitations recorded; final preliminary diagnosis prepared.
Verified: source event flow, registry multiplication, geometry scan, guarded sync, state bailout, PrimeReact virtualization condition, existing test scope, representative shared consumers, returned worker pane identities and lack of actual worker startup evidence.
Pending: actual Peer investigation and independent Peer review; runtime causal confirmation; any implementation plan/approval; technical acceptance beyond this preliminary source diagnosis.
Blocked: herdr-app-only lifecycle did not establish working workers; hc substitution was not granted. No further launch/control attempted. No product edits, commits, tests, runtime profiling or publication performed. Browser timing/FPS/root-cause causality remains unmeasured. No Human acceptance claimed.
