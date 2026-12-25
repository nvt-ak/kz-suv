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
function tokenBreakdown(counters) {
  const entries = Object.entries(counters || {}).filter(
    ([, value]) => typeof value === "number" && Number.isFinite(value) && value > 0,
  );
  const volume = entries.reduce((sum, [, value]) => sum + value, 0);
  if (volume <= 0) return "";
  let offset = 0;
  const segments = entries.map(([key, value], index) => {
    const width = (value / volume) * 1000;
    const segment = `<rect class="token-segment token-segment-${index % 5}" x="${offset}" y="0" width="${width}" height="12"><title>${text(key)}: ${text(value)}</title></rect>`;
    offset += width;
    return segment;
  }).join("");
  const summary = entries.map(([key, value]) => `${text(key)} ${text(value)}`).join(", ");
  return `<div class="token-volume"><span class="label">Token volume breakdown (${text(volume.toLocaleString("en-US"))} observed)</span><svg class="token-bar" viewBox="0 0 1000 12" preserveAspectRatio="none" role="img" aria-label="Token volume proportions: ${summary}">${segments}</svg><p class="note">Observed counters only; unknown values are excluded. Totals are not exact invoices.</p></div>`;
}
function renderOverview() {
  const tasks = available("tasks"), rooms = available("rooms");
  const blocked = tasks.filter((task) => task.state === "blocked");
  const pending = available("decisions").filter((decision) =>
    !decision.revoked_at && !decision.approval_actor &&
    Date.parse(decision.expires_at) > Date.now());
  const coverage = snapshot.coverage || {};
  const observations = available("observations");
  const usage = snapshot.usage;
  const total = usage?.total;
  const hasUsage = Boolean(total?.samples);
  const tone = (state) => ["healthy", "reconciled"].includes(state)
    ? "healthy" : ["unknown", "unavailable", undefined, null].includes(state)
      ? "unknown" : "partial";
  const pill = (state) => `<span class="pill ${tone(state)}">${text(state)}</span>`;
  const heading = (title, status = "") => `<header class="panel-heading"><h2>${escape(title)}</h2>${status}</header>`;
  const metric = (label, value, hint, target) => {
    const tag = target ? "button" : "article";
    return `<${tag} class="card kpi"${target ? ` type="button" data-open-view="${target}"` : ""}><span class="label">${label}</span><strong class="metric">${value}</strong><span class="hint">${hint}</span></${tag}>`;
  };
  const cell = (label, value) => `<div class="status-cell"><span>${label}</span><span class="${tone(value)}">${text(value)}</span></div>`;
  const signals = [
    ["Herdr", observations.length ? observations.every((source) => source.state === "healthy") ? "healthy" : observations[0].state : "unavailable"],
    ["Topology", coverage.topology], ["Usage", coverage.usage], ["Audit", coverage.qualityAudit],
  ];
  const observationPanel = observations.length ? observations.map((source) => {
    const observation = source.observation;
    return `<article class="card observation">${heading("Herdr · read-only observation", pill(source.state))}
      <div class="observation-status">${cell("State", source.state)}${cell("Reconciliation", observation?.reconciliation)}${cell("Terminal coverage", observation?.terminalHealth)}${cell("Topology coverage", observation?.topologyHealth)}</div>
      ${row("Observed terminal records", observation?.terminals?.length ?? "unknown")}${row("Observed panes", observation?.panes?.length ?? "unknown")}
      <div class="generation-grid">${[["Refresh gen", observation?.generation], ["Terminal gen", observation?.terminalGeneration], ["Document gen", observation?.documentGeneration]].map(([label, value]) => `<div class="generation"><span>${label}</span><strong>${text(value)}</strong></div>`).join("")}</div>
      <p class="note">Issue: ${text(source.issue || "none recorded; health may still be degraded")}</p>
      <p class="note">Inventory only. Stale records are not current connectivity or authorized mappings. Provider usage collection and dispatch authorization are separate.</p></article>`;
  }).join("") : `<article class="card observation">${heading("Herdr · read-only observation", pill("unavailable"))}<div class="inset-empty">No read-only Core source configured.</div><p class="note">Inventory is unavailable, not proof of absence.</p></article>`;
  const money = (label, amounts) => `<div class="cost-item"><span class="label">${label}</span>${Object.entries(amounts || {}).map(([currency, value]) => `<strong>${text((value / 1e6).toFixed(6))} <small>${text(currency)}</small></strong>`).join("") || `<strong class="unknown">unknown</strong>`}</div>`;
  const usagePanel = `<article class="card usage-card">${heading("Usage / cost", pill(hasUsage ? "partial" : "unavailable"))}${hasUsage ? `
    ${tokenBreakdown(total.counters)}<div class="token-grid">${Object.entries(total.counters || {}).map(([key, value]) => `<div class="token-cell"><span>${text(key)}</span><strong>${text(value)}</strong></div>`).join("")}</div>
    <div class="cost-grid">${money("Billed cost", total.billed)}${money("Estimated cost", total.estimate)}</div>
    <p class="note">${text(usage.sourceRecords)} retained source records · coverage ${text(total.coverage)}. OMP per-message samples are ingested when available; other providers and resumed-session dedup remain unverified. Totals are not exact invoices.</p>
    ${row("Unallocated samples", usage.shared?.samples ?? "unknown")}` : `<div class="inset-empty">No normalized provider observations. Legacy source records, if any, are not projected as zero usage.</div>`}
    ${total?.gaps?.length ? row("Gaps", total.gaps.join(", ")) : ""}</article>`;
  const qualityTasks = Object.values(snapshot.accountability?.tasks || {})
    .filter((task) => hasQualityAuditEvidence(task)).length;
  const audits = snapshot.accountability?.audits?.length || 0;
  const qualityPanel = `<article class="card quality-card">${heading("Quality & audit", pill(coverage.qualityAudit || "unknown"))}${qualityTasks || audits
    ? `${row("Tasks with quality/provenance data", qualityTasks)}${row("Audit cases", audits)}<button class="panel-link" type="button" data-open-view="quality">View findings, decisions &amp; tool provenance →</button>`
    : `<div class="inset-empty">No collected quality or audit findings. Absence of records is not a pass result.</div>`}</article>`;
  return `<div class="overview-grid">
    <section class="triage" aria-label="Task summary and attention">
      <div class="kpi-grid">${metric("Tracked tasks", tasks.length, "Visible, capped projection", "tasks")}${metric("Registered rooms", rooms.length, "Not a pane layout", "topology")}${metric("Blocked tasks", blocked.length, "Only recorded state")}</div>
      <article class="card attention">${heading("Attention queue", `<span class="signal ${blocked.length ? "partial" : "healthy"}">${blocked.length ? "Needs attention" : "No blockers"}</span>`)}
        ${blocked.length ? blocked.map((task) => row(task.id, task.state, `Brief ${task.brief_revision || "unknown"}`)).join("") : `<div class="inset-empty">No blocked task recorded in the visible projection.</div>`}
        ${row("Pending policy approvals", pending.length, "Not an authorization to approve or dispatch")}</article>
    </section>
    <article class="card evidence">${heading("Evidence health", `<span class="signal partial">Evidence-dependent</span>`)}
      <div class="signal-matrix"><div class="signal-summary"><span class="label">Signal availability</span><span class="note">Not proof of absence</span></div><div class="signal-grid">${signals.map(([label, state]) => `<div class="signal-item ${tone(state)}"><div class="signal-bar" role="img" aria-label="${label}: ${text(state)}"></div><span>${label}</span></div>`).join("")}</div></div>
      ${row("Freshness", coverage.freshness)}${row("Topology", coverage.topology)}${row("Journal", coverage.events)}${row("Observation gaps", detail("gaps").length)}${coverage.truncated ? row("Projection", "truncated") : ""}</article>
    ${observationPanel}<section class="insights" aria-label="Usage and quality">${usagePanel}${qualityPanel}</section>
  </div>`;
}
function renderTasks() {
  const tasks = available("tasks");
  if (!tasks.length) return empty("No task records in this snapshot.");
  if (!tasks.some((task) => task.id === selectedTask)) selectedTask = tasks[0].id;
  const task = tasks.find((item) => item.id === selectedTask);
  const contract = detail("contracts").find(
    (item) => item.task_id === selectedTask && item.revision === task.brief_revision,
  )?.contract;
  const rooms = available("rooms").filter((room) => room.task_id === selectedTask);
  const members = detail("members").filter((member) => rooms.some((room) => room.id === member.room_id));
  const dependencies = detail("dependencies").filter((item) => item.task_id === selectedTask);
  const progress = detail("progress").filter((item) => item.task_id === selectedTask);
  const acceptance = detail("acceptance").filter((item) => item.task_id === selectedTask);
  const usage = snapshot.usage?.tasks?.[selectedTask];
  const events = [
    ...progress.map((item) => ({ at: item.created_at, kind: `Progress · ${item.state}`, evidence: item.evidence })),
    ...acceptance.map((item) => ({
      at: item.created_at,
      kind: `${item.stage} · ${item.invalidated ? "invalidated" : "recorded"}`,
      evidence: `${item.actor} / ${item.candidate}: ${item.evidence}`,
    })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const field = (label, value, className = "") =>
    `<div class="task-field ${className}"><span class="label">${escape(label)}</span><div>${text(value)}</div></div>`;
  const source = contract?.source?.startsWith("omp-input:")
    ? `OMP input · terminal ${contract.source.endsWith(";terminal observed") ? "observed, not owned" : "not observed"}`
    : contract?.source;
  const options = tasks.map((item) =>
    `<option value="${escape(item.id)}" ${item.id === selectedTask ? "selected" : ""}>${escape(item.id)}</option>`,
  ).join("");
  const observedSession = progress.some(
    (item) => item.state === "observed_session",
  );
  const intakeNotice = task.state === "intake"
    ? observedSession
      ? `<p class="task-notice">Observed interactive OMP session · tool, usage and instruction evidence is recorded under this unverified intake task with partial coverage. No coordinator, dispatch grant, owned terminal, Human approval or acceptance is inferred.</p>`
      : `<p class="task-notice">Unverified OMP input · awaiting scoped brief and authority. This task has no coordinator, dispatch grant or owned terminal.</p>`
    : "";
  return `<div class="task-detail">
    <section class="task-context" aria-label="Selected task">
      <div class="task-picker"><label class="label" for="task-picker">Selected task</label><select id="task-picker">${options}</select></div>
      <div class="task-meta"><span class="pill ${task.state === "active" ? "healthy" : "partial"}">${text(task.state)}</span><span class="task-revision">Revision ${text(task.brief_revision)}</span></div>
    </section>
    ${intakeNotice}
    <div class="task-grid">
      <article class="card task-intent"><header class="task-card-heading"><h2>Intent &amp; brief</h2><span class="label">Current contract</span></header>
        ${(() => { const acks = snapshot.details?.acknowledgments?.filter((a) => a.task_id === task.id && a.revision === task.brief_revision) ?? []; return acks.length ? acks.map((a) => field("Assignment acknowledgment", `${a.actor} · ${a.evidence}`, "task-objective")).join("") : ""; })()}
        ${field("Objective", contract?.objective, "task-objective")}
        <div class="task-field-grid">${field("Scope", contract?.scope)}${field("Constraints", contract?.constraints)}${field("Acceptance criteria", contract?.acceptance)}${field("Completion", contract?.completion)}</div>
        <div class="task-facts">${row("Accepting lead", task.accepting_lead || "Not assigned")}${row("Author", contract?.author)}${row("Source", source)}</div>
      </article>
      <article class="card task-assignment"><header class="task-card-heading"><h2>Assignments &amp; dependencies</h2><span class="label">${rooms.length} room · ${members.length} agent${members.length === 1 ? "" : "s"}</span></header>
        <div class="task-list">${rooms.map((room) => `<div class="task-inset"><span class="label">Registered room</span>${row(room.id, room.lifecycle, `Coordinator: ${room.coordinator_id || "Not assigned"}`)}</div>`).join("") || empty("No room projection.")}
        ${members.map((member) => `<div class="task-inset"><span class="label">Assigned agent</span>${row(member.actual_identity, member.role, member.detached_at ? "detached" : "attached")}</div>`).join("") || `<p class="muted">No assigned agent recorded.</p>`}
        ${dependencies.map((item) => `<div class="task-inset"><span class="label">Depends on</span><div class="task-identifier">${text(item.depends_on)}</div></div>`).join("") || `<p class="muted">No dependencies recorded.</p>`}</div>
      </article>
      <article class="card task-artifacts"><header class="task-card-heading"><h2>Declared artifacts</h2><span class="label">${Array.isArray(contract?.artifacts) ? contract.artifacts.length : 0}</span></header>
        ${Array.isArray(contract?.artifacts) && contract.artifacts.length ? contract.artifacts.map((artifact) => row(artifact, "declared · not verified here")).join("") : empty("No declared artifact in the available contract.")}
      </article>
      <article class="card task-timeline"><header class="task-card-heading"><h2>Timeline &amp; acceptance</h2><span class="label">${events.length} recorded</span></header>
        ${events.length ? `<ol class="task-events">${events.map((event) => `<li><span class="task-event-dot" aria-hidden="true"></span><div><strong>${text(event.kind)}</strong><p>${text(event.evidence)}</p><time>${text(event.at)}</time></div></li>`).join("")}</ol>` : empty("No recorded progress or acceptance.")}
      </article>
      <article class="card task-usage"><header class="task-card-heading"><h2>Attributed usage${usage ? " · partial" : ""}</h2></header>
        ${usage ? `${Object.entries(usage.counters).map(([name, value]) => row(name, value === null ? "unknown" : value)).join("")}${["billed", "estimate"].flatMap((kind) => Object.entries(usage[kind]).map(([currency, micros]) => row(`${kind} cost`, `${(micros / 1e6).toFixed(6)} ${currency}`))).join("")}${row("Coverage", usage.coverage)}${row("Gaps", usage.gaps.join(", ") || "completeness unverified")}` : empty("No evidence-backed attribution for this task. Shared usage is not allocated equally.")}
      </article>
      <article class="card task-provenance"><header class="task-card-heading"><h2>Tools &amp; instruction provenance</h2></header>${renderProvenance(selectedTask)}</article>
    </div>
  </div>`;
}
const account = (task) => snapshot.accountability?.tasks?.[task];
const evidence = (record) => `${record.source || "source unknown"} · ${record.evidence || "evidence unknown"} · ${record.observed_at || record.observedAt || "time unknown"} · ${record.coverage || "coverage unknown"}`;
const list = (records, label, describe) => records?.length
  ? records.map((record) => row(describe(record), record.status || record.outcome || record.verdict || record.level || "recorded", evidence(record))).join("")
  : empty(`No ${label} retained; source completeness unknown.`);
const provenanceCollections = (p) => p ? [
  p.calls, p.attempts, p.sources, p.exposures, p.claims, p.compliance,
  p.effectiveness, p.interpretations,
] : [];
const hasProvenanceEvidence = (p) =>
  provenanceCollections(p).some((records) => Array.isArray(records) && records.length > 0);
const hasQualityAuditEvidence = (task) => {
  const quality = task?.quality || {};
  return Boolean(
    quality.observations?.length ||
    quality.findings?.length ||
    quality.decisions?.length ||
    hasProvenanceEvidence(task?.provenance),
  );
};
function provenanceSummary(p) {
  const observedInteractive = [p.calls, p.attempts, p.sources, p.exposures]
    .some((records) => records?.some((record) => record.source === "omp-observed-v1"));
  return `<p class="muted">Observed calls ${text(p.summary?.observedCalls)} / denominator ${text(p.summary?.denominator)} · attempts ${text(p.summary?.observedAttempts)} · coverage ${text(p.summary?.coverage)}. Provider-wide trace completeness not established; safety denials are not agent faults.${observedInteractive ? " Interactive-session evidence is partial observation, not proof of an authorized dispatch task." : ""}</p>`;
}
function renderProvenance(task) {
  const p = account(task)?.provenance;
  if (!p) return empty("No task projection available; provenance unknown.");
  const summary = provenanceSummary(p);
  if (!hasProvenanceEvidence(p))
    return `${summary}${empty("No tool calls, attempts, instruction sources or assessments retained; source completeness unknown.")}`;
  return `${summary}<h3>Tool calls &amp; attempts</h3>${list(p.calls, "calls", (r) => `${r.tool} · ${r.operation} · ${r.subject}`)}${list(p.attempts, "attempts", (r) => `${r.call} · attempt ${r.attempt} · ${r.error || r.outcome}`)}<h3>Instruction sources / exposure / assessment</h3>${list(p.sources, "sources", (r) => `${r.instructionKind} · ${r.reference} · ${r.revision || r.hash} · ${r.scope}`)}${list(p.exposures, "exposures", (r) => `${r.instruction} · ${r.level}`)}${list(p.claims, "claims", (r) => `${r.instruction} · ${r.action}`)}${list(p.compliance, "compliance decisions", (r) => `${r.obligation} · ${r.action} · ${r.decision} by ${r.assessor}: ${r.rationale}${r.precedenceEvidence ? ` · precedence: ${r.precedenceEvidence}` : ""} · ${r.instruction}`)}${list(p.effectiveness, "effectiveness assessments", (r) => `${r.instruction} · ${r.verdict} · sample ${r.sampleSize}`)}${list(p.interpretations, "interpretations", (r) => `${r.call} · ${r.verdict} · ${r.assessor}: ${r.rationale}`)}<p class="muted">Availability, loading, claimed use and verified compliance are distinct. Correlation is not causation.</p>`;
}
const pick = (id, values, all = "All") => `<label class="label" for="${id}">${id.replace("filter-", "")}</label> <select id="${id}"><option value="">${all}</option>${values.map((v) => `<option value="${escape(v)}" ${filters[id] === v ? "selected" : ""}>${escape(v)}</option>`).join("")}</select>`;
const filters = {};
const unique = (rows, key) => [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();
function renderUsage() {
  const samples = snapshot.accountability?.usageSamples || [];
  const facets = snapshot.accountability?.usageFacets || {};
  const keys = ["task", "execution", "provider", "model"];
  const optionsFor = (key) => Array.isArray(facets[key]) ? facets[key] : unique(samples, key);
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
  const controls = keys.map((key) => `<div class="usage-filter">${pick(`filter-${key}`, optionsFor(key))}</div>`).join("");
  const costItem = (kind, currency, micros) => `<div class="cost-item"><span class="label">${kind} · ${text(currency)}</span><strong>${text((micros / 1e6).toFixed(6))}</strong></div>`;
  const costItems = [
    ...Object.entries(totals?.billed || {}).map(([currency, micros]) => costItem("Billed", currency, micros)),
    ...Object.entries(totals?.estimate || {}).map(([currency, micros]) => costItem("Estimate", currency, micros)),
  ];
  const aggregate = totals?.samples
    ? `${row("Samples", totals.samples, `coverage ${totals.coverage}`)}${tokenBreakdown(totals.counters)}<div class="token-grid">${Object.entries(totals.counters).map(([key, value]) => `<div class="token-cell"><span>${text(key)}</span><strong>${text(value)}</strong></div>`).join("")}</div>${costItems.length ? `<div class="cost-grid">${costItems.join("")}</div>` : `<div class="inset-empty">No billed or estimated cost retained in this aggregate. Absent cost is not zero cost.</div>`}${row("Shared / unallocated samples", usage.shared?.samples ?? "unknown")}<div class="usage-gaps"><span class="label">Gaps</span>${totals.gaps.map((gap) => badge(gap)).join("") || badge("completeness unknown")}</div>`
    : empty("Usage unavailable: no retained source sample; not zero.");
  const filteredPanel = filterActive
    ? `<article class="card wide"><h2>Filtered selection · ${filtered.length} of ${samples.length} samples</h2><p class="muted">Token counters are not exposed per sample; only per-sample cost can be summed here.</p>${Object.entries(filteredCost.billed).map(([k, v]) => row(`Billed ${k}`, (v / 1e6).toFixed(6))).join("")}${Object.entries(filteredCost.estimate).map(([k, v]) => row(`Estimate ${k}`, (v / 1e6).toFixed(6))).join("")}${Object.keys(filteredCost.billed).length || Object.keys(filteredCost.estimate).length ? "" : empty("No costed sample in this selection.")}</article>`
    : "";
  const timeHealth = tasks.map(([id, a]) => `<section class="usage-entity"><h3>${text(id)}</h3>${row("Elapsed", a.time.wallElapsedMs == null ? "unknown" : `${a.time.wallElapsedMs} ms`, a.time.coverage.join(", ") || "coverage unknown")}${row("Technical acceptance", a.time.timeToTechnicalAcceptMs == null ? "unknown" : `${a.time.timeToTechnicalAcceptMs} ms`)}${row("Human acceptance", a.time.timeToHumanAcceptMs == null ? "unknown" : `${a.time.timeToHumanAcceptMs} ms`)}${Object.entries(a.time.dimensionsMs).map(([k, v]) => row(k, v == null ? "unknown" : `${v} ms`)).join("")}${Object.entries(a.time.health).map(([k, v]) => row(k, v ? JSON.stringify(v.value) : "unknown", v ? `${v.source} · ${v.observedAt} · ${v.evidence}` : "no evidence")).join("")}</section>`).join("") || empty("No selected task projection.");
  const scope = filters["filter-task"] ? "Selected task" : "All projected tasks";
  return `<div class="card usage-controls"><p class="usage-caveat">Retained records only · provider ingestion and complete source coverage not established. Null tokens differ from zero. Billed amounts and estimates are separate; neither implies invoice completeness.</p><div class="usage-filter-grid" role="group" aria-label="Usage filters">${controls}</div></div>
  <div class="grid usage-grid"><article class="card wide usage-aggregate"><header class="panel-heading"><h2>Aggregate usage &amp; cost</h2><span class="label">All retained samples · filters do not apply</span></header>${aggregate}</article><article class="card usage-time"><header class="panel-heading"><h2 id="usage-time-title">Time &amp; health</h2><span class="label">${scope}</span></header><div class="usage-time-scroll" role="region" aria-labelledby="usage-time-title" tabindex="0">${timeHealth}</div></article>${filteredPanel}</div>
  <section class="usage-samples" aria-labelledby="usage-samples-title"><h2 id="usage-samples-title" class="section-title">Source samples · ${filtered.length} shown</h2><p class="note">A sample with no cost has unknown model; no inference from provider or session. Projection capped: ${text(JSON.stringify(snapshot.accountability?.limits || {}))}</p>${table(["Task / execution", "Provider / session", "Model / cost", "Evidence / coverage"], filtered.map((r) => `<tr><td>${text(r.task)} / ${text(r.execution)}</td><td>${text(r.provider)} / ${text(r.nativeSession)}</td><td>${text(r.model)} / ${r.cost ? `${text(r.cost.kind)} ${(r.cost.amountMicros / 1e6).toFixed(6)} ${text(r.cost.currency)}` : "unknown"}</td><td>${text(r.evidence)} · ${text(r.at)} · ${text(r.coverage)}</td></tr>`))}</section>`;
}
function renderQuality() {
  const tasks = Object.entries(snapshot.accountability?.tasks || {});
  const audits = snapshot.accountability?.audits || [];
  const controls = pick("filter-task", tasks.map(([id]) => id));
  const selected = tasks.filter(([id]) => !filters["filter-task"] || id === filters["filter-task"]);
  const cards = selected.map(([id, a]) => {
    const quality = a.quality || {};
    const provenance = a.provenance || {};
    const hasQuality = Boolean(
      quality.observations?.length || quality.findings?.length || quality.decisions?.length,
    );
    const stats = hasQuality
      ? `${quality.observations?.length ? row("Quality observations", quality.observations.length, "Source-layer evidence; not a finding or decision") : ""}${quality.findings?.length || quality.decisions?.length ? `${row("Confirmed incidents", quality.confirmedIncidents)}${row("Confirmed defects", quality.confirmedDefects)}${row("Rejection decisions", quality.rejectionDecisions)}${row("Severity distribution", JSON.stringify(quality.severity))}` : ""}`
      : empty("No retained quality findings or decisions; quality coverage unknown.");
    const provenanceEvidence = hasProvenanceEvidence(provenance)
      ? `${provenanceSummary(provenance)}<h3>Tool calls &amp; attempts</h3>${list(provenance.calls, "calls", (r) => `${r.tool} · ${r.operation} · ${r.subject}`)}${list(provenance.attempts, "attempts", (r) => `${r.call} · attempt ${r.attempt} · ${r.error || r.outcome}`)}<h3>Instruction sources &amp; exposure</h3>${list(provenance.sources, "sources", (r) => `${r.instructionKind} · ${r.reference} · ${r.revision || r.hash} · ${r.scope}`)}${list(provenance.exposures, "exposures", (r) => `${r.instruction} · ${r.level}`)}${list(provenance.claims, "claims", (r) => `${r.instruction} · ${r.action}`)}`
      : `${provenanceSummary(provenance)}${empty("No tool calls, attempts, instruction sources or exposures retained; provenance coverage unknown.")}`;
    return `<article class="card"><h2>${text(id)} · quality ${text(quality.coverage || "unknown")} · provenance ${text(provenance.summary?.coverage || "unknown")}</h2>${stats}<h3>Findings</h3>${list(quality.findings, "findings", (r) => `${r.kind} · ${r.incident} · ${r.requirement || "requirement unknown"}`)}<h3>Adjudication</h3>${list(quality.decisions, "decisions", (r) => `${r.kind} · ${r.subject} · ${r.severity || "severity unknown"} · ${r.actor}`)}<h3>Quality observations</h3>${list(quality.observations, "quality observations", (r) => `${r.source} · ${r.evidence}`)}<h3>Tool &amp; instruction provenance</h3>${provenanceEvidence}<h3>Tool &amp; instruction assessments</h3>${list(provenance.compliance, "compliance assessments", (r) => `${r.instruction} · ${r.obligation} · ${r.verdict} · ${r.assessor}`)}${list(provenance.effectiveness, "effectiveness assessments", (r) => `${r.instruction} · ${r.verdict} · sample ${r.sampleSize}`)}${list(provenance.interpretations, "interpretations", (r) => `${r.call} · ${r.verdict} · ${r.assessor}`)}<p class="muted">Quality findings/decisions, tool/instruction provenance and compliance/effectiveness assessments are distinct evidence layers. Absence of records is unknown, never a pass or bug-free result.</p></article>`;
  }).join("") || empty("No selected task projection.");
  return `<p class="muted">Findings are not rejection decisions; severity is ordinal, not a score. Empty evidence is unknown, never bug-free. Audit actions require later verification; pending is not success.</p><div class="card">${controls}</div>${cards}<h2 class="section-title">Audit cases &amp; improvement effectiveness</h2>${audits.filter((a) => !filters["filter-task"] || a.taskId === filters["filter-task"]).map((a) => `<article class="card"><h3>${text(a.caseId)} · ${text(a.taskId)} · ${text(a.coverage)}</h3>${list(a.records, "audit records", (r) => `${r.kind} · ${r.phase || r.hypothesis || r.trigger || r.actionId || "record"}`)}<h3>Actions &amp; later verification</h3>${a.actions.map((r) => row(`${r.owner} · ${r.scope} · ${r.successCriterion}`, r.verification.status, `${r.evidence} · ${r.verification.evaluation || "evaluation pending"} · ${r.verification.cohort ? JSON.stringify(r.verification.cohort) : "cohort unknown"}`)).join("") || empty("No retained action; effectiveness unknown.")}<p class="muted">${text(a.limits)}</p></article>`).join("") || empty("No audit cases retained; source coverage unknown.")}`;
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
/** Keep the live <select> so a refresh neither drops focus nor closes an open list. */
function patchTasks(picker, html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const next = template.content.querySelector(".task-detail");
  const options = next.querySelector("#task-picker");
  const ids = (select) => [...select.options].map((option) => option.value).join("\n");
  if (ids(picker) !== ids(options)) picker.replaceChildren(...options.children);
  picker.value = selectedTask;
  const current = picker.closest(".task-detail");
  current.querySelector(".task-meta").replaceWith(next.querySelector(".task-meta"));
  const [context, ...body] = current.children;
  body.forEach((element) => element.remove());
  context.after(...[...next.children].slice(1));
}
function render() {
  if (!snapshot) return;
  $("cursor").textContent = `Journal cursor ${snapshot.cursor}`;
  $("freshness").textContent =
    `Freshness ${snapshot.coverage?.freshness || "unknown"}`;
  $("coverage").textContent =
    `Recorded topology ${snapshot.coverage?.topology || "unknown"} · Herdr ${available("observations").map((source) => source.state).join(", ") || "unavailable"} · accounting ${snapshot.coverage?.usage || "unknown"} · quality/audit ${snapshot.coverage?.qualityAudit || "unknown"}${snapshot.coverage?.truncated ? " · projection truncated" : ""}`;
  const html = {
    overview: renderOverview,
    tasks: renderTasks,
    usage: renderUsage,
    quality: renderQuality,
    topology: renderTopology,
    decisions: renderDecisions,
  }[view]();
  const picker = view === "tasks" && available("tasks").length ? $("task-picker") : null;
  if (picker) return patchTasks(picker, html);
  $("content").innerHTML = html;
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
    const health = view === "usage" ? document.querySelector(".usage-time-scroll") : null;
    const scrollTop = health?.scrollTop;
    const focused = health && document.activeElement === health;
    render();
    if (health) {
      const updatedHealth = document.querySelector(".usage-time-scroll");
      if (focused) updatedHealth.focus({ preventScroll: true });
      updatedHealth.scrollTop = scrollTop;
    }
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
  $("logout").hidden = true;
  $("login").hidden = false;
  $("connection").textContent = "Not connected";
}
async function connect(response) {
  csrf = (await response.json()).csrf;
  $("login").hidden = true;
  $("workspace").hidden = false;
  $("logout").hidden = false;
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
$("content").addEventListener("click", (event) => {
  const button = event.target.closest("[data-open-view]");
  if (button) document.querySelector(`nav [data-view="${button.dataset.openView}"]`)?.click();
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
