export const DURABILITY_SCHEMA = `
ALTER TABLE events ADD COLUMN lifetime_evidence TEXT;
CREATE UNIQUE INDEX terminal_incarnation_identity ON terminal_sessions(id,incarnation);
CREATE TABLE command_attempts (
 id TEXT PRIMARY KEY,
 command_id TEXT NOT NULL REFERENCES commands(id),
 marker_event_id TEXT NOT NULL UNIQUE REFERENCES events(event_id),
 target_session_id TEXT NOT NULL REFERENCES terminal_sessions(id),
 target_incarnation TEXT NOT NULL,
 run_evidence TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN('unresolved','uncertain','resolved')),
 created_at TEXT NOT NULL,
 FOREIGN KEY(target_session_id,target_incarnation) REFERENCES terminal_sessions(id,incarnation)
) STRICT;
CREATE INDEX unresolved_command_attempts ON command_attempts(state) WHERE state != 'resolved';
`;
