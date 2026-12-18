export const PROVENANCE_SCHEMA = `
CREATE TABLE usage_observations (
 id TEXT PRIMARY KEY, provider TEXT NOT NULL, provider_session_id TEXT REFERENCES provider_sessions(id),
 task_id TEXT REFERENCES tasks(id), source_identity TEXT, observed_at TEXT NOT NULL,
 semantics TEXT NOT NULL CHECK(semantics IN('delta','cumulative','unknown')),
 input_tokens INTEGER CHECK(input_tokens>=0), output_tokens INTEGER CHECK(output_tokens>=0),
 cache_read_tokens INTEGER CHECK(cache_read_tokens>=0), cache_write_tokens INTEGER CHECK(cache_write_tokens>=0),
 price_revision TEXT, cost_amount REAL, currency TEXT, evidence_event_id TEXT REFERENCES events(event_id),
 UNIQUE(provider,provider_session_id,source_identity)
) STRICT;
CREATE UNIQUE INDEX usage_unbound_source ON usage_observations(provider,source_identity)
 WHERE provider_session_id IS NULL AND source_identity IS NOT NULL;
CREATE TABLE task_intervals (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
 kind TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE quality_findings (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), candidate_revision TEXT NOT NULL,
 severity TEXT NOT NULL, status TEXT NOT NULL, author_identity TEXT NOT NULL,
 evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE assessment_decisions (
 id TEXT PRIMARY KEY, finding_id TEXT REFERENCES quality_findings(id), task_id TEXT REFERENCES tasks(id),
 assessor_identity TEXT NOT NULL, verdict TEXT NOT NULL, rationale TEXT NOT NULL,
 candidate_revision TEXT NOT NULL, decided_at TEXT NOT NULL
) STRICT;
CREATE TABLE audit_cases (
 id TEXT PRIMARY KEY, task_id TEXT REFERENCES tasks(id), cause TEXT, status TEXT NOT NULL,
 opened_at TEXT NOT NULL, evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE improvement_actions (
 id TEXT PRIMARY KEY, audit_case_id TEXT NOT NULL REFERENCES audit_cases(id),
 owner_identity TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL, evaluated_at TEXT, effectiveness TEXT
) STRICT;
CREATE TABLE tool_calls (
 id TEXT PRIMARY KEY, provider_session_id TEXT REFERENCES provider_sessions(id),
 task_id TEXT REFERENCES tasks(id), tool_name TEXT NOT NULL, source_identity TEXT,
 input_reference TEXT, output_reference TEXT, observed_at TEXT,
 UNIQUE(provider_session_id,source_identity)
) STRICT;
CREATE TABLE tool_attempts (
 id TEXT PRIMARY KEY, tool_call_id TEXT NOT NULL REFERENCES tool_calls(id),
 attempt_number INTEGER NOT NULL CHECK(attempt_number>0), state TEXT NOT NULL,
 started_at TEXT, ended_at TEXT, error_category TEXT, evidence_event_id TEXT REFERENCES events(event_id),
 UNIQUE(tool_call_id,attempt_number)
) STRICT;
CREATE TABLE instruction_sources (
 id TEXT PRIMARY KEY, source_kind TEXT NOT NULL, source_reference TEXT NOT NULL,
 revision TEXT NOT NULL, content_hash TEXT, UNIQUE(source_kind,source_reference,revision)
) STRICT;
CREATE TABLE instruction_exposures (
 id TEXT PRIMARY KEY, instruction_source_id TEXT NOT NULL REFERENCES instruction_sources(id),
 provider_session_id TEXT NOT NULL REFERENCES provider_sessions(id),
 observed_at TEXT NOT NULL, visibility TEXT NOT NULL, evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE instruction_application_claims (
 id TEXT PRIMARY KEY, exposure_id TEXT REFERENCES instruction_exposures(id),
 task_id TEXT REFERENCES tasks(id), claimant_identity TEXT NOT NULL,
 claim TEXT NOT NULL, observed_at TEXT NOT NULL, evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE compliance_assessments (
 id TEXT PRIMARY KEY, claim_id TEXT NOT NULL REFERENCES instruction_application_claims(id),
 assessor_identity TEXT NOT NULL, verdict TEXT NOT NULL, rationale TEXT NOT NULL,
 evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE effectiveness_assessments (
 id TEXT PRIMARY KEY, instruction_source_id TEXT REFERENCES instruction_sources(id),
 improvement_action_id TEXT REFERENCES improvement_actions(id), assessor_identity TEXT NOT NULL,
 verdict TEXT NOT NULL, rationale TEXT NOT NULL, evidence_event_id TEXT REFERENCES events(event_id),
 CHECK(instruction_source_id IS NOT NULL OR improvement_action_id IS NOT NULL)
) STRICT;
`;
