CREATE TABLE IF NOT EXISTS feedback_reads (
  map_id BIGINT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  response_id BIGINT NOT NULL REFERENCES feedback_responses(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (map_id, user_id, response_id)
);
CREATE INDEX IF NOT EXISTS idx_feedback_reads_response ON feedback_reads(response_id);

CREATE TABLE IF NOT EXISTS pending_file_deletions (
  map_id BIGINT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  storage_name VARCHAR(255) NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (map_id, storage_name)
);
CREATE INDEX IF NOT EXISTS idx_file_deletion_retry ON pending_file_deletions(retry_at);
