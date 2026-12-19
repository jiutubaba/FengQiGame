import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { pool } from "./index.js";

export async function migrate() {
  // 同一连接持有迁移锁，候选实例与现有服务并行运行时不重复执行。
  const client = await pool.connect();
  try {
    const lock = await client.query(
      "SELECT pg_try_advisory_lock(hashtext(current_database()), hashtext('fengqi_migrations')) AS acquired",
    );
    if (!lock.rows[0].acquired) throw new Error("其他实例正在迁移数据库");
    await client.query("SET lock_timeout = '750ms'");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    const files = (await readdir(config.migrationDir))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const appliedRows = await client.query(
      "SELECT name FROM schema_migrations",
    );
    const applied = new Set(appliedRows.rows.map((row) => row.name));

    for (const name of files) {
      if (applied.has(name)) continue;
      const sql = await readFile(path.join(config.migrationDir, name), "utf8");
      const concurrent = name.endsWith(".concurrent.sql");
      if (concurrent) {
        // 并发移除不能在事务内执行。只允许一条中断后可安全重放的语句。
        if (
          !/^DROP INDEX CONCURRENTLY IF EXISTS [a-z_][a-z_0-9]*;$/.test(
            sql.trim(),
          )
        )
          throw new Error(`不支持的并发迁移：${name}`);
      } else {
        await client.query("BEGIN");
      }
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations(name) VALUES($1)", [
          name,
        ]);
        if (!concurrent) await client.query("COMMIT");
      } catch (error) {
        if (!concurrent) await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    // 关闭这条专用连接，同时释放会话锁与超时设置。
    client.release(true);
  }
}
