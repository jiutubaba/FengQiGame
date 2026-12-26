import { useCallback, useEffect, useState } from "react";
import {
  NavLink,
  Navigate,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router";
import { ShieldAlert } from "lucide-react";
import { mapLandingPath } from "../utils/workspace";
import { api } from "../api/client";
import { useListRequest } from "../api/useListRequest";
import { ANALYTICS_FEATURES } from "../../shared/analytics.js";
import { useAuth } from "../auth/AuthContext";
import { lazyView } from "../components/lazyView";
import {
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  SectionHead,
} from "../components/ui";

const ResourcePanel = lazyView(() => import("./map-workspace/ResourcePanel"));
const AnalyticsPanel = lazyView(() => import("./map-workspace/AnalyticsPanel"));
const panels = {
  metrics: lazyView(() => import("./map-workspace/MetricsPanel")),
  config: lazyView(() => import("./map-workspace/ConfigPanel")),
  players: lazyView(() => import("./map-workspace/PlayersPanel")),
  leaderboards: lazyView(() => import("./map-workspace/LeaderboardsPanel")),
  risk: lazyView(() => import("./map-workspace/RiskPanel")),
  gifts: lazyView(() => import("./map-workspace/GiftsPanel")),
  feedback: lazyView(() => import("./map-workspace/FeedbackPanel")),
  anchors: ResourcePanel,
  points: ResourcePanel,
  logs: lazyView(() => import("./map-workspace/LogsPanel")),
  files: lazyView(() => import("./map-workspace/FilesPanel")),
  "api-keys": lazyView(() => import("./map-workspace/ApiKeysPanel")),
};

const sectionTitles = {
  ...Object.fromEntries(
    ANALYTICS_FEATURES.map(({ key, name, description }) => [
      `analysis-${key}`,
      [name, description, "metrics.view"],
    ]),
  ),
  metrics: ["项目数据", "", "metrics.view"],
  config: ["项目配置", "维护项目基础信息与共享配置。", "map.view"],
  players: [
    "玩家管理",
    "查询玩家、调整封禁状态并发送游戏内消息。",
    "players.view",
  ],
  leaderboards: [
    "排行榜中心",
    "维护通用榜单、查看实时排名并发布可追溯快照。",
    "leaderboards.view",
  ],
  risk: [
    "风控中心",
    "查看客户端风险事件，并联动玩家封禁状态完成处置。",
    "risk.view",
  ],
  gifts: [
    "礼包与群抽",
    "维护礼包、批量设置玩家资格并创建公开群抽活动。",
    "gifts.manage",
  ],
  feedback: [
    "反馈问卷",
    "查看综合评分、玩家建议并复制当前项目的公开问卷链接。",
    "feedback.view",
  ],
  anchors: ["主播管理", "维护地图的主播名单和专属礼包配置。", "anchors.manage"],
  points: [
    "埋点管理",
    "维护行为埋点并查看客户端累计触发次数。",
    "points.manage",
  ],
  logs: ["日志管理", "查看游戏客户端上报并自动聚合的运行日志。", "logs.view"],
  files: [
    "文件管理",
    "使用地图独立文件空间进行上传、下载和目录管理。",
    "files.manage",
  ],
  "api-keys": [
    "客户端接入",
    "创建按地图和接口权限隔离的游戏 API Key。",
    "api_keys.manage",
  ],
};

export default function MapWorkspace() {
  const { mapId, section } = useParams();
  const navigate = useNavigate();
  const { selectedMap, refreshMaps, navigationReady, mapsError } =
    useOutletContext();
  const { isAdmin } = useAuth();
  const [detail, setDetail] = useState(null);
  const [loadError, setLoadError] = useState(null);
  // 导航已含活跃项目的全部字段。只在未列出当前项目或导航失败时单独读取。
  const needsDetail = navigationReady && (!selectedMap || Boolean(mapsError));
  const map =
    needsDetail && detail?.id === Number(mapId) ? detail : selectedMap;
  const analysisFeature = ANALYTICS_FEATURES.find(
    ({ key }) => section === `analysis-${key}`,
  );
  const Panel = analysisFeature
    ? AnalyticsPanel
    : Object.hasOwn(panels, section)
      ? panels[section]
      : null;
  useEffect(() => {
    Panel?.preload();
  }, [Panel]);

  const fetchMap = useCallback(
    async (signal) => {
      setLoadError(null);
      try {
        const next = await api(`/api/maps/${mapId}`, { signal });
        if (!signal.aborted) setDetail(next);
      } catch (error) {
        if (!signal.aborted) setLoadError(error);
      }
    },
    [mapId],
  );
  const loadMap = useListRequest(fetchMap, { enabled: needsDetail });
  useEffect(() => {
    if (!needsDetail) {
      setLoadError(null);
      setDetail(null);
    }
  }, [needsDetail]);

  const title = sectionTitles[section];
  const allowed = Boolean(
    map && (isAdmin || map.permissions?.includes(title?.[2])),
  );
  if (section && !Panel)
    return (
      <EmptyState
        title="功能不存在"
        description="该工作区没有这个功能。"
        action={
          <Button onClick={() => navigate(`/maps/${mapId}`)}>打开项目</Button>
        }
      />
    );
  if (
    needsDetail &&
    loadError &&
    (!map || [403, 404].includes(loadError.status))
  )
    return <ErrorState description={loadError.message} onRetry={loadMap} />;
  if (!navigationReady || !map)
    return <div className="loading-state">正在读取项目与权限…</div>;
  if (!section) return <Navigate replace to={mapLandingPath(map, isAdmin)} />;
  if (analysisFeature && !map.analyticsFeatures?.includes(analysisFeature.key))
    return (
      <EmptyState
        title="此功能尚未开放"
        description="请由管理员在项目配置的开放功能中启用。"
        action={
          <Button onClick={() => navigate(`/maps/${mapId}/metrics`)}>
            返回项目数据
          </Button>
        }
      />
    );
  if (!allowed)
    return (
      <EmptyState
        icon={ShieldAlert}
        title="没有访问权限"
        description="管理员尚未为你的账号开放此功能。"
        action={
          <Button onClick={() => navigate(mapLandingPath(map, isAdmin))}>
            进入已授权功能
          </Button>
        }
      />
    );

  const refreshMap = async () => {
    const items = await refreshMaps();
    // 已通过详情打开的归档项目不会出现在导航中。导航重读失败由页面单独提示，
    // 不把已成功的写操作误报为失败。
    if (!selectedMap && !items?.some((item) => item.id === Number(mapId)))
      await loadMap();
  };

  return (
    <div
      className={`page-stack page-enter workspace-page workspace-${section}`}
    >
      <div className="workspace-head">
        <SectionHead
          eyebrow={`${map.platform === "oasis_qiyuan" ? "绿洲启元" : "KK平台"} / PROJECT ${String(map.id).padStart(3, "0")}`}
          title={title[0]}
          description={title[1]}
        />
      </div>
      {(section === "metrics" || analysisFeature) && (
        <nav className="analytics-tabs" aria-label="项目数据分类">
          <NavLink to={`/maps/${mapId}/metrics`}>经营指标</NavLink>
          {ANALYTICS_FEATURES.filter(({ key }) =>
            map.analyticsFeatures.includes(key),
          ).map(({ key, name }) => (
            <NavLink key={key} to={`/maps/${mapId}/analysis-${key}`}>
              {name}
            </NavLink>
          ))}
        </nav>
      )}
      {needsDetail && loadError && (
        <InlineAlert
          tone="danger"
          title="项目信息刷新失败"
          description={loadError.message}
          action={<Button onClick={loadMap}>重新尝试</Button>}
        />
      )}
      <Panel
        key={`${mapId}-${section}`}
        map={map}
        mapId={Number(mapId)}
        isAdmin={isAdmin}
        can={(permission) => isAdmin || map.permissions?.includes(permission)}
        refreshMap={refreshMap}
        feature={analysisFeature?.key}
        resource={section}
      />
    </div>
  );
}
