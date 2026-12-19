import { describe, expect, it } from "vitest";
import { mapLandingPath } from "../../../src/utils/workspace.js";
import {
  activityNotice,
  metricWindow,
  trendFacts,
} from "../../../src/utils/metric-window.js";

const demo = {
  id: 8,
  permissions: ["map.view", "players.view"],
  analyticsFeatures: ["choices"],
};

describe("项目入口和指标对比", () => {
  it("按角色选路，保留可用功能，过滤未启用分析", () => {
    expect(mapLandingPath(demo, false)).toBe("/maps/8/players");
    expect(mapLandingPath(demo, false, "metrics")).toBe("/maps/8/players");
    expect(mapLandingPath(demo, true, "metrics")).toBe("/maps/8/metrics");
    expect(mapLandingPath(demo, true, "analysis-choices")).toBe(
      "/maps/8/analysis-choices",
    );
    expect(mapLandingPath(demo, true, "analysis-stages")).toBe(
      "/maps/8/metrics",
    );
    expect(
      mapLandingPath({ ...demo, permissions: ["players.view"] }, false),
    ).toBe("/maps");
    expect(mapLandingPath({ ...demo, permissions: ["map.view"] }, false)).toBe(
      "/maps/8/config",
    );
  });
  it("近七天按日期截取，缺报日不填零，不把上一次快照当成上周同期", () => {
    const rows = [
      { date: "2026-10-01", a: 2 },
      { date: "2026-10-02", a: 0 },
      { date: "2026-10-09", a: 4 },
    ];
    expect(metricWindow(rows, 7)).toEqual([rows[2]]);
    expect(trendFacts(rows, { key: "a" }, true)).toMatchObject({
      peak: 4,
      count: 3,
      relative: null,
    });
    expect(
      trendFacts([rows[0], rows[2]], { key: "a" }, false).relative,
    ).toBeNull();
    expect(metricWindow([], 14)).toEqual([]);
  });
  it("留存只比较有分母的样本，变化按百分点计算", () => {
    const metric = { percentage: true, key: "rate", denominatorKey: "sample" };
    const rows = [
      { date: "2026-10-01", rate: 50, sample: 2 },
      { date: "2026-10-08", rate: 75, sample: 4 },
      { date: "2026-10-09", rate: 0, sample: 0 },
    ];
    expect(trendFacts(rows, metric, true)).toMatchObject({
      count: 2,
      points: 25,
      latest: "2026-10-08",
    });
    expect(trendFacts(rows.slice(-1), metric, true)).toBeNull();
  });
  it("只对完整前一日和连续七天基准提示显著变化", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      date: "2026-10-0" + (i + 1),
      dailyActiveUsers: i === 8 ? 1 : 100,
    }));
    expect(activityNotice(rows)).toBeNull();
    rows[7].dailyActiveUsers = 130;
    expect(activityNotice(rows)).toMatchObject({
      date: "2026-10-08",
      change: 30,
    });
    rows[7].dailyActiveUsers = 70;
    expect(activityNotice(rows).change).toBe(-30);
    rows[2].date = "2026-09-30";
    expect(activityNotice(rows)).toBeNull();
  });
});
