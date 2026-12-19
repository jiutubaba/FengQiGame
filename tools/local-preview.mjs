import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, relative, extname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const port = 4176;
const origin = `http://${host}:${port}`;
const root = fileURLToPath(new URL("../dist/", import.meta.url));
const stamp = new Date().toISOString();
const dayKey = (offset = 0) =>
  new Date(Date.now() + 8 * 3600000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
const storage = {
  bytes: 309329920,
  connections: 4,
  waiting: 0,
  blocked: 0,
  pendingFiles: 0,
  samples: Array.from({ length: 15 }, (_, i) => ({
    date: dayKey(i - 14),
    bytes: 242000000 + i * 4500000 + (i % 3) * 1200000,
  })),
  queries: { slowMs: 250, total: 2536, slow: 3, failed: 0, maxMs: 302 },
};

const maps = [
  {
    id: 1,
    name: "沧澜",
    platform: "kk",
    cumulativeUsers: 12840,
    totalGameCount: 73456,
  },
  {
    id: 2,
    name: "血液锦标赛2",
    platform: "kk",
    cumulativeUsers: 8650,
    totalGameCount: 42108,
  },
  {
    id: 3,
    name: "地球前线",
    platform: "oasis_qiyuan",
    cumulativeUsers: 4280,
    totalGameCount: 18960,
  },
].map((map) => ({
  ...map,
  metricSource: "automatic",
  onlineUsers: [128, 53, 41][map.id - 1],
  dailyActiveUsers: [1172, 822, 395][map.id - 1],
  dailyNewUsers: [104, 69, 37][map.id - 1],
  pendingRisk: map.id === 1 ? 1 : 0,
  unreadFeedback: map.id === 1 ? 1 : 0,

  description: "本地界面预览，全部为合成示例数据。",
  ownerName: "演示团队",
  status: "active",
  permissions: [],
  coverPath: null,
  analyticsFeatures: ["difficulty", "choices", "stages"],
  analyticsRevision: 1,
  updatedAt: stamp,
  createdAt: "2026-09-01T00:00:00.000Z",
}));
const user = {
  id: 0,
  username: "local-preview",
  displayName: "本地演示",
  role: "admin",
  status: "active",
  profile: {},
  phone: null,
  lastLoginAt: stamp,
};
const demoUsers = [
  user,
  {
    ...user,
    id: 1,
    username: "demo-operator",
    displayName: "示例运营",
    role: "user",
    mapCount: 1,
  },
  {
    ...user,
    id: 2,
    username: "demo-viewer",
    displayName: "示例只读",
    role: "user",
    mapCount: 1,
  },
];
const demoPermissions = [
  { value: "map.view", label: "查看项目" },
  { value: "metrics.view", label: "查看项目数据" },
  { value: "players.view", label: "查看玩家" },
  { value: "players.manage", label: "管理玩家" },
];
const players = Array.from({ length: 32 }, (_, i) => ({
  id: i + 1,
  uid: `DEMO-${String(i + 1).padStart(4, "0")}`,
  name: `示例玩家 ${String(i + 1).padStart(2, "0")}`,
  level: 6 + ((i * 7) % 95),
  itemBan: i % 11 === 10,
  dataBan: false,
  rankBan: i % 13 === 12,
  lastActiveAt: new Date(Date.parse(stamp) - (i + 1) * 3600000).toISOString(),
  createdAt: stamp,
  data: {},
}));
const config = {
  version: 1,
  ranks: [],
  gifts: [],
  anchorGifts: [],
  globals: [],
  dayLimits: [],
  randomGroups: [],
  preloadCode: "",
  preloadWorkspace: {
    version: 1,
    entry: "main.lua",
    folders: [],
    files: [{ path: "main.lua", content: "-- 本地只读预览\n" }],
  },
  updatedAt: stamp,
};
const boards = [
  {
    id: 1,
    name: "示例通关积分榜",
    leaderboardKey: "demo-score",
    valueLabel: "通关积分",
    sortDirection: "desc",
    scoreUpdateMode: "realtime_best",
    enabled: true,
    entryCount: 3,
    latestPublishedAt: stamp,
    latestSnapshotCount: 3,
  },
];
const entries = players
  .slice(0, 3)
  .map((player, index) => ({
    id: index + 1,
    rank: index + 1,
    uid: player.uid,
    name: player.name,
    gameLevel: player.level,
    score: 12500 - index * 1700,
    gameCount: 18 - index * 3,
    updatedAt: stamp,
  }));
const riskRules = [
  {
    id: 1,
    ruleKey: "demo-score-limit",
    name: "示例积分异常",
    severity: "high",
    enabled: true,
  },
];
const riskEvents = [
  {
    id: 1,
    playerName: players[0].name,
    uid: players[0].uid,
    ruleName: riskRules[0].name,
    ruleKey: riskRules[0].ruleKey,
    severity: "high",
    status: "open",
    count: 2,
    occurredAt: stamp,
    itemBan: false,
    dataBan: false,
    rankBan: false,
    details: {
      sample: true,
      reason: "用于界面检查的合成事件",
      observedScore: 12500,
    },
  },
];
const demoKey = {
  id: 1,
  name: "只读示例客户端",
  token_prefix: "DEMO-NOT-A-KEY",
  token_available: false,
  permissions: ["game.archives.read", "game.leaderboards.read"],
  status: "active",
  created_at: stamp,
  last_used_at: stamp,
};
const auditRows = [
  {
    id: 1,
    created_at: stamp,
    display_name: "本地演示",
    username: "local-preview",
    action: "map.update",
    resource_type: "map",
    resource_id: "1",
    map_id: 1,
    ip: "127.0.0.1",
    details: { sample: true, changedFields: ["description"] },
  },
];
const demoGifts = [
  {
    id: 1,
    giftKey: "demo-welcome",
    name: "示例新手礼包",
    enabled: true,
    defaultValue: 1,
    entitlementCount: 3,
    description: "仅用于界面预览",
  },
];
const demoLottery = {
  id: 1,
  title: "示例周末群抽",
  description: "本地只读活动示例",
  status: "open",
  winnerCount: 5,
  participantCount: 32,
  drawAt: "2027-01-03T12:00:00.000Z",
  publicPath: "/lottery/demo-lottery",
  createdAt: stamp,
};
const feedbackResponses = [
  {
    id: 1,
    averageScore: 4.2,
    ratings: {
      onboarding: 4,
      visuals: 4,
      gameplay: 5,
      rewards: 4,
      progression: 4,
    },
    qq: "",
    wechat: "preview_only",
    isStarred: true,
    optimizationSuggestion: "示例建议：增加新手引导。",
    futureContent: "示例建议：开放新的合作挑战。",
    createdAt: stamp,
  },
];
const dimensions = Object.fromEntries(
  ["onboarding", "visuals", "gameplay", "rewards", "progression"].map((key) => [
    key,
    null,
  ]),
);
function sampleMetrics(map) {
  const curve = [
    63, 60, 65, 60, 58, 69, 68, 75, 72, 70, 73, 68, 74, 78, 69, 71, 73, 79, 88,
    81, 85, 78, 81, 89, 86, 91, 85, 90, 96, 100,
  ];
  const rows = curve.map((percent, i) => {
    const active = Math.round((map.dailyActiveUsers * percent) / 100);
    const added = Math.round(
      map.dailyNewUsers * (i === 28 ? 1.7 : percent / 100),
    );
    return {
      date: dayKey(i - curve.length + 1),
      dailyActiveUsers: active,
      dailyNewUsers: added,
      validGameCount: Math.floor(active * 0.45),
      lostUserCount: 11 + (i % 6),
      returnUserCount: 9 + (i % 8),
      onlineUsers: i === curve.length - 1 ? map.onlineUsers : 0,
      activeUserRetentionRate: 60 + (i % 9),
      activeUserRetainedCount: 600 + (i % 9) * 10,
      activeUserCohortCount: 1000,
      newUserRetentionRate: 42 + (i % 7),
      newUserRetainedCount: 42 + (i % 7),
      newUserCohortCount: 100,
      sevenDayRetentionRate: 25 + (i % 6),
      sevenDayRetainedCount: 25 + (i % 6),
      sevenDayCohortCount: 100,
      replayRate: Number(((Math.floor(active / 4) * 100) / active).toFixed(2)),
      replayUserCount: Math.floor(active / 4),
      replayCohortCount: active,
    };
  });
  let games = map.totalGameCount,
    users = map.cumulativeUsers;
  for (const row of rows.slice().reverse()) {
    row.totalGameCount = games;
    row.cumulativeUsers = users;
    games -= row.validGameCount;
    users -= row.dailyNewUsers;
  }
  return {
    source: "automatic",
    epochDate: rows[0].date,
    calculatedAt: new Date().toISOString(),
    summary: rows.at(-1),
    trends: rows,
  };
}
function json(res, status, data, pagination) {
  const body = JSON.stringify(
    status >= 400
      ? { success: false, error: data }
      : { success: true, data, ...(pagination ? { pagination } : {}) },
  );
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}
const banner = `<style>
body{padding-top:32px!important;--preview-bar:32px}.sidebar{top:32px!important}.topbar{top:32px!important}
.mobile-workspace-nav{top:calc(var(--topbar) + 32px)!important}
#local-preview-label{position:fixed;inset:0 0 auto;z-index:9999;height:32px;display:flex;align-items:center;justify-content:center;gap:12px;background:#eaf0ff;border-bottom:1px solid #cad7f7;color:#234590;font:12px/1.4 system-ui,sans-serif;overflow-x:auto;white-space:nowrap}
#local-preview-label a{color:inherit;text-decoration:underline} .landing-header{top:32px!important}
@media(max-width:680px){#local-preview-label{justify-content:flex-start;padding:0 12px}#local-preview-label>span{display:none}}
</style><aside id="local-preview-label" role="note"><strong>本地预览 · 示例数据</strong><span>只读 · 无需登录</span><a href="/maps">后台</a><a href="/">首页</a><a href="/login">登录页</a><a href="/feedback/demo-feedback">问卷</a><a href="/lottery/demo-lottery">群抽</a></aside>`;
const mime = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const server = createServer(async (req, res) => {
  try {
    if (
      req.headers.host !== `127.0.0.1:${port}` &&
      req.headers.host !== `localhost:${port}`
    ) {
      return json(res, 403, { code: "PREVIEW_HOST", message: "仅供本机预览" });
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      req.resume();
      return json(res, 405, {
        code: "PREVIEW_READ_ONLY",
        message: "本地预览使用示例数据，仅供查看，不保存更改。",
      });
    }
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (path === "/api/auth/me") {
      if (
        req.headers.referer &&
        new URL(req.headers.referer).pathname === "/login"
      )
        return json(res, 401, { message: "登录页视觉预览" });
      return json(res, 200, { user, mapAccess: [] });
    }
    if (path === "/api/public/feedback/demo-feedback")
      return json(res, 200, { projectName: "沧澜", platform: "kk" });
    if (path === "/api/public/lotteries/demo-lottery")
      return json(res, 200, {
        title: "周末福利群抽",
        description: "本地只读活动示例",
        mapName: "沧澜",
        status: "open",
        winnerCount: 5,
        participantCount: 32,
        drawAt: "2027-01-03T12:00:00.000Z",
        winners: [],
      });
    if (path === "/api/system/health")
      return json(res, 200, { status: "ok", source: "synthetic-preview" });
    if (path === "/api/maps")
      return json(
        res,
        200,
        maps.map((map) => ({
          ...map,
          lastReportedAt: new Date(
            Date.now() - [25000, 46000, 74000][map.id - 1],
          ).toISOString(),
        })),
      );
    if (path === "/api/admin/users")
      return json(
        res,
        200,
        demoUsers.filter((item) =>
          `${item.displayName} ${item.username}`.includes(
            url.searchParams.get("q") || "",
          ),
        ),
      );
    if (/^\/api\/admin\/users\/[012]\/maps$/.test(path))
      return json(
        res,
        200,
        maps.map((item, index) => ({
          ...item,
          permissions:
            index === 0
              ? [
                  "map.view",
                  "metrics.view",
                  ...(path.includes("/users/1/")
                    ? ["players.view", "players.manage"]
                    : []),
                ]
              : [],
        })),
      );
    if (path === "/api/system/audit") return json(res, 200, auditRows);
    if (path === "/api/admin/permissions")
      return json(res, 200, demoPermissions);
    if (path === "/api/admin/settings")
      return json(res, 200, {
        siteName: "本地演示",
        timezone: "Asia/Shanghai",
        supportContact: "",
        maintenanceNotice: "只读示例数据",
      });
    if (path === "/api/system/status")
      return json(res, 200, {
        users: 3,
        maps: 3,
        activeSessions: 1,
        auditEvents24h: 1,
        storage,
      });
    const match = path.match(/^\/api\/maps\/(\d+)(?:\/(.*))?$/);
    if (match) {
      const map = maps.find((item) => item.id === Number(match[1]));
      if (!map) return json(res, 404, { message: "示例项目不存在" });
      const resource = match[2] || "";
      if (!resource) return json(res, 200, map);
      if (resource === "config") return json(res, 200, config);
      if (resource === "metrics") return json(res, 200, sampleMetrics(map));
      if (resource === "players" || resource === "gifts/entitlements/players") {
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const status = url.searchParams.get("banStatus");
        let rows = players.filter(
          (p) =>
            (p.name.toLowerCase().includes(q) ||
              p.uid.toLowerCase().includes(q)) &&
            (!status ||
              (status === "normal"
                ? !p.itemBan && !p.dataBan && !p.rankBan
                : p[`${status}Ban`])),
        );
        const sort = url.searchParams.get("sortBy");
        if (["level", "lastActiveAt", "name", "uid"].includes(sort)) {
          const sign = url.searchParams.get("sortDirection") === "asc" ? 1 : -1;
          rows.sort(
            (a, b) =>
              sign * (a[sort] < b[sort] ? -1 : a[sort] > b[sort] ? 1 : 0),
          );
        }
        const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
        const limit = Math.min(
          100,
          Math.max(1, Number(url.searchParams.get("limit")) || 20),
        );
        return json(
          res,
          200,
          rows
            .slice((page - 1) * limit, page * limit)
            .map((player) => ({ ...player, entitlements: [] })),
          { page, limit, total: rows.length },
        );
      }
      if (resource === "risk/events") {
        const { status, severity, q } = Object.fromEntries(url.searchParams);
        const items = (map.pendingRisk ? riskEvents : []).filter(
          (e) =>
            (!status || status === e.status) &&
            (!severity || severity === e.severity) &&
            (e.playerName + e.uid + e.ruleName).includes(q || ""),
        );
        return json(
          res,
          200,
          {
            items,
            summary: {
              open: map.pendingRisk,
              critical: 0,
              blocked: 0,
              total: map.pendingRisk,
            },
          },
          { page: 1, limit: 20, total: items.length },
        );
      }
      if (resource === "risk/rules") return json(res, 200, riskRules);
      if (resource === "leaderboards") return json(res, 200, boards);
      if (resource === "leaderboards/1/entries")
        return json(res, 200, {
          entries: entries.filter((entry) =>
            `${entry.name} ${entry.uid}`
              .toLowerCase()
              .includes((url.searchParams.get("q") || "").toLowerCase()),
          ),
          snapshots: [{ id: 1, publishedAt: stamp, entryCount: 3 }],
        });
      if (resource === "anchors")
        return json(res, 200, [
          {
            id: 1,
            name: "示例主播",
            enabled: true,
            giftConfig: { "demo-gift": 1 },
            updatedAt: stamp,
          },
        ]);
      if (resource === "points")
        return json(res, 200, [
          {
            id: 1,
            name: "示例新手关完成",
            pointKey: "demo-onboarding",
            enabled: true,
            triggerCount: 120,
            updatedAt: stamp,
          },
        ]);
      if (resource === "logs")
        return json(res, 200, [
          {
            id: 1,
            context: "示例日志：客户端初始化完成",
            playerCount: 3,
            uploadCount: 8,
            updatedAt: stamp,
          },
        ]);
      if (resource === "files")
        return json(
          res,
          200,
          url.searchParams.get("folder")
            ? []
            : [
                {
                  id: 1,
                  kind: "folder",
                  name: "示例资源",
                  relativePath: "demo",
                  sizeBytes: 0,
                  updatedAt: stamp,
                },
                {
                  id: 2,
                  kind: "file",
                  name: "示例配置.json",
                  relativePath: "demo-config.json",
                  mimeType: "application/json",
                  sizeBytes: 20,
                  updatedAt: stamp,
                },
              ],
        );
      if (resource === "api-keys") return json(res, 200, [demoKey]);
      if (resource === "api-keys/1") return json(res, 200, demoKey);
      if (resource === "feedback")
        return json(res, 200, {
          publicPath: "/feedback/demo-feedback",
          unreadCount: map.unreadFeedback,
          responses:
            Number(url.searchParams.get("page") || 1) > 1
              ? []
              : feedbackResponses.map((item) => ({
                  ...item,
                  isRead: !map.unreadFeedback,
                })),
          summary: {
            averageScore: 4.2,
            responseCount: 1,
            dimensions: feedbackResponses[0].ratings,
          },
          pagination: {
            page: Number(url.searchParams.get("page") || 1),
            limit: 20,
            total: 1,
          },
        });
      if (resource === "gifts") return json(res, 200, demoGifts);
      if (resource === "lotteries") return json(res, 200, [demoLottery]);
      if (resource.startsWith("analytics/")) {
        const rows =
          resource === "analytics/difficulty"
            ? Array.from({ length: 10 }, (_, i) => ({
                difficulty: String(i + 1),
                selected_users: 600 - i * 43,
                cleared_users: 390 - i * 35,
                selected_count: 1000 - i * 65,
                cleared_count: 520 - i * 45,
              }))
            : resource === "analytics/choices"
              ? Array.from({ length: 8 }, (_, i) => ({
                  object_key: "level-up",
                  object_name: "升级选择",
                  position: i + 1,
                  candidate_name: `示例强化 ${i + 1}`,
                  offered: 300 + i * 20,
                  selected: 180 - i * 12,
                  offered_users: 200,
                  selected_users: 120 - i * 8,
                }))
              : Array.from({ length: 6 }, (_, i) => ({
                  object_key: `stage-${i + 1}`,
                  object_name: `第 ${i + 1} 阶段`,
                  users: 600 - i * 60,
                  successful_users: 480 - i * 50,
                  attempts: 800 - i * 70,
                  successes: 600 - i * 60,
                  failures: 80,
                  exits: 50,
                  unresolved: 70 - i * 10,
                  median_seconds: 180 + i * 60,
                }));
        return json(res, 200, {
          rows,
          versions: ["演示版本"],
          difficulties: [],
          reasons: [],
        });
      }
      if (
        [
          "leaderboards",
          "messages",
          "risk/rules",
          "gifts",
          "lotteries",
          "anchors",
          "points",
          "logs",
          "files",
          "api-keys",
        ].includes(resource)
      )
        return json(res, 200, []);
    }
    if (path.startsWith("/api/"))
      return json(res, 404, {
        code: "PREVIEW_NOT_AVAILABLE",
        message: "此功能暂未提供示例数据。",
      });
    if (path.startsWith("/assets/")) {
      const folder = resolve(root, "assets");
      const file = resolve(root, "." + decodeURIComponent(path));
      const within = relative(folder, file);
      if (within.startsWith("..") || isAbsolute(within))
        return json(res, 404, { message: "文件不存在" });
      const data = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[extname(file)] || "application/octet-stream",
        "content-length": data.length,
      });
      return res.end(req.method === "HEAD" ? undefined : data);
    }
    const html = (await readFile(resolve(root, "index.html"), "utf8")).replace(
      "<body>",
      "<body>" + banner,
    );
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : html);
  } catch {
    json(res, 404, { message: "预览资源不存在" });
  }
});
server.listen(port, host, () =>
  console.log(`本地只读示例预览：${origin}/maps`),
);
