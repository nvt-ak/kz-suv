export const POLICY_SCHEMA = `
CREATE TABLE policy_plans (
 sequence INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), revision TEXT NOT NULL,
 candidate TEXT NOT NULL, author TEXT NOT NULL, accepting_lead TEXT, source TEXT NOT NULL,
 reason TEXT NOT NULL, authority_evidence TEXT NOT NULL,
 required_reviews TEXT NOT NULL CHECK(json_valid(required_reviews)),
 UNIQUE(task_id,revision)
) STRICT;
CREATE TABLE policy_reviews (
 sequence INTEGER PRIMARY KEY, plan_sequence INTEGER NOT NULL REFERENCES policy_plans(sequence),
 obligation TEXT NOT NULL, reviewer TEXT NOT NULL, verdict TEXT NOT NULL CHECK(verdict IN('pass','fail')),
 evidence TEXT NOT NULL, recorded_at TEXT NOT NULL
) STRICT;
CREATE TABLE policy_grants (
 sequence INTEGER PRIMARY KEY, id TEXT NOT NULL, revision TEXT NOT NULL, task_id TEXT NOT NULL REFERENCES tasks(id),
 resource TEXT NOT NULL, action TEXT NOT NULL, candidate TEXT NOT NULL, plan_revision TEXT NOT NULL,
 task_revision TEXT NOT NULL, activation_evidence TEXT NOT NULL, capability_evidence TEXT NOT NULL,
 terminal TEXT NOT NULL, incarnation TEXT NOT NULL, run_evidence TEXT NOT NULL,
 issuer TEXT NOT NULL, evidence TEXT NOT NULL, expires_at TEXT NOT NULL, recorded_at TEXT NOT NULL,
 revoked_at TEXT, UNIQUE(id,revision)
) STRICT;
CREATE INDEX policy_grant_scope ON policy_grants(task_id,resource);
CREATE TABLE policy_approvals (
 grant_sequence INTEGER PRIMARY KEY REFERENCES policy_grants(sequence),
 actor TEXT NOT NULL, evidence TEXT NOT NULL, expires_at TEXT NOT NULL, recorded_at TEXT NOT NULL
) STRICT;
CREATE TABLE policy_commands (
 command_id TEXT PRIMARY KEY REFERENCES commands(id), grant_sequence INTEGER NOT NULL REFERENCES policy_grants(sequence),
 state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN('queued','admitted','write_started','cancelled'))
) STRICT;
CREATE INDEX policy_command_grant ON policy_commands(grant_sequence,state);
CREATE TABLE policy_decisions (
 sequence INTEGER PRIMARY KEY, command_id TEXT NOT NULL REFERENCES commands(id),
 boundary TEXT NOT NULL CHECK(boundary IN('admission','final')),
 allowed INTEGER NOT NULL CHECK(allowed IN(0,1)), reason TEXT NOT NULL, recorded_at TEXT NOT NULL
) STRICT;
CREATE TABLE policy_stops (
 sequence INTEGER PRIMARY KEY, grant_sequence INTEGER NOT NULL UNIQUE REFERENCES policy_grants(sequence),
 cutoff INTEGER NOT NULL,
 actor TEXT NOT NULL, evidence TEXT NOT NULL, stop_requested TEXT NOT NULL, dispatch_fenced TEXT NOT NULL
) STRICT;
CREATE TABLE policy_stop_workers (
 stop_sequence INTEGER NOT NULL REFERENCES policy_stops(grant_sequence),
 terminal TEXT NOT NULL, incarnation TEXT NOT NULL, run_evidence TEXT NOT NULL,
 evidence TEXT, confirmed_at TEXT,
 PRIMARY KEY(stop_sequence,terminal,incarnation,run_evidence)
) STRICT;
CREATE TABLE policy_resumptions (
 stop_sequence INTEGER NOT NULL REFERENCES policy_stops(grant_sequence),
 grant_sequence INTEGER NOT NULL REFERENCES policy_grants(sequence),
 room TEXT NOT NULL REFERENCES rooms(id), coordinator_generation INTEGER NOT NULL, daemon_generation INTEGER NOT NULL,
 reconciliation TEXT NOT NULL, acknowledgment TEXT NOT NULL, recorded_at TEXT NOT NULL,
 PRIMARY KEY(stop_sequence,grant_sequence,room,coordinator_generation,daemon_generation)
) STRICT;
CREATE TABLE policy_unsent (
 attempt_id TEXT PRIMARY KEY REFERENCES command_attempts(id),
 reason TEXT NOT NULL, recorded_at TEXT NOT NULL
) STRICT;
`;
