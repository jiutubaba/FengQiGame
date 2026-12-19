// 点击项目时优先选择可操作的业务页，显式的受限深链接仍由页面门禁处理。
const sections = [
  ["metrics", "metrics.view"],
  ["players", "players.view"],
  ["risk", "risk.view"],
  ["feedback", "feedback.view"],
  ["leaderboards", "leaderboards.view"],
  ["gifts", "gifts.manage"],
  ["anchors", "anchors.manage"],
  ["points", "points.manage"],
  ["logs", "logs.view"],
  ["files", "files.manage"],
  ["api-keys", "api_keys.manage"],
  ["config", "map.view"],
];

export function mapLandingPath(map, isAdmin, preferred) {
  const can = (permission) => isAdmin || map.permissions?.includes(permission);
  const base = "/maps/" + map.id + "/";
  if (!can("map.view")) return "/maps";
  if (
    preferred?.startsWith("analysis-") &&
    can("metrics.view") &&
    map.analyticsFeatures?.includes(preferred.slice(9))
  )
    return base + preferred;
  const allowed = sections.filter(([, permission]) => can(permission));
  const page = allowed.find(([key]) => key === preferred) || allowed[0];
  return base + page[0];
}
