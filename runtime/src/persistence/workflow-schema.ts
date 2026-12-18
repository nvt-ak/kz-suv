export const WORKFLOW_SCHEMA = `
CREATE TABLE workflows (id TEXT PRIMARY KEY, state TEXT NOT NULL, revision TEXT) STRICT;
CREATE TABLE tasks (
 id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id),
 state TEXT NOT NULL, brief_revision TEXT, accepting_lead TEXT
) STRICT;
CREATE TABLE workflow_checkpoints (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
 revision TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE reviews (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
 candidate_revision TEXT NOT NULL, reviewer_identity TEXT NOT NULL,
 verdict TEXT NOT NULL, evidence_event_id TEXT REFERENCES events(event_id)
) STRICT;
CREATE TABLE approvals (
 id TEXT PRIMARY KEY, task_id TEXT REFERENCES tasks(id), actor_identity TEXT NOT NULL,
 action TEXT NOT NULL, scope TEXT NOT NULL, revision TEXT NOT NULL,
 granted_at TEXT NOT NULL, revoked_at TEXT
) STRICT;
CREATE TABLE rooms (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id),
 lifecycle TEXT NOT NULL CHECK(lifecycle IN('created','active','suspended','blocked','completed','archived')),
 coordinator_id TEXT, coordinator_generation INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE room_members (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id),
 provider_session_id TEXT REFERENCES provider_sessions(id), actual_identity TEXT NOT NULL,
 role TEXT NOT NULL, attached_at TEXT NOT NULL, detached_at TEXT
) STRICT;
CREATE TABLE resource_ownership (
 id TEXT PRIMARY KEY, resource_key TEXT NOT NULL, room_id TEXT NOT NULL REFERENCES rooms(id),
 mode TEXT NOT NULL CHECK(mode IN('read','write')), state TEXT NOT NULL,
 fence_token INTEGER NOT NULL CHECK(fence_token > 0), lease_until TEXT,
 owner_identity TEXT, disposition_evidence TEXT
) STRICT;
CREATE UNIQUE INDEX one_active_resource_writer ON resource_ownership(resource_key)
 WHERE mode='write' AND state IN('held','unknown_writer','quarantined');
CREATE TABLE room_resources (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id),
 ownership_id TEXT NOT NULL REFERENCES resource_ownership(id),
 ownership_mode TEXT NOT NULL, lease_until TEXT, fence_token INTEGER NOT NULL
) STRICT;
CREATE TABLE room_dependencies (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id),
 depends_on_room_id TEXT NOT NULL REFERENCES rooms(id),
 kind TEXT NOT NULL CHECK(kind IN('integration','review','handoff')),
 CHECK(room_id != depends_on_room_id), UNIQUE(room_id,depends_on_room_id,kind)
) STRICT;
CREATE TABLE commands (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id),
 idempotency_key TEXT NOT NULL, state TEXT NOT NULL, authority_revision TEXT NOT NULL,
 target_session_id TEXT REFERENCES terminal_sessions(id), target_incarnation TEXT,
 attempt_marker_event_id TEXT REFERENCES events(event_id), created_at TEXT,
 UNIQUE(room_id,idempotency_key)
) STRICT;
CREATE TABLE workflow_triggers (
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
 dedup_key TEXT NOT NULL UNIQUE, command_id TEXT REFERENCES commands(id), observed_at TEXT NOT NULL
) STRICT;
CREATE TABLE daemon_ownership (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), owner_identity TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0), fence_token TEXT NOT NULL,
 lease_until TEXT, dispatch_enabled INTEGER NOT NULL DEFAULT 0 CHECK(dispatch_enabled IN(0,1))
) STRICT;
`;
