import { lstat, rm } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { query, transaction } from "../db/index.js";

// 只回收由上传接口分配的物理文件名。永不递归，也不跟随目录链接。
const storagePattern =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?:\.[^/\\:\x00-\x1f]{0,16})?$/i;

async function removePhysicalFile(mapId, name) {
  if (!Number.isSafeInteger(mapId) || mapId < 1 || !storagePattern.test(name))
    throw new Error("不安全的上传文件标识");
  const directory = path.join(config.uploadDir, `map-${mapId}`);
  try {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error("不安全的上传目录");
    await rm(path.join(directory, name), { force: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export async function cleanupDeletedFiles(mapId, names) {
  if (!names.length) return 0;
  return transaction(
    async (client) => {
      const { rows } = await client.query(
        `SELECT d.storage_name,
              EXISTS (SELECT 1 FROM map_files f
                       WHERE f.map_id=d.map_id AND f.storage_name=d.storage_name) AS in_use
         FROM pending_file_deletions d
        WHERE d.map_id=$1 AND d.storage_name=ANY($2::text[])
        ORDER BY d.storage_name FOR UPDATE`,
        [mapId, names],
      );
      const done = [],
        failed = [];
      for (const row of rows) {
        try {
          if (!row.in_use) await removePhysicalFile(mapId, row.storage_name);
          done.push(row.storage_name);
        } catch {
          failed.push(row.storage_name);
        }
      }
      if (done.length)
        await client.query(
          "DELETE FROM pending_file_deletions WHERE map_id=$1 AND storage_name=ANY($2::text[])",
          [mapId, done],
        );
      if (failed.length)
        await client.query(
          `UPDATE pending_file_deletions
          SET attempts=attempts+1,
              retry_at=NOW()+LEAST(attempts+1,12)*INTERVAL '5 minutes'
        WHERE map_id=$1 AND storage_name=ANY($2::text[])`,
          [mapId, failed],
        );
      return failed.length;
    },
    { mapId },
  );
}

export async function retryPendingFiles() {
  const pending = await query(
    `SELECT map_id, array_agg(storage_name) AS names
       FROM (SELECT map_id,storage_name FROM pending_file_deletions
              WHERE retry_at<=NOW() ORDER BY retry_at LIMIT 64) due
      GROUP BY map_id`,
  );
  for (const { map_id, names } of pending.rows) {
    const failed = await cleanupDeletedFiles(Number(map_id), names);
    if (failed)
      process.stderr.write(
        JSON.stringify({
          level: "warn",
          event: "file_cleanup_pending",
          mapId: Number(map_id),
          failed,
        }) + "\n",
      );
  }
}

export function scheduleFileCleanup() {
  let stopped = false;
  let timer;
  const run = async () => {
    try {
      await retryPendingFiles();
    } catch {
      process.stderr.write(
        '{"level":"error","event":"file_cleanup_unavailable"}\n',
      );
    }
    if (!stopped) timer = setTimeout(run, 300_000).unref();
  };
  timer = setTimeout(run, 10_000).unref();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
