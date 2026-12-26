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
const num = (value) =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("en-US")
    : text(value);
const amount = (micros) =>
  typeof micros === "number" && Number.isFinite(micros)
    ? (micros / 1e6).toLocaleString("en-US", {
        minimumFractionDigits: 6,
        maximumFractionDigits: 6,
      })
    : "unknown";
const duration = (ms) =>
  typeof ms === "number" && Number.isFinite(ms) ? `${num(ms)} ms` : "unknown";
const PAGE_SIZE = 5;
function pageSlice(rows, page, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(
    Math.max(0, Number.isInteger(page) ? page : 0),
    pageCount - 1,
  );
  const start = current * size;
  return {
    page: current,
    pageCount,
    start,
    rows: rows.slice(start, start + size),
  };
}
const pagerFooter = (list, status, page, pageCount, size = PAGE_SIZE) =>
  `<footer class="quality-table-footer">
    <span class="quality-table-count">${escape(status)}</span>
    <div class="quality-pagination">
      <button type="button" class="quality-page-btn" data-page-list="${escape(list)}" data-page-index="${page - 1}" ${page <= 0 ? "disabled" : ""}>Previous</button>
      <button type="button" class="quality-page-btn" data-page-list="${escape(list)}" data-page-index="${page + 1}" ${page >= pageCount - 1 ? "disabled" : ""}>Next${size > 1 ? ` ${size}` : ""}</button>
    </div>
  </footer>`;
const row = (title, value, hint = "") =>
  `<div class="row"><div><strong>${text(title)}</strong>${hint ? `<small>${text(hint)}</small>` : ""}</div><span>${num(value)}</span></div>`;
const empty = (message) => `<div class="empty">${escape(message)}</div>`;
/** `region` bounds the height; its key keeps scroll and focus across refreshes. */
const table = (headers, rows, region) =>
  rows.length
    ? `<div class="card table-scroll${region ? " table-region" : ""}"${region ? ` id="${escape(region.key)}" data-scroll-key="${escape(region.key)}" role="region" aria-label="${escape(region.label)}" tabindex="0"` : ""}><table><thead><tr>${headers.map((x) => `<th>${escape(x)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`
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
    ([, value]) =>
      typeof value === "number" && Number.isFinite(value) && value > 0,
  );
  const volume = entries.reduce((sum, [, value]) => sum + value, 0);
  if (volume <= 0) return "";
  let offset = 0;
  const segments = entries
    .map(([key, value], index) => {
      const width = (value / volume) * 1000;
      const segment = `<rect class="token-segment token-segment-${index % 5}" x="${offset}" y="0" width="${width}" height="12"><title>${text(key)}: ${num(value)}</title></rect>`;
      offset += width;
      return segment;
    })
    .join("");
  const summary = entries
    .map(([key, value]) => `${text(key)} ${num(value)}`)
    .join(", ");
  return `<div class="token-volume"><span class="label">Token volume breakdown (${num(volume)} observed)</span><svg class="token-bar" viewBox="0 0 1000 12" preserveAspectRatio="none" role="img" aria-label="Token volume proportions: ${summary}">${segments}</svg><p class="note">Observed counters only; unknown values are excluded. Totals are not exact invoices.</p></div>`;
}
const tone = (state) =>
  ["healthy", "reconciled"].includes(state)
    ? "healthy"
    : ["unknown", "unavailable", undefined, null].includes(state)
      ? "unknown"
      : "partial";
function renderOverview() {
  const tasks = available("tasks"),
    rooms = available("rooms");
  const blocked = tasks.filter((task) => task.state === "blocked");
  const pending = available("decisions").filter(
    (decision) =>
      !decision.revoked_at &&
      !decision.approval_actor &&
      Date.parse(decision.expires_at) > Date.now(),
  );
  const coverage = snapshot.coverage || {};
  const observations = available("observations");
  const usage = snapshot.usage;
  const total = usage?.total;
  const hasUsage = Boolean(total?.samples);
  const pill = (state) =>
    `<span class="pill ${tone(state)}">${text(state)}</span>`;
  const heading = (title, status = "") =>
    `<header class="panel-heading"><h2>${escape(title)}</h2>${status}</header>`;
  const metric = (label, value, hint, target) => {
    const tag = target ? "button" : "article";
    return `<${tag} class="card kpi"${target ? ` type="button" data-open-view="${target}"` : ""}><span class="label">${label}</span><strong class="metric">${value}</strong><span class="hint">${hint}</span></${tag}>`;
  };
  const cell = (label, value) =>
    `<div class="status-cell"><span>${label}</span><span class="${tone(value)}">${text(value)}</span></div>`;
  const signals = [
    [
      "Herdr",
      observations.length
        ? observations.every((source) => source.state === "healthy")
          ? "healthy"
          : observations[0].state
        : "unavailable",
    ],
    ["Topology", coverage.topology],
    ["Usage", coverage.usage],
    ["Audit", coverage.qualityAudit],
  ];
  const signalTones = signals.map(([, state]) => tone(state));
  const healthySignals = signalTones.filter(
    (state) => state === "healthy",
  ).length;
  const evidenceTone = signalTones.every((state) => state === signalTones[0])
    ? signalTones[0]
    : "partial";
  const { missing, unverified } = checkActiveTerminals();
  const [attentionTone, attentionLabel] = blocked.length
    ? ["partial", "Needs attention"]
    : pending.length
      ? ["partial", "Approvals pending"]
      : missing.size
        ? ["partial", "Check terminals"]
        : coverage.attentionTruncated
          ? ["partial", "Incomplete projection"]
          : tasks.length
            ? ["healthy", "No blockers"]
            : ["unknown", "No tasks recorded"];
  const terminalCheck = `${missing.size ? `${row("Active tasks without a located terminal", missing.size, `${[...missing].slice(0, 3).join(", ")}${missing.size > 3 ? ` and ${missing.size - 3} more` : ""} · needs checking, not proof of offline`)}<button class="panel-link" type="button" data-open-view="topology">Open diagnostics →</button>` : ""}${unverified.size ? row("Active tasks not checked for a terminal", unverified.size, "Herdr observer is not healthy and reconciled for their Core") : ""}`;
  const observationPanel = observations.length
    ? observations
        .map((source) => {
          const observation = source.observation;
          return `<article class="card observation">${heading("Herdr · read-only observation", pill(source.state))}
      <div class="observation-status">${cell("State", source.state)}${cell("Reconciliation", observation?.reconciliation)}${cell("Terminal coverage", observation?.terminalHealth)}${cell("Topology coverage", observation?.topologyHealth)}</div>
      ${row("Observed terminal records", observation?.terminals?.length ?? "unknown")}${row("Observed panes", observation?.panes?.length ?? "unknown")}
      <div class="generation-grid">${[
        ["Refresh gen", observation?.generation],
        ["Terminal gen", observation?.terminalGeneration],
        ["Document gen", observation?.documentGeneration],
      ]
        .map(
          ([label, value]) =>
            `<div class="generation"><span>${label}</span><strong>${num(value)}</strong></div>`,
        )
        .join("")}</div>
      <p class="note">Issue: ${text(source.issue || "none recorded; health may still be degraded")}</p>
      <p class="note">Inventory only. Stale records are not current connectivity or authorized mappings. Provider usage collection and dispatch authorization are separate.</p></article>`;
        })
        .join("")
    : `<article class="card observation">${heading("Herdr · read-only observation", pill("unavailable"))}<div class="inset-empty">No read-only Core source configured.</div><p class="note">Inventory is unavailable, not proof of absence.</p></article>`;
  const money = (label, amounts) =>
    `<div class="cost-item"><span class="label">${label}</span>${
      Object.entries(amounts || {})
        .map(
          ([currency, value]) =>
            `<strong>${text(amount(value))} <small>${text(currency)}</small></strong>`,
        )
        .join("") || `<strong class="unknown">unknown</strong>`
    }</div>`;
  const usagePanel = `<article class="card usage-card">${heading("Usage / cost", pill(hasUsage ? "partial" : "unavailable"))}${
    hasUsage
      ? `
    ${tokenBreakdown(total.counters)}<div class="token-grid">${Object.entries(
      total.counters || {},
    )
      .map(
        ([key, value]) =>
          `<div class="token-cell"><span>${text(key)}</span><strong>${num(value)}</strong></div>`,
      )
      .join("")}</div>
    <div class="cost-grid">${money("Billed cost", total.billed)}${money("Estimated cost", total.estimate)}</div>
    <p class="note">${num(usage.sourceRecords)} retained source records · coverage ${text(total.coverage)}. OMP per-message samples are ingested when available; other providers and resumed-session dedup remain unverified. Totals are not exact invoices.</p>
    ${row("Unallocated samples", usage.shared?.samples ?? "unknown")}`
      : `<div class="inset-empty">No normalized provider observations. Legacy source records, if any, are not projected as zero usage.</div>`
  }
    ${total?.gaps?.length ? row("Gaps", total.gaps.join(", ")) : ""}</article>`;
  const qualityTasks = Object.values(
    snapshot.accountability?.tasks || {},
  ).filter((task) => hasQualityAuditEvidence(task)).length;
  const audits = snapshot.accountability?.audits?.length || 0;
  const qualityPanel = `<article class="card quality-card">${heading("Quality & audit", pill(coverage.qualityAudit || "unknown"))}${
    qualityTasks || audits
      ? `${row("Tasks with quality/provenance data", qualityTasks)}${row("Audit cases", audits)}<button class="panel-link" type="button" data-open-view="quality">View findings, decisions &amp; tool provenance →</button>`
      : `<div class="inset-empty">No collected quality or audit findings. Absence of records is not a pass result.</div>`
  }</article>`;
  return `<div class="overview-grid">
    <section class="triage" aria-label="Task summary and attention">
      <div class="kpi-grid">${metric("Tracked tasks", num(tasks.length), coverage.attentionTruncated === false ? "All recorded tasks" : "List may be incomplete", "tasks")}${metric("Registered rooms", num(rooms.length), "Not a pane layout", "tasks")}${metric("Blocked tasks", num(blocked.length), "Only recorded state")}</div>
      <article class="card attention">${heading("Attention queue", `<span class="signal ${attentionTone}">${attentionLabel}</span>`)}
        ${blocked.length ? blocked.map((task) => row(task.id, task.state, `Brief ${task.brief_revision || "unknown"}`)).join("") : `<div class="inset-empty">No blocked task recorded in the visible projection.</div>`}
        ${terminalCheck}${row("Pending policy approvals", pending.length, "Not an authorization to approve or dispatch")}</article>
    </section>
    <article class="card evidence">${heading("Evidence health", `<span class="signal ${evidenceTone}">${healthySignals}/${signals.length} healthy</span>`)}
      <div class="signal-matrix"><div class="signal-summary"><span class="label">Signal availability</span><span class="note">Not proof of absence</span></div><div class="signal-grid">${signals.map(([label, state]) => `<div class="signal-item ${tone(state)}"><div class="signal-bar" role="img" aria-label="${label}: ${text(state)}"></div><span>${label}</span></div>`).join("")}</div></div>
      ${row("Freshness", coverage.freshness)}${row("Topology", coverage.topology)}${row("Journal cursor", snapshot.cursor)}${row("Observation gaps", `${detail("gaps").filter((g) => !g.ended_at).length} open · ${detail("gaps").length} recorded`)}${coverage.truncated ? row("Projection", "truncated") : ""}</article>
    ${observationPanel}<section class="insights" aria-label="Usage and quality">${usagePanel}${qualityPanel}</section>
  </div>`;
}
function renderTasks() {
  const tasks = available("tasks");
  if (!tasks.length) return empty("No task records in this snapshot.");
  if (!tasks.some((task) => task.id === selectedTask))
    selectedTask = tasks[0].id;
  const task = tasks.find((item) => item.id === selectedTask);
  const contract = detail("contracts").find(
    (item) =>
      item.task_id === selectedTask && item.revision === task.brief_revision,
  )?.contract;
  const rooms = available("rooms").filter(
    (room) => room.task_id === selectedTask,
  );
  const members = detail("members").filter((member) =>
    rooms.some((room) => room.id === member.room_id),
  );
  const dependencies = detail("dependencies").filter(
    (item) => item.task_id === selectedTask,
  );
  const progress = detail("progress").filter(
    (item) => item.task_id === selectedTask,
  );
  const acceptance = detail("acceptance").filter(
    (item) => item.task_id === selectedTask,
  );
  const usage = snapshot.usage?.tasks?.[selectedTask];
  const sources = available("observations");
  const locations = detail("links")
    .filter((link) => link.task_id === selectedTask)
    .map((link) => {
      const found = locateLink(link, sources);
      const origin = `${link.source}${link.role ? ` · ${link.role}` : ""}${link.detached_at ? " · detached" : ""}`;
      return `<div class="task-inset"><span class="label">Recorded terminal · ${text(origin)}</span>${
        found
          ? row(link.terminal, `${found.pane.workspace} / ${found.pane.tab} / ${found.pane.id}`, `${found.match} · last observed ${found.observedAt || "unknown"}`)
          : row(link.terminal, "Not located", `Recorded ${link.recorded_at} · ${sources.some(observerReady) ? "not in the current inventory; not proof of offline" : "observer not ready"}`)
      }</div>`;
    })
    .join("");
  const events = [
    ...progress.map((item) => ({
      at: item.created_at,
      kind: `Progress · ${item.state}`,
      evidence: item.evidence,
    })),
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
  const options = tasks
    .map(
      (item) =>
        `<option value="${escape(item.id)}" ${item.id === selectedTask ? "selected" : ""}>${escape(item.id)}</option>`,
    )
    .join("");
  const observedSession = progress.some(
    (item) => item.state === "observed_session",
  );
  const intakeNotice =
    task.state === "intake"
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
        ${(() => {
          const acks =
            snapshot.details?.acknowledgments?.filter(
              (a) =>
                a.task_id === task.id && a.revision === task.brief_revision,
            ) ?? [];
          return acks.length
            ? acks
                .map((a) =>
                  field(
                    "Assignment acknowledgment",
                    `${a.actor} · ${a.evidence}`,
                    "task-objective",
                  ),
                )
                .join("")
            : "";
        })()}
        ${field("Objective", contract?.objective, "task-objective")}
        <div class="task-field-grid">${field("Scope", contract?.scope)}${field("Constraints", contract?.constraints)}${field("Acceptance criteria", contract?.acceptance)}${field("Completion", contract?.completion)}</div>
        <div class="task-facts">${row("Accepting lead", task.accepting_lead || "Not assigned")}${row("Author", contract?.author)}${row("Source", source)}</div>
      </article>
      <article class="card task-assignment"><header class="task-card-heading"><h2>Assignments &amp; dependencies</h2><span class="label">${num(rooms.length)} room · ${num(members.length)} agent${members.length === 1 ? "" : "s"}</span></header>
        <div class="task-list">${rooms.map((room) => `<div class="task-inset"><span class="label">Registered room</span>${row(room.id, room.lifecycle, `Coordinator: ${room.coordinator_id || "Not assigned"}`)}</div>`).join("") || empty("No room projection.")}
        ${members.map((member) => `<div class="task-inset"><span class="label">Assigned agent</span>${row(member.actual_identity, member.role, member.detached_at ? "detached" : "attached")}</div>`).join("") || `<p class="muted">No assigned agent recorded.</p>`}
        ${locations || `<p class="muted">No terminal recorded for this task.</p>`}
        ${dependencies.map((item) => `<div class="task-inset"><span class="label">Depends on</span><div class="task-identifier">${text(item.depends_on)}</div></div>`).join("") || `<p class="muted">No dependencies recorded.</p>`}</div>
      </article>
      <article class="card task-artifacts"><header class="task-card-heading"><h2>Declared artifacts</h2><span class="label">${Array.isArray(contract?.artifacts) ? num(contract.artifacts.length) : 0}</span></header>
        ${Array.isArray(contract?.artifacts) && contract.artifacts.length ? contract.artifacts.map((artifact) => row(artifact, "declared · not verified here")).join("") : empty("No declared artifact in the available contract.")}
      </article>
      <article class="card task-timeline"><header class="task-card-heading"><h2>Timeline &amp; acceptance</h2><span class="label">${num(events.length)} recorded</span></header>
        ${events.length ? `<ol class="task-events">${events.map((event) => `<li><span class="task-event-dot" aria-hidden="true"></span><div><strong>${text(event.kind)}</strong><p>${text(event.evidence)}</p><time>${text(event.at)}</time></div></li>`).join("")}</ol>` : empty("No recorded progress or acceptance.")}
      </article>
      <article class="card task-usage"><header class="task-card-heading"><h2>Attributed usage${usage ? " · partial" : ""}</h2></header>
        ${
          usage
            ? `${Object.entries(usage.counters)
                .map(([name, value]) =>
                  row(name, value === null ? "unknown" : value),
                )
                .join(
                  "",
                )}${["billed", "estimate"].flatMap((kind) => Object.entries(usage[kind]).map(([currency, micros]) => row(`${kind} cost`, `${amount(micros)} ${currency}`))).join("")}${row("Coverage", usage.coverage)}${row("Gaps", usage.gaps.join(", ") || "completeness unverified")}`
            : empty(
                "No evidence-backed attribution for this task. Shared usage is not allocated equally.",
              )
        }
      </article>
      <article class="card task-provenance"><header class="task-card-heading"><h2>Tools &amp; instruction provenance</h2></header>${renderProvenance(selectedTask)}</article>
    </div>
  </div>`;
}
const account = (task) => snapshot.accountability?.tasks?.[task];
const evidence = (record) =>
  `${record.source || "source unknown"} · ${record.evidence || "evidence unknown"} · ${record.observed_at || record.observedAt || "time unknown"} · ${record.coverage || "coverage unknown"}`;
const listPages = {};
const instructionLabel = (sources, record) => {
  const version = record.sourceVersionId && sources?.find((source) => source.id === record.sourceVersionId);
  return version ? `${version.reference} · ${version.hash || version.revision}` : `${record.instruction} · version unknown`;
};
const describeExposure = (sources, r) => `${instructionLabel(sources, r)} · ${
  r.level === "available" ? "available only" : r.level === "context_injected" ? "context injection observed" :
  r.coverage === "observed" ? "full tool result observed" : "partial tool result"}${r.execution ? ` · ${r.execution}` : ""}`;
const describeAssessment = (sources, r) => `${instructionLabel(sources, r)} · ${r.obligation} · ${r.decision}/${r.verdict}` +
  (r.submittedBy ? ` · submitted by ${r.submittedBy} · reviewer named: ${r.assessor} · ${r.execution} · action ${r.actionId}` : ` · legacy assessment · reviewer named: ${r.assessor}`) +
  ` · ${r.rationale}${r.precedenceExposureId ? ` · precedence exposure ${r.precedenceExposureId}` : ""}${r.overrideDecisionId ? ` · override decision ${r.overrideDecisionId}` : ""}`;
const instructionEvidenceNote = `<p class="muted">A tool result does not establish context injection. A claim or compliance assessment does not establish that a rule influenced an action.</p>`;
/** With `scope`, lists longer than a page get their own pager. */
const list = (records, label, describe, scope) => {
  if (!records?.length)
    return empty(`No ${label} retained; source completeness unknown.`);
  const key = `list:${scope}:${label}`;
  const paged = scope !== undefined && records.length > PAGE_SIZE;
  const slice = pageSlice(
    records,
    listPages[key],
    paged ? PAGE_SIZE : records.length,
  );
  const rows = slice.rows
    .map((record) =>
      row(
        describe(record),
        record.status ||
          record.outcome ||
          record.verdict ||
          record.level ||
          "recorded",
        evidence(record),
      ),
    )
    .join("");
  return paged
    ? `${rows}${pagerFooter(key, `${slice.start + 1}–${slice.start + slice.rows.length} of ${records.length}`, slice.page, slice.pageCount)}`
    : rows;
};
const provenanceCollections = (p) =>
  p
    ? [
        p.calls,
        p.attempts,
        p.sources,
        p.exposures,
        p.claims,
        p.compliance,
        p.effectiveness,
        p.interpretations,
      ]
    : [];
const hasProvenanceEvidence = (p) =>
  provenanceCollections(p).some(
    (records) => Array.isArray(records) && records.length > 0,
  );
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
  const observedInteractive = [
    p.calls,
    p.attempts,
    p.sources,
    p.exposures,
  ].some((records) =>
    records?.some((record) => record.source === "omp-observed-v1"),
  );
  return `<p class="muted">Observed calls ${num(p.summary?.observedCalls)} / denominator ${num(p.summary?.denominator)} · attempts ${num(p.summary?.observedAttempts)} · coverage ${text(p.summary?.coverage)}. Provider-wide trace completeness not established; safety denials are not agent faults. Availability, loading, claimed use and verified compliance are distinct provenance tiers; source completeness is not execution proof.${observedInteractive ? " Interactive-session evidence is partial observation, not proof of an authorized dispatch task." : ""}</p>`;
}
const provenanceFilters = {};
const provenanceFilterState = (task) => {
  const taskId = typeof task === "object" && task !== null ? task.id : task;
  if (!provenanceFilters[taskId]) provenanceFilters[taskId] = "all";
  return provenanceFilters[taskId];
};
const elapsed = (ms) =>
  !Number.isFinite(ms) || ms < 0
    ? "duration unknown"
    : ms < 1000
      ? `${Math.round(ms)} ms`
      : ms < 60000
        ? `${(ms / 1000).toFixed(1)} s`
        : `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
const targetLabel = (target) =>
  target.path.startsWith("hidden:")
    ? "path hidden"
    : `${target.path}${target.location === "cwd" ? "" : ` (${target.location === "repo" ? "outside working directory" : "outside repository"})`}`;
function auditSummary(audit) {
  if (!audit) return "";
  const unlinked = audit.unlinked.calls || audit.unlinked.attempts
    ? `<p class="muted">${num(audit.unlinked.calls)} calls lack a brief revision or execution and ${num(audit.unlinked.attempts)} attempts do not match their call's scope (${num(audit.unlinked.failedAttempts)} failed). Not assessed: unknown, not absent.</p>`
    : "";
  return audit.partitions.map((partition) => auditPartitionSummary(partition)).join("") + unlinked;
}
function auditPartitionSummary(audit) {
  const { verification, failures, changes, risks, loops, time } = audit;
  const complete = audit.total > 0 && audit.classified === audit.total;
  const count = (state) => failures.filter((f) => f.state === state).length;
  const outside = changes.files.filter((f) => f.location !== "cwd").length;
  const unread = changes.files.filter((f) => f.read === "not_observed").length;
  const riskCounts = {};
  for (const { risk } of risks) riskCounts[risk] = (riskCounts[risk] || 0) + 1;
  const none = complete ? "0 observed" : "unknown";
  const scope = `Revision ${audit.briefRevision ?? "unknown"} · execution ${audit.execution ?? "unknown"}`;
  const facts = [
    ["Partition", scope, "Explicit revision and execution scope", ""],
    [
      "Verification",
      verification.status.replace("_", " "),
      `${verification.reason}${verification.checks.length ? ` (${verification.checks.join(", ")})` : ""}`,
      { verified: "good", failing: "bad", stale: "warn", none: "warn" }[verification.status],
    ],
    [
      "Failures",
      failures.length || complete ? num(failures.length) : "unknown",
      failures.length
        ? `${count("recovered")} with a later pass · ${count("unresolved")} without · ${count("unknown")} unknown`
        : complete ? "No failed calls observed" : "Some calls lack audit metadata; failures unknown",
      count("unresolved") ? "warn" : "",
    ],
    [
      "Files changed",
      changes.files.length ? num(changes.files.length) : changes.untracked ? "unknown" : none,
      `${outside} outside working directory · ${unread} edited with no read observed${changes.untracked ? ` · ${changes.untracked} calls changed files not listed` : ""}`,
      outside || unread ? "warn" : "",
    ],
    [
      "Risky actions",
      risks.length ? num(risks.length) : none,
      Object.entries(riskCounts)
        .map(([risk, total]) => `${risk.replace("_", " ")} ×${total}`)
        .join(" · ") || "Shell labels are heuristic",
      risks.length ? "warn" : "",
    ],
    [
      "Repeated calls",
      loops.length ? num(loops.length) : none,
      loops.map((loop) => `${loop.tool} ×${loop.count}`).join(" · ") ||
        "Same call 3+ times with no change between",
      loops.length ? "warn" : "",
    ],
    [
      "Slowest call",
      time.slowest ? elapsed(time.slowest.ms) : "unknown",
      time.tools
        .slice(0, 3)
        .map((t) => `${t.tool} ${elapsed(t.ms)}`)
        .join(" · "),
      "",
    ],
  ];
  return `<dl class="audit-summary">${facts
    .map(
      ([label, value, hint, level]) =>
        `<div class="audit-fact ${level || ""}"><dt>${escape(label)}</dt><dd><strong>${escape(value)}</strong><small>${escape(hint)}</small></dd></div>`,
    )
    .join("")}</dl><p class="muted">Audit metadata on ${num(audit.classified)} of ${num(audit.total)} calls. Signals for review, not a quality verdict.</p>`;
}
const callResult = (p, call) => {
  const partition = p.audit?.partitions.find((candidate) =>
    candidate.briefRevision === call.brief_revision && candidate.execution === call.execution,
  );
  if (partition?.results && Object.hasOwn(partition.results, call.id)) return partition.results[call.id];
  return "unknown";
};
function renderToolRuns(p, alertsOnly) {
  const attempts = new Map();
  for (const attempt of p.attempts || []) {
    if (!attempts.has(attempt.call)) attempts.set(attempt.call, []);
    attempts.get(attempt.call).push(attempt);
  }
  const failures = new Map((p.audit?.partitions || []).flatMap((partition) => partition.failures).map((f) => [f.call, f]));
  const items = (p.calls || [])
    .map((call) => {
      const tries = (attempts.get(call.subject) || [])
        .filter((attempt) => attempt.brief_revision === call.brief_revision && attempt.execution === call.execution)
        .sort((a, b) => a.attempt - b.attempt);
      const last = tries.at(-1);
      const result = callResult(p, call);
      const start = Date.parse(last?.startedAt || call.occurred_at || call.observed_at);
      return { call, tries, result, start, ms: Date.parse(last?.endedAt) - Date.parse(last?.startedAt), failure: failures.get(call.id) };
    })
    .sort((a, b) => (a.start || 0) - (b.start || 0));
  const position = new Map(items.map((item, index) => [item.call.id, index + 1]));
  const runs = new Map();
  for (const item of items) {
    const alert =
      item.result === "unknown" ||
      (item.result === "fail" && item.failure?.state !== "recovered") ||
      item.call.audit?.risks?.length;
    if (alertsOnly && !alert) continue;
    const execution = item.call.execution || "";
    // An observed session without a run suffix ran outside any known turn.
    const key = execution.startsWith("observed:") && !/:run:\d+$/.test(execution) ? "" : execution;
    if (!runs.has(key)) runs.set(key, []);
    runs.get(key).push(item);
  }
  if (!runs.size)
    return empty(alertsOnly ? "No unresolved tool calls observed." : "No calls retained; source completeness unknown.");
  const renderCall = ({ call, tries, result, ms, failure }) => {
    const scopedTries = tries.filter((attempt) =>
      attempt.brief_revision === call.brief_revision && attempt.execution === call.execution,
    );
    const audit = call.audit;
    const what = [
      audit?.checks?.join(" + "),
      (audit?.targets || []).map(targetLabel).join(", "),
      audit?.risks?.map((risk) => risk.replace("_", " ")).join(", "),
    ].filter(Boolean);
    const notes = [
      audit?.exitCode !== undefined ? `exit ${audit.exitCode}` : "",
      audit?.background ? "still running when the call returned" : "",
      audit?.checks && !audit.conclusive ? "check result not visible" : "",
      failure?.state === "recovered" ? `later pass at call #${position.get(failure.laterSuccess)}` : "",
      failure?.state === "unresolved" ? "no later pass observed" : "",
      tries.length > 1 ? `${tries.length} attempts` : "",
    ].filter(Boolean);
    const id = call.id || call.subject;
    return `<details class="tool-call ${result}" data-detail="${escape(id)}"><summary><span class="tool-result">${result}</span><span class="tool-name"><strong>#${position.get(call.id)} ${escape(call.tool)}</strong> ${escape(what.join(" · "))}${notes.length ? `<small>${escape(notes.join(" · "))}</small>` : ""}</span><span class="tool-time">${elapsed(ms)}</span></summary><div class="tool-evidence"><code>${escape(call.subject)}</code><button class="secondary" type="button" data-copy="${escape(call.subject)}">Copy ID</button><small>${escape(evidence(call))}</small>${tries.map((t) => `<small>attempt ${t.attempt} · ${escape(t.error || t.outcome)} · ${escape(evidence(t))}</small>`).join("")}</div></details>`;
  };
  const routine = ({ call, result }) =>
    result === "pass" && ["read", "search"].includes(call.audit?.action);
  return [...runs]
    .reverse()
    .map(([execution, calls]) => {
      const [, session, run] = /^observed:(.+):[^:]+:run:(\d+)$/.exec(execution) || [];
      const title = run
        ? `Run ${run} · session ${session.slice(0, 8)}`
        : execution
          ? `Attempt ${execution.slice(0, 40)}`
          : "Outside a run / unknown";
      const blocks = [];
      for (let index = 0; index < calls.length; ) {
        let end = index;
        while (end < calls.length && routine(calls[end])) end++;
        if (end - index < 2) {
          blocks.push(renderCall(calls[index++]));
          continue;
        }
        const group = calls.slice(index, end);
        const tools = {};
        for (const { call } of group) tools[call.tool] = (tools[call.tool] || 0) + 1;
        blocks.push(
          `<details class="tool-group" data-detail="group:${escape(group[0].call.id)}"><summary><span class="tool-result">pass</span><span class="tool-name">${escape(Object.entries(tools).map(([tool, total]) => `${tool} ×${total}`).join(" · "))}</span><span class="tool-time">${elapsed(group.reduce((sum, item) => sum + item.ms, 0))}</span></summary>${group.map(renderCall).join("")}</details>`,
        );
        index = end;
      }
      return `<section class="tool-run"><h4 title="${escape(execution)}">${escape(title)} <small>${calls.length} calls</small></h4>${blocks.join("")}</section>`;
    })
    .join("");
}
function renderProvenance(task) {
  const taskId = typeof task === "object" && task !== null ? task.id : task;
  const p = account(taskId)?.provenance;
  if (!p) return empty("No task projection available; provenance unknown.");
  const summary = provenanceSummary(p);
  if (!hasProvenanceEvidence(p))
    return `${summary}${empty("No tool calls, attempts, instruction sources or assessments retained; source completeness unknown.")}`;
  const filter = provenanceFilterState(taskId);
  const isUnresolved = (r) =>
    [
      "unresolved",
      "uncertain",
      "violation",
      "misinterpreted",
      "failed",
      "failure",
      "error",
    ].includes(
      String(
        r.status || r.outcome || r.verdict || r.level || r.decision || "",
      ).toLowerCase(),
    );
  const maybeFilter = (records) => {
    if (!Array.isArray(records)) return [];
    if (filter === "unresolved") return records.filter(isUnresolved);
    return records;
  };
  const totalCount = provenanceCollections(p).reduce(
    (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
    0,
  );
  const filterBar = `<div class="provenance-filter-bar" style="display:flex;gap:8px;padding-bottom:12px;align-items:center;flex-wrap:wrap;"><span class="label">Provenance view</span><button class="secondary ${filter === "all" ? "active" : ""}" type="button" data-provenance-filter="all" data-task-id="${escape(taskId)}">All (${totalCount})</button><button class="secondary ${filter === "unresolved" ? "active" : ""}" type="button" data-provenance-filter="unresolved" data-task-id="${escape(taskId)}">Unresolved / Alerts</button></div>`;

  const sources = maybeFilter(p.sources);
  const exposures = maybeFilter(p.exposures);
  const claims = maybeFilter(p.claims);
  const compliance = maybeFilter(p.compliance);
  const effectiveness = maybeFilter(p.effectiveness);
  const interpretations = maybeFilter(p.interpretations);

  const content = `<div class="task-provenance-scroll">
    ${p.calls?.length || p.attempts?.length ? `<h3>Tool calls by run</h3>${renderToolRuns(p, filter === "unresolved")}` : ""}
    ${p.sources?.length || p.exposures?.length || p.claims?.length || p.compliance?.length || p.effectiveness?.length || p.interpretations?.length ? `<h3>Instruction sources / exposure / assessment</h3>${instructionEvidenceNote}${list(sources, "sources", (r) => `${r.instructionKind} · ${r.reference} · ${r.revision || r.hash} · ${r.scope}`)}${list(exposures, "exposures", (r) => describeExposure(p.sources, r))}${list(claims, "claims of rule use", (r) => `${r.instruction} · ${r.action}`)}${list(compliance, "compliance assessments", (r) => describeAssessment(p.sources, r))}${list(effectiveness, "effectiveness assessments", (r) => `${r.instruction} · ${r.verdict} · sample ${num(r.sampleSize)}`)}${list(interpretations, "interpretations", (r) => `${r.call} · ${r.verdict} · ${r.assessor}: ${r.rationale}`)}` : ""}
  </div>`;
  return `${auditSummary(p.audit)}${summary}${filterBar}${content}`;
}
const pick = (id, values, all = "All") =>
  `<label class="label" for="${id}">${id.replace("filter-", "")}</label> <select id="${id}"><option value="">${all}</option>${values.map((v) => `<option value="${escape(v)}" ${filters[id] === v ? "selected" : ""}>${escape(v)}</option>`).join("")}</select>`;
const filters = {};
const usagePages = { samples: 0, time: 0 };
const unique = (rows, key) =>
  [...new Set(rows.map((r) => r[key]).filter(Boolean))].sort();
function renderUsage() {
  const samples = snapshot.accountability?.usageSamples || [];
  const facets = snapshot.accountability?.usageFacets || {};
  const capped = Boolean(snapshot.accountability?.limits?.usageSamples);
  const keys = ["task", "execution", "provider", "model"];
  const optionsFor = (key) =>
    key === "task"
      ? [
          ...new Set([
            ...(Array.isArray(facets.task) ? facets.task : unique(samples, "task")),
            ...Object.keys(snapshot.accountability?.tasks || {}),
          ]),
        ].sort()
      : Array.isArray(facets[key])
        ? facets[key]
        : unique(samples, key);
  const filtered = samples.filter((r) =>
    keys.every(
      (key) => !filters[`filter-${key}`] || r[key] === filters[`filter-${key}`],
    ),
  );
  const tasks = Object.entries(snapshot.accountability?.tasks || {}).filter(
    ([id]) => !filters["filter-task"] || id === filters["filter-task"],
  );
  const usage = snapshot.usage;
  const totals = usage?.total;
  const filterActive = keys.some((key) => filters[`filter-${key}`]);
  const filteredCost = filtered.reduce(
    (acc, r) => {
      if (r.cost) {
        const bucket =
          r.cost.kind === "billed"
            ? acc.billed
            : r.cost.kind === "estimate"
              ? acc.estimate
              : null;
        if (bucket)
          bucket[r.cost.currency] =
            (bucket[r.cost.currency] || 0) + r.cost.amountMicros;
      }
      return acc;
    },
    { billed: {}, estimate: {} },
  );
  const controls = keys
    .map(
      (key) =>
        `<div class="usage-filter">${pick(`filter-${key}`, optionsFor(key))}</div>`,
    )
    .join("");
  const costItem = (kind, currency, micros) =>
    `<div class="cost-item"><span class="label">${kind} · ${text(currency)}</span><strong>${text(amount(micros))}</strong></div>`;
  const costItems = [
    ...Object.entries(totals?.billed || {}).map(([currency, micros]) =>
      costItem("Billed", currency, micros),
    ),
    ...Object.entries(totals?.estimate || {}).map(([currency, micros]) =>
      costItem("Estimate", currency, micros),
    ),
  ];
  const aggregate = totals?.samples
    ? `${row("Samples", totals.samples, `coverage ${totals.coverage}`)}${tokenBreakdown(totals.counters)}<div class="token-grid">${Object.entries(
        totals.counters,
      )
        .map(
          ([key, value]) =>
            `<div class="token-cell"><span>${text(key)}</span><strong>${num(value)}</strong></div>`,
        )
        .join(
          "",
        )}</div>${costItems.length ? `<div class="cost-grid">${costItems.join("")}</div>` : `<div class="inset-empty">No billed or estimated cost retained in this aggregate. Absent cost is not zero cost.</div>`}${row("Shared / unallocated samples", usage.shared?.samples ?? "unknown")}<div class="usage-gaps"><span class="label">Gaps</span>${totals.gaps.map((gap) => badge(gap)).join("") || badge("completeness unknown")}</div>`
    : empty("Usage unavailable: no retained source sample; not zero.");
  const filteredPanel = filterActive
    ? `<article class="card wide"><h2>Filtered selection · ${num(filtered.length)} of ${num(samples.length)} loaded samples${capped ? ` (capped projection, ${num(totals?.samples ?? samples.length)} retained total)` : ""}</h2><p class="muted">Token counters are not exposed per sample; only per-sample cost can be summed here.${capped ? " Loaded samples are a capped projection of the retained total; this sum can undercount true filtered cost." : ""}</p>${Object.entries(
        filteredCost.billed,
      )
        .map(([k, v]) => row(`Billed ${k}`, amount(v)))
        .join("")}${Object.entries(filteredCost.estimate)
        .map(([k, v]) => row(`Estimate ${k}`, amount(v)))
        .join(
          "",
        )}${Object.keys(filteredCost.billed).length || Object.keys(filteredCost.estimate).length ? "" : empty("No costed sample in this selection.")}</article>`
    : "";
  const timePage = pageSlice(tasks, usagePages.time);
  usagePages.time = timePage.page;
  const timeHealth =
    timePage.rows
      .map(([id, a]) => {
        const time = a.time || {};
        const coverage = time.coverage?.join(", ") || "coverage unknown";
        return `<section class="usage-entity"><h3>${text(id)}</h3>${row("Elapsed", duration(time.wallElapsedMs), coverage)}${row("Technical acceptance", duration(time.timeToTechnicalAcceptMs))}${row("Human acceptance", duration(time.timeToHumanAcceptMs))}${Object.entries(
          time.dimensionsMs || {},
        )
          .map(([k, v]) => row(k, duration(v)))
          .join("")}${Object.entries(time.health || {})
          .map(([k, v]) =>
            row(
              k,
              v ? JSON.stringify(v.value) : "unknown",
              v
                ? `${v.source} · ${v.observedAt} · ${v.evidence}`
                : "no evidence",
            ),
          )
          .join("")}</section>`;
      })
      .join("") || empty("No selected task projection.");
  const timeStatus = tasks.length
    ? `Showing ${num(timePage.start + 1)}–${num(timePage.start + timePage.rows.length)} of ${num(tasks.length)} tracked task${tasks.length === 1 ? "" : "s"}`
    : "Showing 0 of 0 tracked tasks";
  const samplePage = pageSlice(filtered, usagePages.samples);
  usagePages.samples = samplePage.page;
  const sampleRows = samplePage.rows.map(
    (r) =>
      `<tr><td>${text(r.task)} / ${text(r.execution)}</td><td>${text(r.provider)} / ${text(r.nativeSession)}</td><td>${text(r.model)} / ${r.cost ? `${text(r.cost.kind)} ${amount(r.cost.amountMicros)} ${text(r.cost.currency)}` : "unknown"}</td><td>${text(r.evidence)} · ${text(r.at)} · ${text(r.coverage)}</td></tr>`,
  );
  const realTotal = totals?.samples ?? samples.length;
  const loadedNote = capped
    ? ` (${num(samples.length)} loaded of ${num(realTotal)} retained total, capped projection)`
    : filtered.length !== samples.length
      ? ` (${num(samples.length)} retained total)`
      : "";
  const sampleStatus = filtered.length
    ? `Showing ${num(samplePage.start + 1)}–${num(samplePage.start + sampleRows.length)} of ${num(filtered.length)} source sample${filtered.length === 1 ? "" : "s"}${loadedNote}`
    : `Showing 0 of ${num(filtered.length)} source samples${samples.length ? loadedNote : ""}`;
  const scope = filters["filter-task"]
    ? "Selected task"
    : "All projected tasks";
  return `<div class="card usage-controls"><p class="usage-caveat">Retained records only · provider ingestion and complete source coverage not established. Null tokens differ from zero. Billed amounts and estimates are separate; neither implies invoice completeness.</p><div class="usage-filter-grid" role="group" aria-label="Usage filters">${controls}</div></div>
  <div class="grid usage-grid"><article class="card wide usage-aggregate"><header class="panel-heading"><h2>Aggregate usage &amp; cost</h2><span class="label">All retained samples · filters do not apply</span></header>${aggregate}</article><article class="card usage-time"><header class="panel-heading"><h2 id="usage-time-title">Time &amp; health</h2><span class="label">${scope} · ${num(tasks.length)} tracked</span></header><div class="usage-time-scroll" role="region" aria-labelledby="usage-time-title" tabindex="0">${timeHealth}</div>${pagerFooter("usage-time", timeStatus, timePage.page, timePage.pageCount)}</article>${filteredPanel}</div>
  <section class="card usage-samples" aria-labelledby="usage-samples-title">
    <header class="usage-samples-head"><h2 id="usage-samples-title" class="section-title">Source samples · ${num(sampleRows.length)} shown</h2><p class="note">A sample with no cost has unknown model; no inference from provider or session. Projection capped: ${text(JSON.stringify(snapshot.accountability?.limits || {}))}</p></header>
    ${sampleRows.length ? `<div class="table-scroll"><table><thead><tr><th>Task / execution</th><th>Provider / session</th><th>Model / cost</th><th>Evidence / coverage</th></tr></thead><tbody>${sampleRows.join("")}</tbody></table></div>` : empty("No recorded entries in this projection. Coverage is not proof of absence.")}
    ${pagerFooter("usage-samples", sampleStatus, samplePage.page, samplePage.pageCount)}
  </section>`;
}
/** Task shown while the scope is All; an id, so new tasks do not shift the page. */
let qualityTask = "";
const qualityFilters = {};
const qualityState = (taskId) => {
  if (!qualityFilters[taskId])
    qualityFilters[taskId] = { tool: "all", query: "", page: 0 };
  return qualityFilters[taskId];
};
const coverageTone = (value) =>
  ["observed", "healthy", "reconciled"].includes(value)
    ? "healthy"
    : ["unknown", "unavailable", undefined, null, ""].includes(value)
      ? "unknown"
      : "partial";
const qualityBadge = (label, value) =>
  `<span class="quality-badge ${coverageTone(value)}">${escape(label)}</span>`;
const qualityMark = (value) =>
  value === null || value === undefined || value === ""
    ? "unknown"
    : String(value);
const qualityCount = (count, singular, plural = `${singular}s`) =>
  `${num(count)} ${count === 1 ? singular : plural}`;
const qualityIcons = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  verified_user:
    '<path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  bug_report:
    '<rect x="8" y="8" width="8" height="11" rx="4"/><path d="M5 11h3M16 11h3M5 17h3M16 17h3M8 6L6 4M16 6l2-2M12 8V4"/>',
  gavel: '<path d="M14 4l6 6M11 7l6 6M4 20l7-7M9 6l4 4M5 10l4 4"/>',
  visibility:
    '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  terminal:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
};
const qualityIcon = (name, tone = "") =>
  `<svg class="quality-icon${tone ? ` ${tone}` : ""}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${qualityIcons[name] || ""}</svg>`;
const qualityCallTime = (record) =>
  record?.observed_at ??
  record?.observedAt ??
  record?.occurred_at ??
  record?.occurredAt ??
  "";
function qualityCallRow(record, result) {
  const tool = qualityMark(record?.tool);
  const operation = qualityMark(record?.operation);
  const tone = { pass: "healthy", fail: "failed" }[result] || "unknown";
  const trace = `${
    [record?.source, record?.evidence].filter(Boolean).join(" · ") ||
    "source/evidence unknown"
  } · coverage ${qualityMark(record?.coverage)}`;
  return `<tr>
    <td><span class="quality-tool-chip${tool === "read" ? " secondary" : ""}" title="${escape(`${tool} · ${operation}`)}">${escape(tool)}</span></td>
    <td><div class="quality-trace-stack"><span class="quality-trace-id">${escape(qualityMark(record?.subject ?? record?.id))}</span><span class="quality-trace-meta">${escape(trace)}</span></div></td>
    <td class="quality-time">${escape(qualityMark(record?.observed_at ?? record?.observedAt))}</td>
    <td><span class="quality-status ${tone}">${escape(result)}</span></td>
  </tr>`;
}
function renderQualityProvenance(taskId, provenance, index) {
  const calls = Array.isArray(provenance?.calls) ? provenance.calls : [];
  const summary = provenance?.summary || {};
  const lastAttempts = new Map();
  for (const attempt of provenance?.attempts || [])
    if (attempt.attempt >= (lastAttempts.get(attempt.call)?.attempt ?? 0))
      lastAttempts.set(attempt.call, attempt);
  const resultOf = (call) =>
    callResult(provenance, call, lastAttempts.get(call.subject));
  const state = qualityState(taskId);
  const tools = [
    ...new Set(calls.map((call) => call?.tool).filter(Boolean)),
  ].sort();
  if (state.tool !== "all" && !tools.includes(state.tool)) state.tool = "all";
  const sorted = [...calls].sort((a, b) => {
    const first = Date.parse(qualityCallTime(a));
    const second = Date.parse(qualityCallTime(b));
    return (
      (Number.isFinite(second) ? second : 0) -
      (Number.isFinite(first) ? first : 0)
    );
  });
  const query = state.query.trim().toLowerCase();
  const filtered = sorted.filter((call) => {
    if (state.tool !== "all" && call?.tool !== state.tool) return false;
    if (!query) return true;
    return [
      call?.subject,
      call?.id,
      call?.tool,
      call?.operation,
      call?.source,
      call?.evidence,
      call?.execution,
      call?.coverage,
      resultOf(call),
      qualityCallTime(call),
    ]
      .filter((value) => value !== null && value !== undefined)
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  const pageSize = 5;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  state.page = Math.min(Math.max(0, state.page), pageCount - 1);
  const start = state.page * pageSize;
  const shown = filtered.slice(start, start + pageSize);
  const filterButtons = [
    `<button type="button" class="quality-filter${state.tool === "all" ? " is-active" : ""}" data-quality-tool="${escape(taskId)}" data-tool-filter="all" aria-pressed="${state.tool === "all"}">All (${num(calls.length)})</button>`,
    ...tools.map(
      (tool) =>
        `<button type="button" class="quality-filter${state.tool === tool ? " is-active" : ""}" data-quality-tool="${escape(taskId)}" data-tool-filter="${escape(tool)}" aria-pressed="${state.tool === tool}">${escape(tool)}</button>`,
    ),
  ].join("");
  const rows = shown.map((call) => qualityCallRow(call, resultOf(call))).join("");
  const emptyMessage = calls.length
    ? "No observed tool calls match this filter."
    : "No tool calls, attempts, instruction sources or assessments retained; source completeness unknown.";
  const showingText =
    filtered.length === 0
      ? `Showing 0 of ${num(calls.length)} observed tool calls`
      : start === 0 && filtered.length > pageSize
        ? `Showing ${num(shown.length)} most recent of ${num(filtered.length)} observed tool calls`
        : start === 0 && filtered.length === calls.length
          ? `Showing ${num(shown.length)} of ${num(filtered.length)} observed tool calls`
          : `Showing ${num(start + 1)}–${num(start + shown.length)} of ${num(filtered.length)} observed tool calls${filtered.length !== calls.length ? ` (${num(calls.length)} total)` : ""}`;
  const summaryCoverage = qualityMark(summary.coverage);
  return `<article class="quality-card quality-provenance" aria-labelledby="quality-provenance-title-${index}">
    <header class="quality-provenance-head">
      <div class="quality-provenance-intro">
        <div class="quality-provenance-title">
          ${qualityIcon("terminal", "primary")}
          <h2 id="quality-provenance-title-${index}">Tool &amp; instruction provenance</h2>
          ${qualityBadge(`coverage ${summaryCoverage}`, summaryCoverage)}
        </div>
        ${provenanceSummary(provenance)}
      </div>
      <div class="quality-metrics" role="group" aria-label="Provenance summary">
        <div class="quality-metric-tile"><span>Observed</span><strong>${escape(qualityMark(summary.observedCalls) === "unknown" ? "unknown" : num(summary.observedCalls))}</strong></div>
        <div class="quality-metric-tile"><span title="Tool transport outcome only; does not establish a passing check">First-try transport success</span><strong>${summary.denominator ? `${num(summary.firstAttemptSuccess)}/${num(summary.denominator)}` : "unknown"}</strong></div>
        <div class="quality-metric-tile"><span>Attempts</span><strong>${escape(qualityMark(summary.observedAttempts) === "unknown" ? "unknown" : num(summary.observedAttempts))}</strong></div>
      </div>
    </header>
    ${calls.length ? auditSummary(provenance.audit) : ""}
    <div class="quality-toolbar">
      <div class="quality-tool-filters" role="group" aria-label="Filter tool calls by tool name">${filterButtons}</div>
      <div class="quality-search">
        ${qualityIcon("search")}
        <input id="tool-search-input-${index}" data-quality-search="${escape(taskId)}" type="search" value="${escape(state.query)}" placeholder="Filter by call ID or tool..." aria-label="Filter tool calls by call ID or tool" />
      </div>
    </div>
    <div class="quality-table-scroll">
      <table class="quality-table">
        <thead><tr><th scope="col">TOOL</th><th scope="col">EXECUTION &amp; TRACE ID</th><th scope="col">TIMESTAMP</th><th scope="col">RESULT</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="4" class="quality-table-empty">${escape(emptyMessage)}</td></tr>`}</tbody>
      </table>
    </div>
    ${pagerFooter(`quality:${taskId}`, showingText, state.page, pageCount)}
  </article>`;
}
function renderQualityDetails(taskId, quality) {
  const observations = Array.isArray(quality.observations)
    ? quality.observations
    : [];
  const findings = Array.isArray(quality.findings) ? quality.findings : [];
  const decisions = Array.isArray(quality.decisions) ? quality.decisions : [];
  if (!observations.length && !findings.length && !decisions.length) return "";
  const findingFacts =
    findings.length || decisions.length
      ? `<div class="quality-fact-list">${row("Confirmed incidents", quality.confirmedIncidents)}${row("Confirmed defects", quality.confirmedDefects)}</div>`
      : "";
  const decisionFacts =
    findings.length || decisions.length
      ? `<div class="quality-fact-list">${row("Rejection decisions", quality.rejectionDecisions)}${row("Severity distribution", JSON.stringify(quality.severity || {}))}</div>`
      : "";
  return `<div class="quality-details-grid">
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Quality observations</h3><span class="quality-count">${num(observations.length)}</span></header>
      ${list(observations, "quality observations", (r) => `${r.source} · ${r.evidence}`, taskId)}
    </article>
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Findings</h3><span class="quality-count">${num(findings.length)}</span></header>
      ${findingFacts}
      ${list(findings, "findings", (r) => `${r.kind} · ${r.incident} · ${r.requirement || "requirement unknown"}`, taskId)}
    </article>
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Adjudication</h3><span class="quality-count">${num(decisions.length)}</span></header>
      ${decisionFacts}
      ${list(decisions, "decisions", (r) => `${r.kind} · ${r.subject} · ${r.severity || "severity unknown"} · ${r.actor}`, taskId)}
    </article>
  </div>`;
}
function renderProvenanceDetails(taskId, provenance, index) {
  if (!hasProvenanceEvidence(provenance)) return "";
  return `<div class="quality-details-grid two">
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3 id="tool-trace-title-${index}">Tool attempts &amp; trace</h3><span class="quality-count">${num(Array.isArray(provenance.attempts) ? provenance.attempts.length : 0)}</span></header>
      <div id="tool-trace-${index}" class="quality-trace-scroll" data-scroll-key="${escape(taskId)}" role="region" aria-labelledby="tool-trace-title-${index}" tabindex="0">${renderToolRuns(provenance, false)}</div>
    </article>
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Instruction sources &amp; exposure</h3></header>
      <h4>Instruction sources</h4>
      ${list(provenance.sources, "instruction sources", (r) => `${r.instructionKind} · ${r.reference} · ${r.revision || r.hash} · ${r.scope}`, taskId)}
      <h4>Exposure</h4>
      ${instructionEvidenceNote}
      ${list(provenance.exposures, "exposures", (r) => describeExposure(provenance.sources, r), taskId)}
      <h4>Claims of rule use</h4>
      ${list(provenance.claims, "claims of rule use", (r) => `${r.instruction} · ${r.action}`, taskId)}
    </article>
  </div>
  <div class="quality-details-grid">
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Compliance assessments</h3><span class="quality-count">${num(Array.isArray(provenance.compliance) ? provenance.compliance.length : 0)}</span></header>
      ${list(provenance.compliance, "compliance assessments", (r) => describeAssessment(provenance.sources, r), taskId)}
    </article>
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Effectiveness assessments</h3><span class="quality-count">${num(Array.isArray(provenance.effectiveness) ? provenance.effectiveness.length : 0)}</span></header>
      ${list(provenance.effectiveness, "effectiveness assessments", (r) => `${r.instruction} · ${r.verdict} · sample ${num(r.sampleSize)}`, taskId)}
    </article>
    <article class="quality-card quality-detail">
      <header class="quality-detail-head"><h3>Interpretations</h3><span class="quality-count">${num(Array.isArray(provenance.interpretations) ? provenance.interpretations.length : 0)}</span></header>
      ${list(provenance.interpretations, "interpretations", (r) => `${r.call} · ${r.verdict} · ${r.assessor}`, taskId)}
    </article>
  </div>`;
}
function renderQualityTask(id, account, index) {
  const quality = account?.quality || {};
  const provenance = account?.provenance || {};
  const observations = Array.isArray(quality.observations)
    ? quality.observations
    : [];
  const findings = Array.isArray(quality.findings) ? quality.findings : [];
  const decisions = Array.isArray(quality.decisions) ? quality.decisions : [];
  const qualityCoverage = qualityMark(quality.coverage);
  const provenanceCoverage = qualityMark(provenance.summary?.coverage);
  const hasQuality = Boolean(
    observations.length || findings.length || decisions.length,
  );
  const subjectNote = hasQuality
    ? `${qualityCount(observations.length, "observation")}, ${qualityCount(findings.length, "finding")}, ${qualityCount(decisions.length, "decision")} retained; quality coverage ${qualityCoverage}.`
    : `No retained quality findings or decisions; quality coverage ${qualityCoverage}.`;
  const findingNote = findings.length
    ? `${qualityMark(quality.confirmedIncidents)} confirmed incident${quality.confirmedIncidents === 1 ? "" : "s"}, ${qualityMark(quality.confirmedDefects)} confirmed defect${quality.confirmedDefects === 1 ? "" : "s"}; severity is ordinal, not a score.`
    : "No findings retained; source completeness unknown.";
  const decisionNote = decisions.length
    ? `${num(decisions.length)} retained decision${decisions.length === 1 ? "" : "s"}; pending is not success.`
    : "No decisions retained; source completeness unknown.";
  const observationNote = observations.length
    ? `${qualityCount(observations.length, "quality observation")}; not findings or decisions.`
    : "No quality observations retained; source completeness unknown.";
  return `<section class="quality-task" aria-label="${escape(id)} quality and audit">
    <div class="quality-summary-row">
      <article class="quality-card quality-subject" aria-label="${escape(`${id} · quality ${qualityCoverage} · provenance ${provenanceCoverage}`)}">
        <header class="quality-card-head">
          <div class="quality-card-title">${qualityIcon("verified_user", "primary")}<h2>${escape(id)}</h2></div>
          ${qualityBadge(`provenance ${provenanceCoverage}`, provenanceCoverage)}
        </header>
        <div class="quality-subject-grid">
          <div class="quality-tile"><span class="quality-tile-label">Quality coverage</span><span class="quality-tile-value ${coverageTone(qualityCoverage)}">${escape(qualityCoverage)}</span></div>
          <div class="quality-tile"><span class="quality-tile-label">Retained decisions</span><span class="quality-tile-value">${num(decisions.length)}</span></div>
        </div>
        <p class="quality-subject-note">${escape(subjectNote)}</p>
      </article>
      <div class="quality-metric-grid">
        <article class="quality-card quality-metric-card">
          <div class="quality-metric-head"><span>Findings</span>${qualityIcon("bug_report", "outline")}</div>
          <div class="quality-metric-body"><strong class="quality-metric-value">${num(findings.length)}</strong><p>${escape(findingNote)}</p></div>
        </article>
        <article class="quality-card quality-metric-card">
          <div class="quality-metric-head"><span>Adjudication</span>${qualityIcon("gavel", "outline")}</div>
          <div class="quality-metric-body"><strong class="quality-metric-value">${num(decisions.length)}</strong><p>${escape(decisionNote)}</p></div>
        </article>
        <article class="quality-card quality-metric-card">
          <div class="quality-metric-head"><span>Observations</span>${qualityIcon("visibility", "outline")}</div>
          <div class="quality-metric-body"><strong class="quality-metric-value">${num(observations.length)}</strong><p>${escape(observationNote)}</p></div>
        </article>
      </div>
    </div>
    ${renderQualityProvenance(id, provenance, index)}
    ${renderQualityDetails(id, quality)}
    ${renderProvenanceDetails(id, provenance, index)}
  </section>`;
}
function renderQualityAudit(audit) {
  return `<article class="quality-card quality-audit-card">
    <h3>${text(audit.caseId)} · ${text(audit.taskId)} · ${text(audit.coverage)}</h3>
    <h4>Audit records</h4>
    ${list(audit.records, "audit records", (r) => `${r.kind} · ${r.phase || r.hypothesis || r.trigger || r.actionId || "record"}`)}
    <h4>Actions &amp; later verification</h4>
    ${(audit.actions || []).map((r) => row(`${r.owner} · ${r.scope} · ${r.successCriterion}`, r.verification.status, `${r.evidence} · ${r.verification.evaluation || "evaluation pending"} · ${r.verification.cohort ? JSON.stringify(r.verification.cohort) : "cohort unknown"}`)).join("") || empty("No retained action; effectiveness unknown.")}
    <p class="quality-note">${text(audit.limits)}</p>
  </article>`;
}
function renderQuality() {
  const tasks = Object.entries(snapshot.accountability?.tasks || {});
  const audits = snapshot.accountability?.audits || [];
  const scoped = tasks.filter(
    ([id]) => !filters["filter-task"] || id === filters["filter-task"],
  );
  const taskPage = pageSlice(
    scoped,
    scoped.findIndex(([id]) => id === qualityTask),
    1,
  );
  qualityTask = taskPage.rows[0]?.[0] ?? "";
  const scopeOptions = tasks
    .map(
      ([id]) =>
        `<option value="${escape(id)}" ${filters["filter-task"] === id ? "selected" : ""}>${escape(id)}</option>`,
    )
    .join("");
  const cards = taskPage.rows
    .map(([id, account], index) => renderQualityTask(id, account, index))
    .join("");
  const auditList = audits
    .filter(
      (audit) =>
        !filters["filter-task"] || audit.taskId === filters["filter-task"],
    )
    .map(renderQualityAudit)
    .join("");
  return `<div class="quality-view">
    <section class="quality-caveat" aria-label="Quality and audit scope">
      <div class="quality-caveat-copy">${qualityIcon("info", "warning")}<p>Findings are not rejection decisions; severity is ordinal, not a score. Empty evidence is unknown, never bug-free. Audit actions require later verification; pending is not success.</p></div>
      <div class="quality-scope"><label for="filter-task">TASK</label><select id="filter-task"><option value="">All</option>${scopeOptions}</select></div>
    </section>
    ${scoped.length > 1 ? pagerFooter("quality-tasks", `Task ${taskPage.page + 1} of ${scoped.length}`, taskPage.page, taskPage.pageCount, 1) : ""}
    ${cards || empty("No selected task projection.")}
    ${auditList ? `<section aria-labelledby="quality-audits-title"><h2 id="quality-audits-title" class="section-title quality-section-title">Audit cases &amp; improvement effectiveness</h2><div class="quality-audit-list">${auditList}</div></section>` : ""}
  </div>`;
}
/** Locate a recorded terminal in the observed inventory without inferring identity from its address. */
function locateLink(link, sources) {
  for (const { state: health, observation } of sources) {
    if (!observation || (link.core && link.core !== observation.coreExternalId))
      continue;
    const pane = observation.panes?.find((p) => p.terminal === link.terminal);
    const terminal = observation.terminals?.find(
      (t) => t.address === link.terminal,
    );
    if (!pane || !terminal) continue;
    if (link.incarnation && String(terminal.created_ms) !== link.incarnation)
      continue;
    const confirmed =
      Boolean(link.incarnation) ||
      (Number.isInteger(link.pid) && terminal.foreground?.pid === link.pid);
    return {
      pane,
      terminal,
      observedAt: observation.lastObservedAt,
      match: `${confirmed ? (link.incarnation ? "terminal incarnation matched" : "foreground PID matched") : "address only · session not confirmed"}${health === "healthy" ? "" : " · last known inventory"}`,
    };
  }
  return null;
}
const observerReady = ({ state, observation }) =>
  state === "healthy" &&
  observation?.reconciliation === "reconciled" &&
  observation.terminalHealth === "healthy" &&
  observation.topologyHealth === "healthy";
/** Active tasks whose attached dispatches have no located terminal. Without a ready observer of the same Core the result is unverified, never missing. */
function checkActiveTerminals() {
  const ready = available("observations").filter(observerReady);
  const missing = new Set(),
    unverified = new Set();
  for (const task of available("tasks")) {
    if (task.state !== "active") continue;
    const links = detail("links").filter(
      (l) =>
        l.task_id === task.id && l.source === "dispatch" && !l.detached_at,
    );
    if (!links.length || links.some((l) => locateLink(l, ready))) continue;
    const covered = links.every((l) =>
      ready.some(({ observation }) => observation.coreExternalId === l.core),
    );
    (covered ? missing : unverified).add(task.id);
  }
  return { missing, unverified };
}
function renderTopology() {
  const sources = available("observations"),
    links = detail("links"),
    gaps = detail("gaps");
  const observed =
    sources
      .map((source, index) => {
        const state = source.observation;
        const records = state?.panes || [];
        const terminals = new Map(
          (state?.terminals || []).map((t) => [t.address, t]),
        );
        const status = `${source.state || "unknown"} · terminal ${state?.terminalHealth || "unknown"} · document ${state?.topologyHealth || "unknown"} · reconciliation ${state?.reconciliation || "unknown"}`;
        const rows = records
          .slice(0, 256)
          .map((pane) => {
            const terminal = terminals.get(pane.terminal);
            return `<tr><td><code>${text(pane.workspace)}</code></td><td><code>${text(pane.tab)}</code></td><td><code>${text(pane.id)}</code></td><td>${text(pane.content)}${pane.terminal ? ` · ${text(pane.terminal)}` : ""}${terminal ? `<br><span class="muted">${text(terminal.state)}${terminal.status?.state ? ` · ${text(terminal.status.app)} ${text(terminal.status.state)}` : ""}</span>` : ""}</td></tr>`;
          });
        return `<article class="card full"><h2>Herdr observed inventory · ${text(state?.machineId)}</h2><p class="muted">Read-only, partial source evidence; ${text(status)}. Core ${text(state?.coreId)} · document version ${text(state?.documentVersion)} · terminal sequence ${text(state?.terminalSequence)} · last observed ${text(state?.lastObservedAt)}. These panes are not workflow mappings or provider executions.</p>${table(["Workspace", "Tab", "Observed pane", "Content / terminal address"], rows, { key: `topology-inventory-${index}`, label: "Herdr observed inventory" })}${records.length > 256 ? `<p class="muted">Showing 256 of ${records.length} observed panes.</p>` : ""}${source.issue ? row("Source issue", source.issue) : ""}</article>`;
      })
      .join("") ||
    empty("No Herdr observer configured; observed inventory unavailable.");
  const states = new Map(available("tasks").map((t) => [t.id, t.state]));
  const { missing, unverified } = checkActiveTerminals();
  const record = (l) =>
    `<td><code>${text(l.task_id)}</code><br><span class="muted">task ${text(states.get(l.task_id))} · ${text(l.source)}${l.role ? ` · ${text(l.role)}` : ""}${l.detached_at ? " · detached" : ""}</span></td>`;
  const address = (l) =>
    `${text(l.terminal)} / ${text(l.provider)}${l.attempt_state ? `<br><span class="muted">dispatch attempt ${text(l.attempt_state)}</span>` : ""}`;
  const mapped = [],
    active = [],
    history = [];
  for (const l of links) {
    const found = locateLink(l, sources);
    if (found)
      mapped.push(
        `<tr>${record(l)}<td><code>${text(found.pane.id)}</code><br><span class="muted">${text(found.pane.workspace)} / ${text(found.pane.tab)}</span></td><td>${address(l)}</td><td>${badge(found.match)}</td></tr>`,
      );
    else {
      const cells = `${record(l)}<td>${address(l)}</td><td>${text(l.recorded_at)}</td>`;
      const current = l.source === "dispatch" && !l.detached_at;
      if (current && missing.has(l.task_id))
        active.push(`<tr>${cells}<td>${badge("needs checking")}</td></tr>`);
      else if (current && unverified.has(l.task_id))
        active.push(`<tr>${cells}<td>${badge("observer not ready")}</td></tr>`);
      else history.push(`<tr>${cells}</tr>`);
    }
  }
  const gapRows = gaps.map(
    (g) =>
      `<tr><td><code>${text(g.core_id)}</code></td><td>${g.started_at ? text(g.started_at) : "unknown · previous connection has no recorded end"}</td><td>${g.ended_at ? text(g.ended_at) : badge("open")}</td></tr>`,
  );
  return `<div class="diagnostics" data-scroll-key="diagnostics"><h2 class="section-title">Recorded workflow mappings</h2><p class="muted">Dispatched and observed OMP sessions whose recorded terminal is in the inventory below. An observed session shows the task it started with. An absent mapping cannot establish an offline terminal.</p>${table(["Task / source", "Pane", "Terminal / provider", "Match evidence"], mapped, { key: "topology-mappings", label: "Recorded workflow mappings" })}<h2 class="section-title">Active tasks without a located terminal</h2><p class="muted">Attached dispatches with no matching pane. This is a prompt to check, not proof that a terminal is offline.</p>${active.length ? table(["Task / source", "Terminal / provider", "Recorded at", "Check"], active, { key: "topology-active", label: "Active tasks without a located terminal" }) : empty("No active dispatched task is missing a terminal in this projection.")}<details data-detail="history"><summary>Other unmatched records · ${num(history.length)}</summary><p class="muted">Observed sessions, detached dispatches and records of tasks that are not active or have another located terminal.</p>${table(["Task / source", "Terminal / provider", "Recorded at"], history, { key: "topology-history", label: "Other unmatched records" })}</details><details data-detail="inventory"><summary>Observed Core / App inventory</summary>${observed}</details><details data-detail="gaps"><summary>Observation gaps · ${num(gaps.length)}</summary><p class="muted">Intervals without a Core connection, including daemon restarts.</p>${gapRows.length ? table(["Core", "Started", "Ended"], gapRows, { key: "topology-gaps", label: "Observation gaps" }) : empty("No connection gap recorded.")}</details></div>`;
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
  const eventsEl = document.querySelector(".task-events");
  const provEl = document.querySelector(".task-provenance-scroll");
  const eventsScroll = eventsEl?.scrollTop;
  const provScroll = provEl?.scrollTop;
  const opened = new Set(
    [...(provEl?.querySelectorAll("details[open]") || [])].map((el) => el.dataset.detail),
  );

  const template = document.createElement("template");
  template.innerHTML = html;
  const next = template.content.querySelector(".task-detail");
  const options = next.querySelector("#task-picker");
  const ids = (select) =>
    [...select.options].map((option) => option.value).join("\n");
  if (ids(picker) !== ids(options)) picker.replaceChildren(...options.children);
  picker.value = selectedTask;
  const current = picker.closest(".task-detail");
  current
    .querySelector(".task-meta")
    .replaceWith(next.querySelector(".task-meta"));
  const [context, ...body] = current.children;
  body.forEach((element) => element.remove());
  context.after(...[...next.children].slice(1));

  document.querySelectorAll(".task-provenance-scroll details").forEach((el) => {
    el.open = opened.has(el.dataset.detail);
  });
  if (eventsScroll && document.querySelector(".task-events")) {
    document.querySelector(".task-events").scrollTop = eventsScroll;
  }
  if (provScroll && document.querySelector(".task-provenance-scroll")) {
    document.querySelector(".task-provenance-scroll").scrollTop = provScroll;
  }
}
function render() {
  if (!snapshot) return;
  $("cursor").textContent = `Journal cursor ${snapshot.cursor}`;
  $("freshness").textContent =
    `Freshness ${snapshot.coverage?.freshness || "unknown"}`;
  const accounting = snapshot.coverage?.usage || "unknown";
  const audit = snapshot.coverage?.qualityAudit || "unknown";
  $("evidence-state").textContent = `Usage ${accounting} · Audit ${audit}`;
  $("evidence-state").className =
    tone(accounting) === tone(audit) ? tone(audit) : "partial";
  $("coverage").textContent =
    `Topology ${snapshot.coverage?.topology || "unknown"} · Herdr ${
      available("observations")
        .map((source) => source.state)
        .join(", ") || "unavailable"
    }${snapshot.coverage?.truncated ? " · projection truncated" : ""}`;
  const html = {
    overview: renderOverview,
    tasks: renderTasks,
    usage: renderUsage,
    quality: renderQuality,
    topology: renderTopology,
    decisions: renderDecisions,
  }[view]();
  const picker =
    view === "tasks" && available("tasks").length ? $("task-picker") : null;
  if (picker) return patchTasks(picker, html);
  const active = document.activeElement;
  const activeId = active?.id;
  const selectionStart =
    typeof active?.selectionStart === "number" ? active.selectionStart : null;
  const selectionEnd =
    typeof active?.selectionEnd === "number" ? active.selectionEnd : null;
  const traces = new Map(
    [...document.querySelectorAll("[data-scroll-key]")].map((el) => [
      el.dataset.scrollKey,
      {
        top: el.scrollTop,
        open: new Set(
          [...el.querySelectorAll("details[open]")].map((d) => d.dataset.detail),
        ),
      },
    ]),
  );
  $("content").innerHTML = html;
  document.querySelectorAll("[data-scroll-key]").forEach((el) => {
    const previous = traces.get(el.dataset.scrollKey);
    if (!previous) return;
    el.querySelectorAll("details").forEach((d) => {
      d.open = previous.open.has(d.dataset.detail);
    });
    el.scrollTop = previous.top;
  });
  document
    .querySelectorAll('#content select[id^="filter-"]')
    .forEach((select) =>
      select.addEventListener("change", (e) => {
        filters[e.target.id] = e.target.value;
        usagePages.samples = 0;
        usagePages.time = 0;
        render();
      }),
    );
  $("task-picker")?.addEventListener("change", (e) => {
    selectedTask = e.target.value;
    render();
  });
  if (activeId) {
    const field = $(activeId);
    if (field && field !== $("content")) {
      field.focus?.({ preventScroll: true });
      if (
        selectionStart !== null &&
        typeof field.setSelectionRange === "function"
      ) {
        try {
          field.setSelectionRange(
            selectionStart,
            selectionEnd ?? selectionStart,
          );
        } catch {}
      }
    }
  }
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
    $("connection").textContent =
      `Connected · freshness ${snapshot.coverage?.freshness || "unknown"}`;
    const health =
      view === "usage" ? document.querySelector(".usage-time-scroll") : null;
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
  const toolButton = event.target.closest("[data-quality-tool]");
  if (toolButton) {
    const state = qualityState(toolButton.dataset.qualityTool);
    state.tool = toolButton.dataset.toolFilter || "all";
    state.page = 0;
    render();
    return;
  }
  const pageButton = event.target.closest("[data-page-list]");
  if (pageButton && !pageButton.disabled) {
    const list = pageButton.dataset.pageList;
    const page = Number(pageButton.dataset.pageIndex);
    if (Number.isSafeInteger(page) && page >= 0) {
      if (list === "usage-samples") usagePages.samples = page;
      else if (list === "usage-time") usagePages.time = page;
      else if (list === "quality-tasks")
        qualityTask = Object.keys(snapshot.accountability?.tasks || {})[page] ?? "";
      else if (list.startsWith("list:")) listPages[list] = page;
      else if (list.startsWith("quality:")) {
        qualityState(list.slice("quality:".length)).page = page;
      }
      render();
    }
    return;
  }
  const button = event.target.closest("[data-open-view]");
  if (button)
    document
      .querySelector(`nav [data-view="${button.dataset.openView}"]`)
      ?.click();
  const copyButton = event.target.closest("[data-copy]");
  if (copyButton) {
    navigator.clipboard.writeText(copyButton.dataset.copy).then(
      () => (copyButton.textContent = "Copied"),
      () => (copyButton.textContent = "Copy failed"),
    );
    return;
  }
  const provenanceBtn = event.target.closest("[data-provenance-filter]");
  if (provenanceBtn) {
    const taskId = provenanceBtn.getAttribute("data-task-id");
    const val = provenanceBtn.getAttribute("data-provenance-filter");
    if (taskId) {
      provenanceFilters[taskId] = val;
      render();
    }
    return;
  }
});
$("content").addEventListener("input", (event) => {
  const input = event.target.closest?.("[data-quality-search]");
  if (!input) return;
  const state = qualityState(input.dataset.qualitySearch);
  state.query = input.value;
  state.page = 0;
  render();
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
