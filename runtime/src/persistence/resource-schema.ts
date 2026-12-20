export const RESOURCE_SCHEMA = `
CREATE TABLE resource_definitions (
 resource_key TEXT PRIMARY KEY, kind TEXT NOT NULL, identity TEXT NOT NULL CHECK(json_valid(identity))
) STRICT;
CREATE TABLE resource_bindings (
 ownership_id TEXT PRIMARY KEY REFERENCES resource_ownership(id),
 coordinator_generation INTEGER NOT NULL, writer TEXT NOT NULL,
 terminal TEXT NOT NULL, incarnation TEXT NOT NULL, run_evidence TEXT NOT NULL
) STRICT;
CREATE TABLE execution_workspaces (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), task_revision TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('code','read','docs','conversation')),
 state TEXT NOT NULL CHECK(state IN('preparing','ready','blocked','handed_over')),
 writer TEXT NOT NULL, candidate TEXT, preparation TEXT NOT NULL CHECK(json_valid(preparation)),
 evidence TEXT NOT NULL
) STRICT;
CREATE TABLE execution_workspace_resources (
 workspace_id TEXT NOT NULL REFERENCES execution_workspaces(id),
 ownership_id TEXT NOT NULL REFERENCES resource_ownership(id),
 PRIMARY KEY(workspace_id,ownership_id)
) STRICT;
CREATE TABLE resource_handovers (
 id INTEGER PRIMARY KEY, prior_ownership_id TEXT NOT NULL REFERENCES resource_ownership(id),
 next_ownership_id TEXT REFERENCES resource_ownership(id), disposition TEXT NOT NULL,
 verifier TEXT NOT NULL, evidence TEXT NOT NULL, acknowledgment TEXT NOT NULL,
 recorded_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
`;
