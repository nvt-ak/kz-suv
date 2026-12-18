export const TOPOLOGY_SCHEMA = `
CREATE TABLE machines (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE core_instances (
  id TEXT PRIMARY KEY, machine_id TEXT NOT NULL REFERENCES machines(id),
  external_id TEXT NOT NULL, version TEXT, UNIQUE(machine_id,external_id)
) STRICT;
CREATE TABLE adapter_health (
  id TEXT PRIMARY KEY, core_instance_id TEXT REFERENCES core_instances(id),
  adapter TEXT NOT NULL, status TEXT NOT NULL, observed_at TEXT NOT NULL, reason TEXT
) STRICT;
CREATE TABLE connection_epochs (
  id TEXT PRIMARY KEY, core_instance_id TEXT NOT NULL REFERENCES core_instances(id),
  lifetime TEXT, lifetime_evidence TEXT, connected_at TEXT NOT NULL, disconnected_at TEXT
) STRICT;
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY, machine_id TEXT NOT NULL REFERENCES machines(id),
  external_id TEXT NOT NULL, name TEXT, UNIQUE(machine_id,external_id)
) STRICT;
CREATE TABLE tabs (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  external_id TEXT NOT NULL, UNIQUE(workspace_id,external_id)
) STRICT;
CREATE TABLE panes (
  id TEXT PRIMARY KEY, tab_id TEXT NOT NULL REFERENCES tabs(id),
  external_id TEXT NOT NULL, kind TEXT NOT NULL, UNIQUE(tab_id,external_id)
) STRICT;
CREATE TABLE topology_versions (
  id TEXT PRIMARY KEY, core_instance_id TEXT NOT NULL REFERENCES core_instances(id),
  version INTEGER NOT NULL, observed_at TEXT NOT NULL, UNIQUE(core_instance_id,version)
) STRICT;
CREATE TABLE terminal_sessions (
  id TEXT PRIMARY KEY, core_instance_id TEXT NOT NULL REFERENCES core_instances(id),
  external_id TEXT NOT NULL, incarnation TEXT NOT NULL, lifecycle TEXT NOT NULL DEFAULT 'unknown',
  UNIQUE(core_instance_id,external_id,incarnation)
) STRICT;
CREATE TABLE mapping_history (
  id TEXT PRIMARY KEY, pane_id TEXT NOT NULL REFERENCES panes(id),
  terminal_session_id TEXT NOT NULL REFERENCES terminal_sessions(id),
  topology_version_id TEXT NOT NULL REFERENCES topology_versions(id),
  valid_from TEXT NOT NULL, valid_until TEXT
) STRICT;
CREATE TABLE process_observations (
  id TEXT PRIMARY KEY, terminal_session_id TEXT NOT NULL REFERENCES terminal_sessions(id),
  pid INTEGER NOT NULL, process_started_at TEXT, observed_at TEXT NOT NULL, identity_evidence TEXT
) STRICT;
CREATE TABLE provider_sessions (
  id TEXT PRIMARY KEY, terminal_session_id TEXT REFERENCES terminal_sessions(id),
  provider TEXT NOT NULL, native_id TEXT NOT NULL, machine_id TEXT NOT NULL REFERENCES machines(id),
  identity_evidence TEXT NOT NULL, UNIQUE(machine_id,provider,native_id)
) STRICT;
CREATE TABLE agent_executions (
  id TEXT PRIMARY KEY, provider_session_id TEXT NOT NULL REFERENCES provider_sessions(id),
  execution_id TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, state TEXT NOT NULL,
  UNIQUE(provider_session_id,execution_id)
) STRICT;
CREATE TABLE observation_gaps (
  id TEXT PRIMARY KEY, core_instance_id TEXT NOT NULL REFERENCES core_instances(id),
  connection_epoch TEXT REFERENCES connection_epochs(id), started_at TEXT NOT NULL,
  ended_at TEXT, cause TEXT NOT NULL, confidence TEXT NOT NULL
) STRICT;
CREATE TABLE reconciliation_runs (
  id TEXT PRIMARY KEY, core_instance_id TEXT NOT NULL REFERENCES core_instances(id),
  started_at TEXT NOT NULL, completed_at TEXT, status TEXT NOT NULL, evidence TEXT
) STRICT;
`;
