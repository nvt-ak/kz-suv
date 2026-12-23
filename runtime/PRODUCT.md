<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Local operators inspecting task state and supporting evidence in a read-only operations console.

## Product Purpose

kz-suv exposes observed daemon and task state so operators can understand what is known, what is missing, and where work is blocked without treating the dashboard as authority to dispatch work.

## Positioning

Observed state is distinguished from assumed authority; missing evidence and incomplete coverage remain visible.

## Operating Context

An authenticated local browser session reads a periodically refreshed snapshot from the daemon. Operators switch between mission-control views and inspect individual tasks, assignments, dependencies, and evidence.

## Capabilities and Constraints

- Existing web dashboard is read-only; authentication does not grant Human approval.
- No room layout changes or command dispatch from the dashboard.
- Snapshot refreshes every 10 seconds; unknown values must not be invented.
- Task detail follows the supplied `docs/task-detail.html` reference and uses real snapshot data.

## Brand Commitments

The incumbent kz-suv mission-control UI and the supplied task-detail reference establish the visual identity and tone for this extension.

## Evidence on Hand

- `docs/task-detail.html`: task-detail layout and copy reference.
- `src/web/dashboard.html`, `dashboard.css`, `dashboard.js`: incumbent runnable operations UI.
- `src/web/gateway.ts`: local web gateway and snapshot API.

## Product Principles

- Keep observed state separate from inferred or authorized state.
- Make absent evidence legible instead of replacing it with plausible data.
- Preserve read-only access and familiar mission-control navigation.
- Support quick scanning and drill-down without losing task context.
