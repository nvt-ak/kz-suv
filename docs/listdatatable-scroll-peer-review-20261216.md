# Independent Peer Review — ListDataTable horizontal scrolling

## Header

- **Actual cwd:** `/Users/nvt/Documents/Workspace/Kaopiz/jwcsr/jwcsr-admin` (requested identity command was attempted, but the shell tool required unavailable approval; source candidate path is the explicitly supplied checkout).
- **Selected model/effort:** `kz/room-reviewer`, high.
- **Candidate:** clean target checkout at HEAD `46458c663d9a244d25923b4de1e32cec80a030c2`; reported `ListDataTable.tsx` SHA-256 `29eb660de30a228446bf32207c1e45f007738d5519031d3283e1430be7c3f0cd`.
- **Scope:** independent, read-only review of the two reported interactions: native horizontal scrollbar dragging and Shift+mouse-wheel horizontal scrolling. No runtime, tests, services, product edits, or reliance on the primary report.

## Verdict

The diagnosis is **substantially supported for both interactions**, but the strongest source-proven cause is not an established infinite feedback loop. The component introduces a second horizontal scroll container and synchronizes it bidirectionally with PrimeReact's native `.p-datatable-wrapper`; each direction performs a programmatic `scrollLeft` assignment when values differ. That creates a credible source-level mechanism for drag jitter and Shift+wheel jitter, especially under browser event coalescing or delayed reverse scroll events. Equality guards make an unbounded synchronous loop unlikely.

The global capture scroll listener and per-table geometry scans are real additional risk, primarily for frame-time/layout pressure; source alone cannot prove that they are the observed visual jitter's direct cause. The primary diagnosis should therefore be stated as: **dual-scroll synchronization is the leading deterministic cause candidate; global geometry work is a contributing performance risk; browser timing and actual frame causality remain unmeasured.**

## Source-backed observations

1. `src/components/list/ListDataTable.tsx:332-333` holds every mounted table wrapper in the module-level `managedScrollWrappers` map. Each mounted table registers one wrapper and callback in the effect at approximately lines 423-431; cleanup deletes it at approximately lines 447-451. Multiple tables therefore share one management registry.

2. `src/components/list/ListDataTable.tsx:397-420` makes each registered callback scan **all** registered wrappers via `Array.from(managedScrollWrappers.keys()).flatMap(...)`, and calls `getStickyGeometry` for each candidate. Geometry reads include `scrollWidth`, `clientWidth`, `getBoundingClientRect`, ancestor `getComputedStyle`, ancestor `getBoundingClientRect`, and client offsets (`:334-376`). This is synchronous layout/geometry work and is repeated once per registered callback, not once globally.

3. `src/components/list/ListDataTable.tsx:431-432` installs a native `scroll` listener on each Prime wrapper. The listener `sync` at approximately `:433-437` copies `wrapper.scrollLeft` into the sticky proxy whenever they differ. This is the native-scrollbar-to-proxy direction and covers a user dragging the Prime table's scrollbar as well as Shift+wheel scrolling the native wrapper.

4. `src/components/list/ListDataTable.tsx:463-478` handles proxy scrolling in React's `onScroll`. It copies proxy `scrollLeft` back to the native wrapper whenever values differ. This is the proxy-to-native direction and is active while the user drags the sticky scrollbar. Since both containers can emit scroll events and either side can cause the other side's scroll position to change, ownership is not explicit.

5. `src/components/list/ListDataTable.tsx:444-445` adds `window.addEventListener('scroll', updateAll, true)` for every mounted table. A captured window scroll event consequently invokes every registered callback; each callback scans all wrappers again. This is deterministic multiplicity, although it is not itself evidence that a horizontal scroll event bubbles to this listener in every browser path.

6. `src/components/list/ListDataTable.tsx:438-442` also observes each wrapper, its table, and every ancestor with `ResizeObserver`, and registers a window resize listener. Those callbacks call the same all-wrapper update path. `setMetrics` is guarded against equal geometry (`:411-418`), so geometry state does not necessarily re-render on every callback, but the reads and candidate selection still occur.

7. `src/components/list/ListDataTable.tsx:485-488` renders the proxy only when `metrics` exists. The proxy is `position: fixed`, `overflow-x: scroll`, and has a synthetic child sized to the calculated `scrollWidth` (`:641-657` in the rendered component); `src/index.css:444-467` gives it a fixed 44px control and explicit scrollbar styling. This confirms that the product deliberately adds a second scrollbar rather than merely styling Prime's native one.

8. `src/components/list/ListDataTable.tsx:334-376` can suppress the proxy based on clipping and overlapping candidate geometry. `:397-420` greedily selects non-overlapping winners, so multiple tables can change which proxy exists as geometry changes. This is relevant to multiple-table layouts but does not by itself explain a single-table jitter.

9. Existing tests in `src/components/list/ListDataTable.test.tsx:450-550` verify proxy visibility and one-step synchronization in each direction: proxy scroll to `200` expects wrapper `200`, and wrapper scroll to `300` expects proxy `300`. They do not assert event ordering, repeated reciprocal events, frame budget, Shift+wheel, drag continuity, or multi-table contention. Thus they validate wiring, not absence of jitter.

10. PrimeReact's installed DataTable CSS/source identifies `.p-datatable-wrapper` as the scrollable element (`node_modules/primereact/datatable/datatable.esm.js`, style definition around line 258 and pass-through class around line 284). The wrapper used by this component is therefore the expected Prime native scroll container, not an invented selector.

## Interaction-specific assessment

### A. Dragging the horizontal scrollbar

**Diagnosis: supported, medium-high confidence as a mechanism.** A drag on the sticky proxy produces a native `scroll` event on the proxy, then React `handleStickyScroll` assigns the native wrapper's `scrollLeft` (`ListDataTable.tsx:463-478`). The native wrapper's resulting scroll event can then run `sync` and assign the proxy position (`:431-437`). The equality checks prevent assignments when positions already match, but they do not establish a single event owner or suppress stale/late reverse events. If browser dispatch, rounding, or event timing exposes an intermediate value, the two controls can visibly correct one another during the drag. This is sufficient to call bidirectional synchronization a credible root cause candidate.

**What is proven:** two independently scrollable elements, reciprocal assignment paths, and no lock/ownership token.

**What is not proven:** that a specific browser emits a late reverse event that visibly moves the thumb backward, or that this alone accounts for all observed jitter. The test environment has no timing/frame evidence.

### B. Shift+mouse wheel

**Diagnosis: supported, but lower-to-medium confidence for the exact visual symptom.** Shift+wheel normally changes the native `.p-datatable-wrapper` horizontal `scrollLeft`; the wrapper listener then writes that value into the fixed proxy. The same reciprocal path remains available if the proxy emits a scroll event or if browser event ordering exposes a stale proxy value. In addition, wheel-driven updates occur during a high-frequency input stream, making synchronous geometry work and cross-container synchronization more likely to consume frame time. The source proves the path and overhead risk, not that Shift+wheel necessarily targets the proxy or produces a reverse correction in every browser.

**Important distinction:** there is no explicit `wheel` handler in the component. The Shift+wheel claim is therefore an indirect native-scroll path, not a custom wheel algorithm. Any diagnosis saying a wheel handler itself loops is refuted by source.

## Counterevidence and alternatives

- Equality checks exist on both synchronization paths (`ListDataTable.tsx:434-435` and `:473-477`), so this should not be described as a confirmed infinite loop. A stable value produces no assignment.
- `setMetrics` compares all metric fields before updating (`:413-418`), reducing React render churn when geometry is unchanged. React state churn is a risk only when geometry changes, not on every ordinary scroll event.
- The global capture listener is registered for `scroll`, while native scrolling generally dispatches a scroll event on the scrolling element and does not bubble like ordinary DOM events. Capture semantics and browser behavior mean its involvement in every horizontal scroll frame is a runtime question, not source certainty.
- The geometry callback reads layout and recomputes all candidates, but no profiler or frame trace was run. It is valid to report potential main-thread/frame pressure, not measured jank causality.
- PrimeReact's own DataTable wrapper is expected to scroll. The defect candidate is the added proxy and synchronization policy, not evidence that PrimeReact's native scrolling implementation is itself broken.
- Multiple mounted tables amplify geometry work and proxy winner calculations, but the reported single-table interaction can still be explained by reciprocal synchronization alone.

## Recommended minimal fix direction (not implemented)

Use one explicit synchronization owner per table: keep a small ref-based guard/transaction (or equivalent source-of-event token) so a user-originated scroll updates the other element, while the resulting programmatic event cannot immediately write back a stale position. Prefer coalescing geometry recomputation with `requestAnimationFrame` and one shared update pass for all wrappers, but only after preserving proxy visibility/overlap semantics. Do not add a wheel-specific workaround; Shift+wheel should use the same native-wrapper ownership path. Avoid changing PrimeReact's wrapper behavior or adding broad global listeners unless the measured layout requirement demands it.

## Verification cases for a future fix

1. Single overflowing table: drag proxy thumb continuously in both directions; assert monotonic target `scrollLeft` and no reverse corrections.
2. Single overflowing table: drag Prime/native horizontal scrollbar; assert proxy tracks without taking ownership back.
3. Single overflowing table: issue repeated Shift+wheel events over the table; assert native wrapper and proxy converge and no stale value wins.
4. Dispatch alternating proxy/native scroll events with intentionally delayed ordering; assert final and intermediate synchronization obey the latest user-owned source.
5. Mount two overlapping/adjacent overflowing tables and a loading/embedded table; assert only the intended proxy is visible and one table's scroll does not move another.
6. Scroll/resize/ResizeObserver churn while dragging; verify geometry updates do not recreate the proxy or reset `scrollLeft`.
7. Test at clipping boundaries, viewport bottom crossing, overlay-scrollbar and standard-scrollbar environments; source tests alone cannot cover browser paint/timing.

## Final independent verdict

**Refute only the overstatement, not the core diagnosis.** The source independently confirms reciprocal native/proxy scroll synchronization and expensive per-registration geometry scans. Those are credible and actionable explanations for both reported interactions, with the reciprocal path the leading cause candidate. It does not confirm an infinite loop, prove a browser-specific late-event race, or establish that the global capture listener is invoked on every horizontal-scroll frame. The primary report should separate those proven mechanisms from runtime inference and retain browser-level profiling as an open validation item.
