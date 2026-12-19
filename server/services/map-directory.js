import { query } from "../db/index.js";
import { ALL_MAP_PERMISSIONS, PERMISSIONS } from "../middleware/auth.js";

const directorySql = `
WITH allowed AS (
  SELECT m.id,m.name,m.description,m.status,m.platform,m.cover_path,m.created_at,m.updated_at,
         m.analytics_features,m.analytics_revision,u.display_name AS owner_name,
         CASE WHEN $2::boolean THEN $3::text[] ELSE mp.permissions END AS permissions
    FROM maps m
    LEFT JOIN users u ON u.id=m.owner_user_id
    LEFT JOIN map_permissions mp ON mp.map_id=m.id AND mp.user_id=$1
   WHERE m.status='active' AND ($2::boolean OR 'map.view'=ANY(mp.permissions))
)`;

const overviewSql = `
SELECT m.*,
       CASE WHEN 'players.view'=ANY(m.permissions)
         THEN (SELECT COUNT(*) FROM players WHERE map_id=m.id) END AS player_count,
       CASE WHEN 'risk.view'=ANY(m.permissions)
         THEN (SELECT COUNT(*) FROM risk_events WHERE map_id=m.id AND status='open') END AS pending_risk,
       CASE WHEN 'feedback.view'=ANY(m.permissions)
         THEN (SELECT COUNT(*) FROM feedback_responses f WHERE f.map_id=m.id AND NOT EXISTS (
           SELECT 1 FROM feedback_reads r WHERE r.map_id=m.id AND r.user_id=$1 AND r.response_id=f.id
         )) END AS unread_feedback,
       CASE WHEN s.last_report IS NOT NULL THEN 'automatic'
            WHEN snap.updated_at IS NOT NULL THEN 'snapshot' END AS source,
       COALESCE(s.last_report,snap.updated_at) AS reported_at,
       CASE WHEN s.last_report IS NOT NULL THEN totals.cumulative ELSE snap.cumulative_users END AS cumulative_users,
       CASE WHEN s.last_report IS NOT NULL THEN s.games ELSE snap.total_game_count END AS total_game_count,
       CASE WHEN s.last_report IS NOT NULL THEN live.users ELSE snap.online_users END AS online_users,
       CASE WHEN s.last_report IS NOT NULL THEN totals.active
            WHEN snap.metric_date=clock.today THEN snap.daily_active_users END AS daily_active_users,
       CASE WHEN s.last_report IS NOT NULL THEN totals.new_users
            WHEN snap.metric_date=clock.today THEN snap.daily_new_users END AS daily_new_users
  FROM allowed m
 CROSS JOIN (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date AS today) clock
  LEFT JOIN LATERAL (
    SELECT MAX(last_heartbeat_at) AS last_report,
           COUNT(*) FILTER (WHERE COALESCE(ended_at,last_heartbeat_at)>started_at+INTERVAL '10 minutes') AS games
      FROM fq_metric_sessions
     WHERE map_id=m.id AND 'metrics.view'=ANY(m.permissions)
  ) s ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS cumulative,
           COUNT(*) FILTER(WHERE last_day=clock.today) AS active,
           COUNT(*) FILTER(WHERE first_day=clock.today) AS new_users
      FROM (SELECT player_uid,MIN(active_date) AS first_day,MAX(active_date) AS last_day
              FROM fq_metric_session_activity
             WHERE map_id=m.id AND s.last_report IS NOT NULL
             GROUP BY player_uid) users_by_day
  ) totals ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(DISTINCT a.player_uid) AS users
      FROM fq_metric_session_activity a JOIN fq_metric_sessions g
        ON g.map_id=a.map_id AND g.session_id=a.session_id
     WHERE a.map_id=m.id AND a.active_date=clock.today AND s.last_report IS NOT NULL
       AND a.last_seen_at>CURRENT_TIMESTAMP-INTERVAL '120 seconds'
       AND a.last_seen_at<=CURRENT_TIMESTAMP AND g.ended_at IS NULL
  ) live ON TRUE
  LEFT JOIN LATERAL (
    SELECT * FROM map_metrics WHERE map_id=m.id AND s.last_report IS NULL AND 'metrics.view'=ANY(m.permissions)
     ORDER BY metric_date DESC LIMIT 1
  ) snap ON TRUE
 ORDER BY m.updated_at DESC,m.id`;

export async function listMaps(user, navigationOnly = false) {
  const sql = navigationOnly
    ? "SELECT * FROM allowed ORDER BY updated_at DESC,id"
    : overviewSql;
  const result = await query(directorySql + sql, [
    user.id,
    user.role === "admin",
    ALL_MAP_PERMISSIONS,
  ]);
  return result.rows.map((row) => mapRow(row, !navigationOnly));
}

export function mapRow(row, overview = false) {
  const permissions = row.permissions || [];
  const map = {
    analyticsFeatures: row.analytics_features || [],
    analyticsRevision: row.analytics_revision || 0,
    id: Number(row.id),
    name: row.name,
    description: row.description || "",
    status: row.status,
    platform: row.platform,
    coverPath: row.cover_path,
    ownerName: row.owner_name || null,
    permissions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (!overview) return map;
  if (permissions.includes(PERMISSIONS.PLAYERS_VIEW))
    map.playerCount = Number(row.player_count);
  if (permissions.includes(PERMISSIONS.RISK_VIEW))
    map.pendingRisk = Number(row.pending_risk);
  if (permissions.includes(PERMISSIONS.FEEDBACK_VIEW))
    map.unreadFeedback = Number(row.unread_feedback);
  if (permissions.includes(PERMISSIONS.METRICS_VIEW))
    Object.assign(map, {
      cumulativeUsers: Number(row.cumulative_users || 0),
      totalGameCount: Number(row.total_game_count || 0),
      onlineUsers: Number(row.online_users || 0),
      dailyActiveUsers:
        row.daily_active_users === null ? null : Number(row.daily_active_users),
      dailyNewUsers:
        row.daily_new_users === null ? null : Number(row.daily_new_users),
      metricSource: row.source,
      lastReportedAt: row.reported_at,
    });
  return map;
}
