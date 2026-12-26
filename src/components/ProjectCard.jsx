import { memo } from "react";
import { Link } from "react-router";
import {
  ArrowUpRight,
  Clock3,
  Users,
  ShieldAlert,
  MessageSquareText,
  Settings2,
  Trophy,
  Gift,
  Activity,
  UserPlus,
  ChartNoAxesColumn,
} from "lucide-react";
import { formatDate, formatNumber } from "../utils/format";
import { mapLandingPath } from "../utils/workspace";
import { projectPlatform } from "../utils/projects";
import ProjectMark from "./ProjectMark";

const stats = [
  ["onlineUsers", "在线玩家", Activity],
  ["dailyActiveUsers", "今日活跃", ChartNoAxesColumn],
  ["dailyNewUsers", "今日新增", UserPlus],
  ["pendingRisk", "待处理风险", ShieldAlert],
  ["unreadFeedback", "未读反馈", MessageSquareText],
];

export function ProjectSummary({ projects }) {
  const visible = stats.flatMap(([key, label, Icon]) => {
    const samples = projects.filter(
      (map) =>
        Number.isFinite(map[key]) &&
        (key !== "onlineUsers" || map.metricSource === "automatic"),
    );
    if (!samples.length) return [];
    return (
      <div className={"directory-stat stat-" + key} key={key}>
        <span>
          <Icon size={15} aria-hidden="true" />
          {label}
        </span>
        <strong>
          {formatNumber(samples.reduce((total, map) => total + map[key], 0))}
        </strong>
      </div>
    );
  });
  if (!visible.length) return null;
  return (
    <section aria-label="项目数据汇总" className="directory-summary">
      <div className="directory-stats">{visible}</div>
      <p>
        按当前筛选汇总有权限且有数据的项目，跨项目玩家分别计数。在线人数仅统计自动上报的项目。
      </p>
    </section>
  );
}

function reportedAt(timestamp) {
  if (!timestamp) return "暂无上报";
  const age = Math.floor((Date.now() - new Date(timestamp).getTime()) / 60000);
  if (age >= 0 && age < 60) return age === 0 ? "刚刚上报" : age + " 分钟前上报";
  return "上报 " + formatDate(timestamp);
}

export const ProjectCard = memo(function ProjectCard({ map, isAdmin }) {
  const platform = projectPlatform(map.platform);
  const can = (name) => isAdmin || map.permissions?.includes(name);
  const metrics = can("metrics.view") && Object.hasOwn(map, "metricSource");
  const actions = [
    ["players.view", "players", "玩家", Users],
    ["risk.view", "risk?status=open", "风险", ShieldAlert, map.pendingRisk],
    [
      "feedback.view",
      "feedback" + (map.unreadFeedback ? "?unread=1" : ""),
      "反馈",
      MessageSquareText,
      map.unreadFeedback,
    ],
    ["leaderboards.view", "leaderboards", "排行", Trophy],
    ["gifts.manage", "gifts", "礼包", Gift],
    ["map.view", "config", "配置", Settings2],
  ]
    .filter(([permission]) => can(permission))
    .slice(0, 3);
  return (
    <article className="project-card">
      <Link
        className="project-link"
        to={mapLandingPath(map, isAdmin)}
        aria-label={"打开项目 " + map.name}
      >
        <ProjectMark platform={map.platform} />
        <div className="project-heading">
          <h3 title={map.name}>{map.name}</h3>
          <span>
            {platform?.label} <small> · ID {map.id}</small>
          </span>
        </div>
        <ArrowUpRight className="project-link-icon" size={18} />
      </Link>
      <div className="project-body">
        {metrics ? (
          <>
            <dl className="project-metrics">
              {stats.slice(0, 3).map(([key, label]) => (
                <div key={key}>
                  <dt>
                    {key === "onlineUsers" && map.metricSource === "snapshot"
                      ? "快照在线"
                      : label}
                  </dt>
                  <dd>
                    {!map.metricSource || map[key] == null
                      ? "—"
                      : formatNumber(map[key])}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="project-totals">
              <span>
                累计用户 <b>{formatNumber(map.cumulativeUsers)}</b>
              </span>
              <span>
                有效对局 <b>{formatNumber(map.totalGameCount)}</b>
              </span>
            </div>
          </>
        ) : (
          <div className="project-limited">
            {can("players.view") && map.playerCount != null && (
              <span>
                玩家 <b>{formatNumber(map.playerCount)}</b>
              </span>
            )}
            <span>负责人 · {map.ownerName || "未指定"}</span>
          </div>
        )}
        <div
          className="project-update"
          title={formatDate(metrics ? map.lastReportedAt : map.updatedAt)}
        >
          <Clock3 size={13} />
          {metrics
            ? reportedAt(map.lastReportedAt)
            : "更新 " + formatDate(map.updatedAt)}
          {metrics && map.ownerName && <span>{map.ownerName}</span>}
        </div>
      </div>
      <nav className="project-actions" aria-label={map.name + " 快捷操作"}>
        {actions.map(([, section, label, Icon, count]) => (
          <Link key={section} to={"/maps/" + map.id + "/" + section}>
            <Icon size={15} />
            {label}
            {count > 0 && (
              <b className={section.startsWith("risk") ? "is-risk" : ""}>
                {formatNumber(count)}
              </b>
            )}
          </Link>
        ))}
      </nav>
    </article>
  );
});
