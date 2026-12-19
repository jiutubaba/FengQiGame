import { pool, query } from "../db/index.js";
import { recentQueries } from "../db/telemetry.js";

export async function sampleStorage() {
  await query(`INSERT INTO system_storage_samples(sampled_date,database_bytes)
    SELECT today,pg_database_size(current_database())
      FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date AS today) t
     WHERE NOT EXISTS (SELECT 1 FROM system_storage_samples WHERE sampled_date=today)
    ON CONFLICT DO NOTHING`);
}

export function scheduleStorageSamples() {
  const run = () =>
    sampleStorage().catch(() => {
      process.stderr.write(
        '{"level":"warn","event":"storage_sample_failed"}\n',
      );
    });
  run();
  const timer = setInterval(run, 3600000).unref();
  return () => clearInterval(timer);
}

export async function storageStatus() {
  const [current, history] = await Promise.all([
    query(`SELECT pg_database_size(current_database()) AS bytes,
                  (SELECT COUNT(*) FROM pending_file_deletions) AS pending_files,
                  (SELECT COUNT(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock') AS blocked`),
    query(`SELECT to_char(sampled_date,'YYYY-MM-DD') AS date,database_bytes AS bytes
             FROM system_storage_samples
            WHERE sampled_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date-29
            ORDER BY sampled_date`),
  ]);
  const row = current.rows[0];
  return {
    bytes: Number(row.bytes),
    pendingFiles: Number(row.pending_files),
    blocked: Number(row.blocked),
    connections: pool.totalCount,
    waiting: pool.waitingCount,
    samples: history.rows.map(({ date, bytes }) => ({
      date,
      bytes: Number(bytes),
    })),
    queries: recentQueries(),
  };
}
