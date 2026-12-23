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
  const hasUsage = Boolean(usage?.total?.samples);
  const numbers = Object.entries(counters).map(([key, value]) =>
    row(key, value === null ? "unknown" : value),
  );
  const costs = Object.entries(usage?.total?.billed || {}).map(
    ([currency, value]) => row(`Billed ${currency}`, `${value} micros`),
  );
  const estimates = Object.entries(usage?.total?.estimate || {}).map(
    ([currency, value]) => row(`Estimate ${currency}`, `${value} micros`),
  );
  const accountabilityTasks = Object.entries(
    snapshot.accountability?.tasks || {},
  );
  const audits = snapshot.accountability?.audits || [];
  const qualityPanel =
    accountabilityTasks.length || audits.length
      ? `<article class="card full"><h2>Quality &amp; audit</h2>${row("Tasks with quality/provenance data", accountabilityTasks.length)}${row("Audit cases", audits.length)}<p class="muted">See the Quality &amp; audit tab for findings, decisions and tool assessments.</p></article>`
      : `<article class="card full"><h2>Not yet available</h2><p class="muted">Quality and audit projections are unavailable. No zero-valued estimates are shown.</p></article>`;
  const observations = available("observations");
  const observationPanel = observations.length
    ? observations.map((source) => `<article class="card full"><h2>Herdr · read-only observation</h2>${row("State", source.state)}${row("Reconciliation", source.observation?.reconciliation || "unknown")}${row("Terminal coverage", source.observation?.terminalHealth || "unknown")}${row("Topology coverage", source.observation?.topologyHealth || "unknown")}${row("Observed terminal records", source.observation?.terminals?.length ?? "unknown")}${row("Observed panes", source.observation?.panes?.length ?? "unknown")}${row("Refresh generation", source.observation?.generation ?? "unknown")}${row("Terminal generation", source.observation?.terminalGeneration ?? "unknown")}${row("Document generation", source.observation?.documentGeneration ?? "unknown")}${row("Issue", source.issue || "none recorded; health may still be degraded")}<p class="muted">Inventory only. Stale records are not current connectivity or authorized mappings. Provider usage collection and dispatch authorization are separate.</p></article>`).join("")
    : `<article class="card full"><h2>Herdr observation · unavailable</h2><p>No read-only Core source configured.</p></article>`;
  const usagePanel = observationPanel + (hasUsage
    ? `<article class="card full"><h2>Usage / cost · partial</h2><p class="muted">${text(usage.sourceRecords)} retained source records · coverage ${text(usage.total.coverage)}. OMP per-message samples are ingested when available; other providers and resumed-session dedup remain unverified. Totals are not exact invoices.</p>${numbers.join("")}${costs.join("")}${estimates.join("")}${row("Unallocated samples", usage.shared?.samples ? usage.shared.samples : "unknown")}${row("Gaps", usage.total.gaps?.join(", ") || "none recorded; completeness unverified")}</article>`
    : `<article class="card full"><h2>Usage / cost unavailable</h2><p class="muted">No normalized provider observations. Legacy source records, if any, are not projected as zero usage.</p>${usage?.total?.gaps?.length ? row("Gaps", usage.total.gaps.join(", ")) : ""}</article>`);
  return `<div class="grid"><article class="card"><span class="label">Tracked tasks</span><div class="metric">${tasks.length}</div><span class="muted">Visible, capped projection</span></article><article class="card"><span class="label">Registered rooms</span><div class="metric">${rooms.length}</div><span class="muted">Not a pane layout</span></article><article class="card"><span class="label">Blocked tasks</span><div class="metric ${blocked.length ? "warning" : ""}">${blocked.length}</div><span class="muted">Only recorded state</span></article><article class="card wide"><h2>Attention queue</h2>${blocked.map((t) => row(t.id, t.state, `Brief ${t.brief_revision || "unknown"}`)).join("") || empty("No blocked task recorded in the visible projection.")}${row("Pending policy approvals", pending.length, "Not an authorization to approve or dispatch")}</article><article class="card"><h2>Evidence health</h2>${row("Freshness", snapshot.coverage?.freshness)}${row("Topology", snapshot.coverage?.topology)}${row("Journal", snapshot.coverage?.events)}${row("Observation gaps", detail("gaps").length)}${snapshot.coverage?.truncated ? row("Projection", "truncated") : ""}</article>${usagePanel}${qualityPanel}</div>`;
}
function renderTasks() {
  const tasks = available("tasks");
  if (!tasks.length) return empty("No task records in this snapshot.");
  if (!tasks.some((t) => t.id === selectedTask)) selectedTask = tasks[0].id;
  const task = tasks.find((t) => t.id === selectedTask),
    contracts = detail("contracts").filter(
      (c) => c.task_id === selectedTask && c.contract,
    );
  const contract = contracts.find(
    (c) => c.revision === task.brief_revision,
  )?.contract;
  const intakeNotice = task.state === "intake"
    ? `<p class="muted">Unverified OMP input · awaiting scoped brief and authority. This task has no coordinator, dispatch grant or owned terminal.</p>`
    : "";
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
  return `<label class="label" for="task-picker">Selected task</label><p><select id="task-picker">${options}</select></p>${intakeNotice}<div class="grid"><article class="card wide"><h2>Intent &amp; brief</h2>${row("Objective", contract?.objective)}${row("Scope", contract?.scope)}${row("Constraints", contract?.constraints)}${row("Acceptance criteria", contract?.acceptance)}${row("Completion", contract?.completion)}${row("Current revision", task.brief_revision)}${row("Accepting lead", task.accepting_lead)}${row("State", task.state)}</article><article class="card"><h2>Assignments &amp; dependencies</h2>${rooms.map((r) => row(r.id, r.lifecycle, `Coordinator: ${r.coordinator_id || "unknown"}`)).join("") || empty("No room projection.")}${dependencies.map((d) => row("Depends on", d.depends_on)).join("")}${detail(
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
  }</article>${usagePanel}<article class="card full"><h2>Tools &amp; instruction provenance</h2>${renderProvenance(selectedTask)}</article></div>`;
}
const account = (task) => snapshot.accountability?.tasks?.[task];
const evidence = (record) => `${record.source || "source unknown"} · ${record.evidence || "evidence unknown"} · ${record.observed_at || record.observedAt || "time unknown"} · ${record.coverage || "coverage unknown"}`;
const list = (records, label, describe) => records?.length
  ? records.map((record) => row(describe(record), record.status || record.outcome || record.verdict || record.level || "recorded", evidence(record))).join("")
  : empty(`No ${label} retained; source completeness unknown.`);
function renderProvenance(task) {
  const p = account(task)?.provenance;
  if (!p) return empty("No task projection available; provenance unknown.");
  return `<p class="muted">Observed calls ${text(p.summary.observedCalls)} / denominator ${text(p.summary.denominator)} · attempts ${text(p.summary.observedAttempts)} · coverage ${text(p.summary.coverage)}. Provider-wide trace completeness not established; safety denials are not agent faults.</p><h3>Tool calls &amp; attempts</h3>${list(p.calls, "calls", (r) => `${r.tool} · ${r.operation} · ${r.subject}`)}${list(p.attempts, "attempts", (r) => `${r.call} · attempt ${r.attempt} · ${r.error || r.outcome}`)}<h3>Instruction sources / exposure / assessment</h3>${list(p.sources, "sources", (r) => `${r.instructionKind} · ${r.reference} · ${r.revision || r.hash} · ${r.scope}`)}${list(p.exposures, "exposures", (r) => `${r.instruction} · ${r.level}`)}${list(p.claims, "claims", (r) => `${r.instruction} · ${r.action}`)}${list(p.compliance, "compliance decisions", (r) => `${r.instruction} · ${r.obligation} · ${r.verdict}`)}${list(p.effectiveness, "effectiveness assessments", (r) => `${r.instruction} · ${r.verdict} · sample ${r.sampleSize}`)}<p class="muted">Availability, loading, claimed use and verified compliance are distinct. Correlation is not causation.</p>`;
}
const pick = (id, values, all = "All") => `<label class="label" for="${id}">${id.replace("filter-", "")}</label> <select id="${id}"><option value="">${all}</option>${values.map((v) => `<option value="${escape(v)}" ${filters[id] === v ? "selected" : ""}>${escape(v)}</option>`).join("")}</select>`;
const filters = {};
const unique = (rows, key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();
function renderUsage() {
  const samples = snapshot.accountability?.usageSamples || [];
  const keys = ["task", "execution", "provider", "model"];
  const controls = keys.map((key) => pick(`filter-${key}`, unique(samples, key))).join(" ");
  const filtered = samples.filter((r) => keys.every((key) => !filters[`filter-${key}`] || r[key] === filters[`filter-${key}`]));
  const tasks = Object.entries(snapshot.accountability?.tasks || {}).filter(([id]) => !filters["filter-task"] || id === filters["filter-task"]);
  const usage = snapshot.usage;
  const totals = usage?.total;
  const filterActive = keys.some((key) => filters[`filter-${key}`]);
  const filteredCost = filtered.reduce(
    (acc, r) => {
      if (r.cost) {
        const bucket = r.cost.kind === "billed" ? acc.billed : r.cost.kind === "estimate" ? acc.estimate : null;
        if (bucket) bucket[r.cost.currency] = (bucket[r.cost.currency] || 0) + r.cost.amountMicros;
      }
      return acc;
    },
    { billed: {}, estimate: {} },
  );
  const filteredPanel = filterActive
    ? `<article class="card wide"><h2>Filtered selection · ${filtered.length} of ${samples.length} samples</h2><p class="muted">Token counters are not exposed per sample; only per-sample cost can be summed here.</p>${Object.entries(filteredCost.billed).map(([k, v]) => row(`Billed ${k}`, `${v} micros`)).join("") || ""}${Object.entries(filteredCost.estimate).map(([k, v]) => row(`Estimate ${k}`, `${v} micros`)).join("") || ""}${Object.keys(filteredCost.billed).length || Object.keys(filteredCost.estimate).length ? "" : empty("No costed sample in this selection.")}</article>`
    : "";
  return `<p class="muted">Retained records only · provider ingestion and complete source coverage not established. Null tokens differ from zero. Billed amounts and estimates are separate; neither implies invoice completeness.</p><div class="card">${controls}</div><div class="grid"><article class="card wide"><h2>Aggregate usage &amp; cost · all retained samples, filters below do not apply</h2>${totals?.samples ? `${row("Samples", totals.samples, totals.coverage)}${Object.entries(totals.counters).map(([k, v]) => row(k, v)).join("")}${Object.entries(totals.billed).map(([k,v]) => row(`Billed ${k}`, `${v} micros`)).join("")}${Object.entries(totals.estimate).map(([k,v]) => row(`Estimate ${k}`, `${v} micros`)).join("")}${row("Shared / unallocated", usage.shared?.samples ?? "unknown")}${row("Gaps", totals.gaps.join(", ") || "completeness unknown")}` : empty("Usage unavailable: no retained source sample; not zero.")}</article>${filteredPanel}<article class="card"><h2>Time &amp; health</h2>${tasks.map(([id, a]) => `<h3>${text(id)}</h3>${row("Elapsed", a.time.wallElapsedMs == null ? "unknown" : `${a.time.wallElapsedMs} ms`, a.time.coverage.join(", ") || "coverage unknown")}${row("Technical acceptance", a.time.timeToTechnicalAcceptMs == null ? "unknown" : `${a.time.timeToTechnicalAcceptMs} ms`)}${row("Human acceptance", a.time.timeToHumanAcceptMs == null ? "unknown" : `${a.time.timeToHumanAcceptMs} ms`)}${Object.entries(a.time.dimensionsMs).map(([k,v]) => row(k, v == null ? "unknown" : `${v} ms`)).join("")}${Object.entries(a.time.health).map(([k,v]) => row(k, v ? JSON.stringify(v.value) : "unknown", v ? `${v.source} · ${v.observedAt} · ${v.evidence}` : "no evidence")).join("")}`).join("") || empty("No selected task projection.")}</article></div><h2 class="section-title">Source samples · ${filtered.length} shown</h2><p class="muted">A sample with no cost has unknown model; no inference from provider or session. Projection capped: ${text(JSON.stringify(snapshot.accountability?.limits || {}))}</p>${table(["Task / execution", "Provider / session", "Model / cost", "Evidence / coverage"], filtered.map((r) => `<tr><td>${text(r.task)} / ${text(r.execution)}</td><td>${text(r.provider)} / ${text(r.nativeSession)}</td><td>${text(r.model)} / ${r.cost ? `${text(r.cost.kind)} ${text(r.cost.amountMicros)} ${text(r.cost.currency)} micros` : "unknown"}</td><td>${text(r.evidence)} · ${text(r.at)} · ${text(r.coverage)}</td></tr>`))}`;
}
function renderQuality() {
  const tasks = Object.entries(snapshot.accountability?.tasks || {});
  const audits = snapshot.accountability?.audits || [];
  const controls = pick("filter-task", tasks.map(([id]) => id));
  const selected = tasks.filter(([id]) => !filters["filter-task"] || id === filters["filter-task"]);
  return `<p class="muted">Findings are not rejection decisions; severity is ordinal, not a score. Empty evidence is unknown, never bug-free. Audit actions require later verification; pending is not success.</p><div class="card">${controls}</div>${selected.map(([id, a]) => `<article class="card"><h2>${text(id)} · quality ${text(a.quality.coverage)}</h2>${a.quality.findings.length || a.quality.decisions.length ? `${row("Confirmed incidents", a.quality.confirmedIncidents)}${row("Confirmed defects", a.quality.confirmedDefects)}${row("Rejection decisions", a.quality.rejectionDecisions)}${row("Severity distribution", JSON.stringify(a.quality.severity))}` : empty("No retained quality decisions; coverage unknown.")}<h3>Findings</h3>${list(a.quality.findings, "findings", (r) => `${r.kind} · ${r.incident} · ${r.requirement || "requirement unknown"}`)}<h3>Adjudication</h3>${list(a.quality.decisions, "decisions", (r) => `${r.kind} · ${r.subject} · ${r.severity || "severity unknown"} · ${r.actor}`)}<h3>Tool &amp; instruction assessments</h3>${list(a.provenance.compliance, "compliance assessments", (r) => `${r.instruction} · ${r.verdict}`)}${list(a.provenance.effectiveness, "effectiveness assessments", (r) => `${r.instruction} · ${r.verdict}`)}</article>`).join("") || empty("No selected task projection.")}<h2 class="section-title">Audit cases &amp; improvement effectiveness</h2>${audits.filter((a) => !filters["filter-task"] || a.taskId === filters["filter-task"]).map((a) => `<article class="card"><h3>${text(a.caseId)} · ${text(a.taskId)} · ${text(a.coverage)}</h3>${list(a.records, "audit records", (r) => `${r.kind} · ${r.phase || r.hypothesis || r.trigger || r.actionId || "record"}`)}<h3>Actions &amp; later verification</h3>${a.actions.map((r) => row(`${r.owner} · ${r.scope} · ${r.successCriterion}`, r.verification.status, `${r.evidence} · ${r.verification.evaluation || "evaluation pending"} · ${r.verification.cohort ? JSON.stringify(r.verification.cohort) : "cohort unknown"}`)).join("") || empty("No retained action; effectiveness unknown.")}<p class="muted">${text(a.limits)}</p></article>`).join("") || empty("No audit cases retained; source coverage unknown.")}`;
}
function renderTopology() {
  const panes = available("topology"),
    links = detail("links"),
    gaps = detail("gaps");
  const observed = available("observations").map((source) => {
    const state = source.observation;
    const records = state?.panes || [];
    const status = `${source.state || "unknown"} · terminal ${state?.terminalHealth || "unknown"} · document ${state?.topologyHealth || "unknown"} · reconciliation ${state?.reconciliation || "unknown"}`;
    const rows = records.slice(0, 256).map((pane) => `<tr><td><code>${text(pane.workspace)}</code></td><td><code>${text(pane.tab)}</code></td><td><code>${text(pane.id)}</code></td><td>${text(pane.content)} · ${text(pane.terminal)}</td></tr>`);
    return `<article class="card full"><h2>Herdr observed inventory · ${text(state?.machineId)}</h2><p class="muted">Read-only, partial source evidence; ${text(status)}. Core ${text(state?.coreId)} · document version ${text(state?.documentVersion)} · terminal sequence ${text(state?.terminalSequence)}. These panes are not workflow mappings or provider executions.</p>${table(["Workspace", "Tab", "Observed pane", "Content / terminal address"], rows)}${records.length > 256 ? `<p class="muted">Showing 256 of ${records.length} observed panes.</p>` : ""}${source.issue ? row("Source issue", source.issue) : ""}</article>`;
  }).join("") || empty("No Herdr observer configured; observed inventory unavailable.");
  const rows = panes.map((p) => {
    const active = links.filter((l) => l.pane_id === p.id && !l.valid_until);
    return `<tr><td><code>${text(p.workspace_id)}</code></td><td><code>${text(p.tab_id)}</code></td><td><code>${text(p.external_id)}</code><br><span class="muted">${text(p.kind)}</span></td><td>${active.length ? active.map((l) => `<div>${text(l.terminal_session_id)} / ${text(l.provider)} / ${text(l.execution_state)}</div>`).join("") : badge("unmapped / unknown")}</td></tr>`;
  });
  const orphans = links.filter(
    (l) => !l.valid_until && !panes.some((p) => p.id === l.pane_id),
  );
  return `<h2 class="section-title">Observed Core / App inventory</h2>${observed}<h2 class="section-title">Recorded workflow mappings</h2><p class="muted">Separate workflow records only. No live connectivity guarantee; absent or stale mappings cannot establish an offline terminal.</p>${table(["Workspace", "Tab", "Pane", "Terminal / provider / execution"], rows)}<h2 class="section-title">Orphan / unrepresented mappings</h2>${orphans.map((l) => row(l.terminal_session_id, l.pane_id, l.valid_from)).join("") || empty("No orphan in the visible mapping projection; completeness unknown.")}<h2 class="section-title">Observation gaps</h2>${gaps.map((g) => `<div class="card row"><div><strong>${text(g.cause)}</strong><small>${text(g.core_instance_id)} · ${text(g.started_at)}</small></div>${badge(g.ended_at ? "ended / reconciliation unknown" : "open / unknown")}</div>`).join("") || empty("No gap recorded in the visible projection; freshness remains unknown.")}`;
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
    `Recorded topology ${snapshot.coverage?.topology || "unknown"} · Herdr ${available("observations").map((source) => source.state).join(", ") || "unavailable"} · accounting ${snapshot.coverage?.usage || "unknown"} · quality/audit ${snapshot.coverage?.qualityAudit || "unknown"}${snapshot.coverage?.truncated ? " · projection truncated" : ""}`;
  $("content").innerHTML = {
    overview: renderOverview,
    tasks: renderTasks,
    usage: renderUsage,
    quality: renderQuality,
    topology: renderTopology,
    decisions: renderDecisions,
  }[view]();
  document.querySelectorAll('#content select[id^="filter-"]').forEach((select) => select.addEventListener("change", (e) => {
    filters[e.target.id] = e.target.value;
    render();
  }));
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
async function connect(response) {
  csrf = (await response.json()).csrf;
  $("login").hidden = true;
  $("workspace").hidden = false;
  clearInterval(timer);
  timer = undefined;
  await refresh();
  if (csrf && !timer) timer = setInterval(refresh, 10000);
}
async function restoreSession() {
  try {
    const response = await fetch("/v1/session", { cache: "no-store" });
    if (response.status === 401) return disconnect();
    if (!response.ok) throw Error("Gateway unavailable");
    await connect(response);
  } catch {
    $("connection").textContent = "Disconnected · retrying session";
    if (!timer) timer = setInterval(restoreSession, 10000);
  }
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
    await connect(response);
  } catch (error) {
    $("login-error").textContent = error.message;
  }
});
void restoreSession();
$("logout").addEventListener("click", async () => {
  try {
    const response = await fetch("/v1/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": csrf },
    });
    if (!response.ok && response.status !== 401)
      throw Error("Logout not confirmed");
    disconnect();
  } catch {
    $("connection").textContent = "Logout not confirmed · retry logout";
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
