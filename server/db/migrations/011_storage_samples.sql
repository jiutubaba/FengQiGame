-- 仅记录服务器自身容量，不存地图、玩家或 SQL。
CREATE TABLE IF NOT EXISTS system_storage_samples (
  sampled_date DATE PRIMARY KEY,
  database_bytes BIGINT NOT NULL CHECK(database_bytes >= 0),
  sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
