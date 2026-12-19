// 只保留最近 15 个自然分钟的计数，绝不记录 SQL、参数、账号或客户端标识。
const buckets = new Map();
const slowMs = 250;
const minute = () => Math.floor(Date.now() / 60_000);

export async function timedQuery(executor, sql, values) {
  const start = performance.now();
  let failed = false;
  try {
    return await executor.query(sql, values);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    const elapsed = performance.now() - start;
    const key = minute();
    if (!buckets.has(key)) {
      for (const old of buckets.keys())
        if (old <= key - 15 || old > key) buckets.delete(old);
      buckets.set(key, { total: 0, slow: 0, failed: 0, maxMs: 0 });
    }
    const sample = buckets.get(key);
    sample.total++;
    if (failed) sample.failed++;
    if (elapsed >= slowMs) sample.slow++;
    sample.maxMs = Math.max(sample.maxMs, Math.round(elapsed));
  }
}

export function recentQueries() {
  const current = minute();
  const result = { slowMs, total: 0, slow: 0, failed: 0, maxMs: 0 };
  for (const [date, sample] of buckets) {
    if (date <= current - 15 || date > current) continue;
    result.total += sample.total;
    result.slow += sample.slow;
    result.failed += sample.failed;
    result.maxMs = Math.max(result.maxMs, sample.maxMs);
  }
  return result;
}
