const day = (key) => Date.parse(key + "T00:00:00Z") / 86400000;

export function metricWindow(rows, period) {
  if (!rows?.length) return [];
  const end = day(rows.at(-1).date);
  return rows.filter(
    (row) => day(row.date) > end - period && day(row.date) <= end,
  );
}

// 快照不补零，零分母也不参与极值和比较。完整日期才可计算相邻变化。
export function trendFacts(rows, metric, automatic) {
  const valid = rows.filter(
    (r) =>
      r[metric.key] != null &&
      (!metric.percentage ||
        !automatic ||
        Number(r[metric.denominatorKey]) > 0),
  );
  if (!valid.length) return null;
  const value = (row) => Number(row[metric.key]);
  const last = valid.at(-1);
  const previousWeek = valid.find((r) => day(r.date) === day(last.date) - 7);
  const peak = valid.reduce(
    (top, row) => (value(row) > value(top) ? row : top),
    valid[0],
  );
  const relative =
    previousWeek && value(previousWeek) > 0
      ? (value(last) / value(previousWeek) - 1) * 100
      : null;
  return {
    peak: value(peak),
    peakDay: peak.date,
    count: valid.length,
    latest: last.date,
    relative,
    points:
      metric.percentage && previousWeek
        ? value(last) - value(previousWeek)
        : null,
  };
}

// 使用最近一个已结束的自然日，避免将今天的部分数据当作下跌。
export function activityNotice(rows) {
  const complete = rows?.slice(-9, -1);
  if (complete?.length !== 8) return null;
  if (
    complete.some(
      (row, i) =>
        row.dailyActiveUsers == null ||
        (i > 0 && day(row.date) - day(complete[i - 1].date) !== 1),
    )
  )
    return null;
  const average =
    complete.slice(0, 7).reduce((sum, row) => sum + row.dailyActiveUsers, 0) /
    7;
  if (average <= 0) return null;
  const last = complete[7],
    change = ((last.dailyActiveUsers - average) * 100) / average;
  if (Math.abs(change) < 30) return null;
  return {
    date: last.date,
    change,
    active: last.dailyActiveUsers,
    average: Math.round(average),
  };
}
