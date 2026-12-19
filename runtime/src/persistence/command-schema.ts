export const COMMAND_SCHEMA = `
CREATE TABLE command_records (
 command_id TEXT PRIMARY KEY REFERENCES commands(id),
 contract TEXT NOT NULL CHECK(json_valid(contract)),
 delivery TEXT NOT NULL DEFAULT 'prepared' CHECK(delivery IN('prepared','submitted','acknowledged','uncertain')),
 execution TEXT NOT NULL DEFAULT 'unknown' CHECK(execution IN('unknown','execution_observed','completed','failed')),
 updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE command_outcomes (
 id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES command_attempts(id),
 delivery TEXT CHECK(delivery IN('acknowledged')),
 execution TEXT CHECK(execution IN('execution_observed','completed','failed')),
 evidence TEXT NOT NULL, observed_at TEXT NOT NULL,
 CHECK(delivery IS NOT NULL OR execution IS NOT NULL)
) STRICT;
CREATE TABLE trigger_records (
 dedup_key TEXT PRIMARY KEY, contract TEXT NOT NULL CHECK(json_valid(contract)),
 command_id TEXT NOT NULL UNIQUE REFERENCES commands(id)
) STRICT;
`; 
