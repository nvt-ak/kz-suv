const $ = (id) => document.getElementById(id);
const escape = (value) =>
  String(value ?? "unknown").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const text = (value) =>
  value === null || value === undefined || value === ""
    ? "unknown"
    : escape(value);
const row = (title, value, hint = "") =>
  `<div class="row"><div><strong>${text(title)}</strong>${hint ? `<small>${text(hint)}</small>` : ""}</div><span>${text(value)}</span></div>`;
const empty = (message) => `<div class="empty">${escape(message)}</div>`;
const table = (headers, rows) =>
  rows.length
    ? `<div class="card table-scroll"><table><thead><tr>${headers.map((x) => `<th>${escape(x)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`
    : empty(
        "No recorded entries in this projection. Coverage is not proof of absence.",
      );
let snapshot,
  selectedTask,
  view = "overview",
  csrf,
  timer;
const available = (key) =>
  Array.isArray(snapshot?.[key]) ? snapshot[key] : [];
const detail = (key) =>
  Array.isArray(snapshot?.details?.[key]) ? snapshot.details[key] : [];
const badge = (label) => `<span class="chip">${text(label)}</span>`;
function renderOverview() {
  const tasks = available("tasks"),
    rooms = available("rooms"),
    decisions = available("decisions");
  const blocked = tasks.filter((t) => t.state === "blocked");
  const pending = decisions.filter(
    (d) =>
      !d.revoked_at &&
      !d.approval_actor &&
      Date.parse(d.expires_at) > Date.now(),
  );
  const usage = snapshot.usage;
  const counters = usage?.total?.counters || {};
  const numbers = Object.entries(counters).map(([key, value]) =>
    row(key, value === null ? "unknown" : value),
  );
  const costs = Object.entries(usage?.total?.billed || {}).map(
    ([currency, value]) => row(`Billed ${currency}`, `${value} micros`),
  );
  const estimates = Object.entries(usage?.total?.estimate || {}).map(
    ([currency, value]) => row(`Estimate ${currency}`, `${value} micros`),
  );
  const usagePanel = usage?.total?.samples
    ? `<article class="card full"><h2>Usage / cost · partial</h2><p class="muted">${text(usage.sourceRecords)} retained source records · coverage ${text(usage.total.coverage)}. Provider bridge ingestion is not established; totals are not exact invoices.</p>${numbers.join("")}${costs.join("")}${estimates.join("")}${row("Unallocated samples", usage.shared?.samples ? usage.shared.samples : "unknown")}${row("Gaps", usage.total.gaps?.join(", ") || "none recorded; completeness unverified")}</article>`
    : `<article class="card full"><h2>Usage / cost unavailable</h2><p class="muted">No normalized provider observations. Legacy source records, if any, are not projected as zero usage.</p></article>`;
  return `<div class="grid"><article class="card"><span class="label">Tracked tasks</span><div class="metric">${tasks.length}</div><span class="muted">Visible, capped projection</span></article><article class="card"><span class="label">Registered rooms</span><div class="metric">${rooms.length}</div><span class="muted">Not a pane layout</span></article><article class="card"><span class="label">Blocked tasks</span><div class="metric ${blocked.length ? "warning" : ""}">${blocked.length}</div><span class="muted">Only recorded state</span></article><article class="card wide"><h2>Attention queue</h2>${blocked.map((t) => row(t.id, t.state, `Brief ${t.brief_revision || "unknown"}`)).join("") || empty("No blocked task recorded in the visible projection.")}${row("Pending policy approvals", pending.length, "Not an authorization to approve or dispatch")}</article><article class="card"><h2>Evidence health</h2>${row("Freshness", snapshot.coverage?.freshness)}${row("Topology", snapshot.coverage?.topology)}${row("Journal", snapshot.coverage?.events)}${row("Observation gaps", detail("gaps").length)}${snapshot.coverage?.truncated ? row("Projection", "truncated") : ""}</article>${usagePanel}<article class="card full"><h2>Not yet available</h2><p class="muted">Quality and audit projections are unavailable. No zero-valued estimates are shown.</p></article></div>`;
}
function renderTasks() {
  const tasks = available("tasks");
  if (!tasks.length) return empty("No task records in this snapshot.");
  if (!tasks.some((t) => t.id === selectedTask)) selectedTask = tasks[0].id;
  const task = tasks.find((t) => t.id === selectedTask),
    contracts = detail("contracts").filter(
      (c) => c.task_id === selectedTask && c.contract,
    );
  const contract =
    contracts.find((c) => c.revision === task.brief_revision)?.contract ||
    contracts[0]?.contract;
  const rooms = available("rooms").filter((r) => r.task_id === selectedTask);
  const usage = snapshot.usage?.tasks?.[selectedTask];
  const usagePanel = usage
    ? `<article class="card full"><h2>Attributed usage · partial</h2>${Object.entries(
        usage.counters,
      )
        .map(([field, value]) => row(field, value === null ? "unknown" : value))
        .join(
          "",
        )}${row("Coverage", usage.coverage)}${row("Gaps", usage.gaps.join(", ") || "completeness unverified")}</article>`
    : `<article class="card full"><h2>Attributed usage</h2>${empty("No evidence-backed attribution for this task. Shared usage is not allocated equally.")}</article>`;
  const dependencies = detail("dependencies").filter(
    (d) => d.task_id === selectedTask,
  );
  const progress = detail("progress").filter((p) => p.task_id === selectedTask);
  const acceptance = detail("acceptance").filter(
    (a) => a.task_id === selectedTask,
  );
  const options = tasks
    .map(
      (t) =>
        `<option value="${escape(t.id)}" ${t.id === selectedTask ? "selected" : ""}>${escape(t.id)}</option>`,
    )
    .join("");
  return `<label class="label" for="task-picker">Selected task</label><p><select id="task-picker">${options}</select></p><div class="grid"><article class="card wide"><h2>Intent &amp; brief</h2>${row("Objective", contract?.objective)}${row("Scope", contract?.scope)}${row("Constraints", contract?.constraints)}${row("Acceptance criteria", contract?.acceptance)}${row("Completion", contract?.completion)}${row("Current revision", task.brief_revision)}${row("Accepting lead", task.accepting_lead)}${row("State", task.state)}</article><article class="card"><h2>Assignments &amp; dependencies</h2>${rooms.map((r) => row(r.id, r.lifecycle, `Coordinator: ${r.coordinator_id || "unknown"}`)).join("") || empty("No room projection.")}${dependencies.map((d) => row("Depends on", d.depends_on)).join("")}${detail(
    "members",
  )
    .filter((m) => rooms.some((r) => r.id === m.room_id))
    .map((m) =>
      row(m.actual_identity, m.role, m.detached_at ? "detached" : "attached"),
    )
    .join(
      "",
    )}</article><article class="card full"><h2>Declared artifacts</h2>${Array.isArray(contract?.artifacts) && contract.artifacts.length ? contract.artifacts.map((a) => row(a, "declared · not verified here")).join("") : empty("No declared artifact in the available contract.")}</article><article class="card wide"><h2>Timeline &amp; acceptance</h2>${
    [
      ...progress.map((p) => ({
        at: p.created_at,
        kind: `Progress · ${p.state}`,
        evidence: p.evidence,
      })),
      ...acceptance.map((a) => ({
        at: a.created_at,
        kind: `${a.stage} · ${a.invalidated ? "invalidated" : "recorded"}`,
        evidence: `${a.actor} / ${a.candidate}: ${a.evidence}`,
      })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((e) => row(e.kind, e.at, e.evidence))
      .join("") || empty("No recorded progress or acceptance.")
  }</article>${usagePanel}<article class="card"><h2>Provenance coverage</h2><p class="muted">Tools &amp; instruction provenance projection unavailable. Do not infer no tools or rules were used.</p><p class="muted">Output metadata and artifact verification are not exposed as a complete task read model.</p></article></div>`;
}
function renderTopology() {
  const panes = available("topology"),
    links = detail("links"),
    gaps = detail("gaps");
  const rows = panes.map((p) => {
    const active = links.filter((l) => l.pane_id === p.id && !l.valid_until);
    return `<tr><td><code>${text(p.workspace_id)}</code></td><td><code>${text(p.tab_id)}</code></td><td><code>${text(p.external_id)}</code><br><span class="muted">${text(p.kind)}</span></td><td>${active.length ? active.map((l) => `<div>${text(l.terminal_session_id)} / ${text(l.provider)} / ${text(l.execution_state)}</div>`).join("") : badge("unmapped / unknown")}</td></tr>`;
  });
  const orphans = links.filter(
    (l) => !l.valid_until && !panes.some((p) => p.id === l.pane_id),
  );
  return `<p class="muted">Recorded mapping only. No live connectivity guarantee; absent or stale mappings cannot establish an offline terminal.</p>${table(["Workspace", "Tab", "Pane", "Terminal / provider / execution"], rows)}<h2 class="section-title">Orphan / unrepresented mappings</h2>${orphans.map((l) => row(l.terminal_session_id, l.pane_id, l.valid_from)).join("") || empty("No orphan in the visible mapping projection; completeness unknown.")}<h2 class="section-title">Observation gaps</h2>${gaps.map((g) => `<div class="card row"><div><strong>${text(g.cause)}</strong><small>${text(g.core_instance_id)} · ${text(g.started_at)}</small></div>${badge(g.ended_at ? "ended / reconciliation unknown" : "open / unknown")}</div>`).join("") || empty("No gap recorded in the visible projection; freshness remains unknown.")}`;
}
function renderDecisions() {
  const decisions = available("decisions");
  return `<p class="muted">Read-only policy records. An authenticated operator session does not grant Human authority. Gate status requires current policy evaluation; no action can be executed here.</p>${table(
    [
      "Action / target",
      "Scope / candidate",
      "Decision actor",
      "Validity / gate",
    ],
    decisions.map((d) => {
      const expired = Date.parse(d.expires_at) <= Date.now();
      const approvalExpired =
        d.approval_expires_at &&
        Date.parse(d.approval_expires_at) <= Date.now();
      const state = d.revoked_at
        ? "revoked"
        : expired
          ? "expired"
          : !d.approval_actor
            ? "approval pending / gate unknown"
            : approvalExpired
              ? "approval expired"
              : "recorded / gate unknown";
      return `<tr><td><strong>${text(d.action)}</strong><br><code>${text(d.resource)}</code></td><td>${text(d.task_id)}<br><span class="muted">${text(d.candidate)} · ${text(d.revision)} · plan ${text(d.plan_revision)} · task ${text(d.task_revision)}</span></td><td>${text(d.issuer)}<br><span class="muted">Approval: ${text(d.approval_actor)}</span></td><td>${badge(state)}<br><small>Grant until ${text(d.expires_at)}<br>Approval until ${text(d.approval_expires_at)}</small></td></tr>`;
    }),
  )}`;
}
function render() {
  if (!snapshot) return;
  $("cursor").textContent = `Journal cursor ${snapshot.cursor}`;
  $("freshness").textContent =
    `Freshness ${snapshot.coverage?.freshness || "unknown"}`;
  $("coverage").textContent =
    `Topology ${snapshot.coverage?.topology || "unknown"}${snapshot.coverage?.truncated ? " · projection truncated" : ""}`;
  $("content").innerHTML = {
    overview: renderOverview,
    tasks: renderTasks,
    topology: renderTopology,
    decisions: renderDecisions,
  }[view]();
  $("task-picker")?.addEventListener("change", (e) => {
    selectedTask = e.target.value;
    render();
  });
}
async function refresh() {
  try {
    const response = await fetch("/v1/snapshot", { cache: "no-store" });
    if (response.status === 401) {
      disconnect();
      return;
    }
    if (!response.ok) throw Error("Snapshot unavailable");
    snapshot = await response.json();
    $("connection").textContent = "Connected · freshness unknown";
    render();
  } catch {
    $("connection").textContent = "Disconnected · snapshot stale";
    $("freshness").textContent = "Freshness stale / unknown";
  }
}
function disconnect() {
  clearInterval(timer);
  timer = undefined;
  csrf = undefined;
  snapshot = undefined;
  $("workspace").hidden = true;
  $("login").hidden = false;
  $("connection").textContent = "Not connected";
}
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-error").textContent = "";
  try {
    const token = $("token").value;
    const response = await fetch("/v1/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: "{}",
    });
    $("token").value = "";
    if (!response.ok) throw Error("Credential rejected or gateway unavailable");
    csrf = (await response.json()).csrf;
    $("login").hidden = true;
    $("workspace").hidden = false;
    await refresh();
    if (!timer) timer = setInterval(refresh, 10000);
  } catch (error) {
    $("login-error").textContent = error.message;
  }
});
$("logout").addEventListener("click", async () => {
  try {
    await fetch("/v1/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": csrf },
    });
  } finally {
    disconnect();
  }
});
document.querySelectorAll("nav button").forEach((button) =>
  button.addEventListener("click", () => {
    document
      .querySelector("nav [aria-current]")
      ?.removeAttribute("aria-current");
    button.setAttribute("aria-current", "page");
    view = button.dataset.view;
    render();
  }),
);
