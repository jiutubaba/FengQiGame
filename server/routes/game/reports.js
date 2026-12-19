import { z } from "zod";
import { validate } from "../../middleware/validation.js";
import { recordMetricSessionEvent } from "../../services/metrics.js";
import { query } from "../../db/index.js";
import { requireApiPermission } from "../../middleware/auth.js";
import { playerUidSchema } from "./schema.js";

const metricSessionSchema = z.object({
  sessionId: z.string().trim().min(1).max(512),
  uids: z
    .array(playerUidSchema)
    .max(24)
    .transform((uids) => [...new Set(uids)]),
});
const chinaDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function registerReports(router) {
  router.post(
    "/players/upsert",
    requireApiPermission("game.players.write"),
    validate(
      z
        .object({
          players: z
            .array(
              z.object({
                uid: playerUidSchema,
                name: z.string().trim().min(1).max(160),
                level: z.coerce
                  .number()
                  .int()
                  .min(0)
                  .max(1_000_000)
                  .optional()
                  .default(0),
                gameLevel: z.string().trim().max(32).optional().default(""),
                profile: z
                  .record(z.string(), z.unknown())
                  .optional()
                  .default({}),
              }),
            )
            .min(1)
            .max(24),
        })
        .superRefine(({ players }, context) => {
          const uids = new Set();
          for (const [index, player] of players.entries()) {
            if (uids.has(player.uid)) {
              context.addIssue({
                code: "custom",
                message: "同一批玩家资料不能包含重复 UID",
                path: ["players", index, "uid"],
              });
            }
            uids.add(player.uid);
          }
        }),
    ),
    async (req, res) => {
      await query(
        `INSERT INTO players(map_id,uid,name,level,game_level,profile,last_active_at)
       SELECT $1,p.uid,p.name,p.level,p."gameLevel",p.profile,NOW()
         FROM jsonb_to_recordset($2::jsonb) AS p(
           uid text,name text,level integer,"gameLevel" text,profile jsonb
         ) ORDER BY p.uid
       ON CONFLICT(map_id,uid) DO UPDATE SET name=EXCLUDED.name,level=EXCLUDED.level,game_level=EXCLUDED.game_level,profile=EXCLUDED.profile,last_active_at=NOW(),updated_at=NOW()`,
        [req.apiKey.map_id, JSON.stringify(req.body.players)],
      );
      res.json({ success: true });
    },
  );

  router.post(
    "/logs",
    requireApiPermission("game.logs.write"),
    validate(
      z.object({
        context: z.string().trim().min(1).max(100_000),
        playerCount: z.coerce.number().int().min(0).optional().default(1),
      }),
    ),
    async (req, res) => {
      const result = await query(
        `INSERT INTO map_logs(map_id,context,player_count,upload_count)
     VALUES($1,$2,$3,1)
     ON CONFLICT(map_id,context) DO UPDATE SET player_count=GREATEST(map_logs.player_count,EXCLUDED.player_count),upload_count=map_logs.upload_count+1,updated_at=NOW()
     RETURNING id,player_count,upload_count,updated_at`,
        [req.apiKey.map_id, req.body.context, req.body.playerCount],
      );
      res.json({ success: true, data: result.rows[0] });
    },
  );

  router.post(
    "/metrics",
    requireApiPermission("game.metrics.write"),
    validate(
      z.object({
        date: z.iso
          .date()
          .optional()
          .default(() => chinaDateFormatter.format(new Date())),
        cumulativeUsers: z.coerce.number().int().min(0).default(0),
        onlineUsers: z.coerce.number().int().min(0).default(0),
        totalGameCount: z.coerce.number().int().min(0).default(0),
        dailyNewUsers: z.coerce.number().int().min(0).default(0),
        dailyActiveUsers: z.coerce.number().int().min(0).default(0),
        lostUserCount: z.coerce.number().int().min(0).default(0),
        returnUserCount: z.coerce.number().int().min(0).default(0),
        activeUserRetentionRate: z.coerce.number().min(0).max(100).default(0),
        newUserRetentionRate: z.coerce.number().min(0).max(100).default(0),
        sevenDayRetentionRate: z.coerce.number().min(0).max(100).default(0),
        replayRate: z.coerce.number().min(0).max(100).default(0),
      }),
    ),
    async (req, res) => {
      const b = req.body;
      await query(
        `INSERT INTO map_metrics(map_id,metric_date,cumulative_users,online_users,total_game_count,daily_new_users,daily_active_users,lost_user_count,return_user_count,active_user_retention_rate,new_user_retention_rate,seven_day_retention_rate,replay_rate)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT(map_id,metric_date) DO UPDATE SET cumulative_users=EXCLUDED.cumulative_users,online_users=EXCLUDED.online_users,total_game_count=EXCLUDED.total_game_count,daily_new_users=EXCLUDED.daily_new_users,daily_active_users=EXCLUDED.daily_active_users,lost_user_count=EXCLUDED.lost_user_count,return_user_count=EXCLUDED.return_user_count,active_user_retention_rate=EXCLUDED.active_user_retention_rate,new_user_retention_rate=EXCLUDED.new_user_retention_rate,seven_day_retention_rate=EXCLUDED.seven_day_retention_rate,replay_rate=EXCLUDED.replay_rate,updated_at=NOW()`,
        [
          req.apiKey.map_id,
          b.date,
          b.cumulativeUsers,
          b.onlineUsers,
          b.totalGameCount,
          b.dailyNewUsers,
          b.dailyActiveUsers,
          b.lostUserCount,
          b.returnUserCount,
          b.activeUserRetentionRate,
          b.newUserRetentionRate,
          b.sevenDayRetentionRate,
          b.replayRate,
        ],
      );
      res.json({ success: true });
    },
  );

  function metricSessionHandler(event) {
    return async (req, res) => {
      await recordMetricSessionEvent({
        mapId: req.apiKey.map_id,
        sessionId: req.body.sessionId,
        uids: req.body.uids,
        event,
      });
      res.json({ success: true });
    };
  }

  router.post(
    "/metrics/sessions/start",
    requireApiPermission("game.metrics.write"),
    validate(metricSessionSchema),
    metricSessionHandler("start"),
  );
  router.post(
    "/metrics/sessions/heartbeat",
    requireApiPermission("game.metrics.write"),
    validate(metricSessionSchema),
    metricSessionHandler("heartbeat"),
  );
  router.post(
    "/metrics/sessions/end",
    requireApiPermission("game.metrics.write"),
    validate(metricSessionSchema),
    metricSessionHandler("end"),
  );

  router.post(
    "/points/:pointKey/increment",
    requireApiPermission("game.points.write"),
    validate(
      z.object({
        amount: z.coerce.number().int().min(1).max(1_000_000).default(1),
      }),
    ),
    async (req, res) => {
      const result = await query(
        `UPDATE tracking_points SET trigger_count=trigger_count+$1,updated_at=NOW()
      WHERE map_id=$2 AND point_key=$3 AND enabled=TRUE RETURNING id,point_key,trigger_count`,
        [req.body.amount, req.apiKey.map_id, req.params.pointKey],
      );
      if (!result.rows[0])
        return res.status(404).json({
          success: false,
          error: { code: "POINT_NOT_FOUND", message: "埋点不存在或已停用" },
        });
      res.json({ success: true, data: result.rows[0] });
    },
  );
}
