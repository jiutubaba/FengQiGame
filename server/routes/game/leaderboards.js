import { z } from "zod";
import { query, transaction } from "../../db/index.js";
import { validate } from "../../middleware/validation.js";
import { requireApiPermission } from "../../middleware/auth.js";
import { playerUidSchema } from "./schema.js";

const leaderboardKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._-]+$/);
const leaderboardEntrySchema = z.object({
  uid: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(160),
  gameLevel: z.string().trim().max(64).optional().default(""),
  score: z.coerce
    .number()
    .finite()
    .min(Number.MIN_SAFE_INTEGER)
    .max(Number.MAX_SAFE_INTEGER),
  gameCount: z.coerce.number().int().min(0).max(1e12).optional().default(0),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
});
const leaderboardQuerySchema = z.object({
  uids: z.array(playerUidSchema).max(24).optional().default([]),
  limit: z.coerce.number().int().min(1).max(100).optional().default(100),
  includeProfile: z.boolean().optional().default(false),
});
// 仅接受明确标记为公开的快照字段。普通 metadata 和历史 profile 不可见。
const publicLabel = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[^\p{Cc}|]+$/u);
const publicRankProfile = z.object({
  mapLevel: z.int().nonnegative(),
  gameCount: z.int().nonnegative(),
  heroName: publicLabel.optional(),
  battlePower: z.number().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  equipmentScore: z.int().nonnegative().optional(),
  equipmentNames: z.array(publicLabel).max(8).optional(),
});
const fqChinaTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function fqChinaTime(value) {
  if (!value) return "";
  const parts = Object.fromEntries(
    fqChinaTimeFormatter
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function gameLeaderboardEntryRow(row) {
  const entry = {
    name: row.player_name,
    score: Number(row.score),
    achievedAtText: fqChinaTime(row.updated_at),
  };
  if (row.public_profile != null) {
    const profile = publicRankProfile.safeParse(row.public_profile);
    if (profile.success) entry.profile = profile.data;
  }
  return entry;
}

function gameLeaderboardPlayerRankRow(row) {
  return {
    rank: Number(row.rank),
    uid: row.player_uid,
  };
}

export function registerLeaderboards(router) {
  router.post(
    "/leaderboards/:leaderboardKey/query",
    requireApiPermission("game.leaderboards.read"),
    validate(leaderboardQuerySchema),
    async (req, res) => {
      const leaderboardKey = leaderboardKeySchema.parse(
        req.params.leaderboardKey,
      );
      const leaderboardResult = await query(
        `SELECT l.id,l.score_update_mode,latest.id AS snapshot_id,latest.published_at,
              (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date::text AS collection_date
         FROM leaderboards l
         LEFT JOIN LATERAL (
           SELECT id,published_at
             FROM leaderboard_snapshots
            WHERE leaderboard_id=l.id
            ORDER BY published_at DESC,id DESC LIMIT 1
         ) latest ON TRUE
        WHERE l.map_id=$1 AND l.leaderboard_key=$2 AND l.enabled=TRUE`,
        [req.apiKey.map_id, leaderboardKey],
      );
      const leaderboard = leaderboardResult.rows[0];
      if (!leaderboard)
        return res.status(404).json({
          success: false,
          error: {
            code: "LEADERBOARD_NOT_FOUND",
            message: "排行榜不存在或已停用",
          },
        });

      const submittedToday = await query(
        `SELECT player_uid FROM leaderboard_daily_collections
        WHERE leaderboard_id=$1 AND player_uid=ANY($2::text[])
          AND collection_date=$3::date AND $4 IN ('latest','best')`,
        [
          leaderboard.id,
          req.body.uids,
          leaderboard.collection_date,
          leaderboard.score_update_mode,
        ],
      );
      let entries = [];
      let playerRanks = [];
      if (leaderboard.snapshot_id) {
        const [entriesResult, playerRanksResult] = await Promise.all([
          query(
            `SELECT player_name,score,achieved_at AS updated_at,
                  CASE WHEN $3::boolean THEN metadata->'publicProfile' END AS public_profile
             FROM leaderboard_snapshot_entries
            WHERE snapshot_id=$1 ORDER BY rank LIMIT $2`,
            [leaderboard.snapshot_id, req.body.limit, req.body.includeProfile],
          ),
          query(
            `SELECT rank,player_uid
             FROM leaderboard_snapshot_entries
            WHERE snapshot_id=$1 AND rank<=100 AND player_uid=ANY($2::text[]) ORDER BY rank`,
            [leaderboard.snapshot_id, req.body.uids],
          ),
        ]);
        entries = entriesResult.rows.map(gameLeaderboardEntryRow);
        playerRanks = playerRanksResult.rows.map(gameLeaderboardPlayerRankRow);
      }
      res.json({
        success: true,
        data: {
          published: Boolean(leaderboard.snapshot_id),
          publishedAtText: fqChinaTime(leaderboard.published_at),
          entries,
          playerRanks,
          submittedTodayUids: submittedToday.rows.map((row) => row.player_uid),
        },
      });
    },
  );

  router.post(
    "/leaderboards/:leaderboardKey/entries",
    requireApiPermission("game.leaderboards.write"),
    validate(
      z
        .object({
          entries: z.array(leaderboardEntrySchema).min(1).max(500),
        })
        .superRefine(({ entries }, context) => {
          const uids = new Set();
          for (const [index, entry] of entries.entries()) {
            if (uids.has(entry.uid)) {
              context.addIssue({
                code: "custom",
                message: "同一批排行榜条目不能包含重复 UID",
                path: ["entries", index, "uid"],
              });
            }
            uids.add(entry.uid);
          }
        }),
    ),
    async (req, res) => {
      const leaderboardKey = leaderboardKeySchema.parse(
        req.params.leaderboardKey,
      );
      const leaderboardResult = await query(
        `SELECT id,sort_direction,score_update_mode,
              (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date::text AS collection_date
         FROM leaderboards
        WHERE map_id=$1 AND leaderboard_key=$2 AND enabled=TRUE`,
        [req.apiKey.map_id, leaderboardKey],
      );
      const leaderboard = leaderboardResult.rows[0];
      if (!leaderboard)
        return res.status(404).json({
          success: false,
          error: {
            code: "LEADERBOARD_NOT_FOUND",
            message: "排行榜不存在或已停用",
          },
        });

      await transaction(
        async (client) => {
          const collection = await client.query(
            `INSERT INTO leaderboard_daily_collections(leaderboard_id,player_uid,collection_date)
         SELECT $1,uid,$3::date FROM unnest($2::text[]) AS uid ORDER BY uid
         ON CONFLICT DO NOTHING RETURNING player_uid`,
            [
              leaderboard.id,
              req.body.entries.map((entry) => entry.uid),
              leaderboard.collection_date,
            ],
          );
          const collectedUids = new Set(
            collection.rows.map((row) => row.player_uid),
          );
          const acceptedEntries = ["latest", "best"].includes(
            leaderboard.score_update_mode,
          )
            ? req.body.entries.filter((entry) => collectedUids.has(entry.uid))
            : req.body.entries;
          if (!acceptedEntries.length) return;
          await client.query(
            `INSERT INTO leaderboard_entries(leaderboard_id,player_uid,player_name,game_level,score,game_count,metadata,last_submitted_on)
         SELECT $1,e.uid,e.name,e."gameLevel",e.score,e."gameCount",e.metadata,$5::date
           FROM jsonb_to_recordset($2::jsonb) AS e(
             uid text,name text,"gameLevel" text,score numeric,"gameCount" bigint,metadata jsonb
           ) ORDER BY e.uid
           ON CONFLICT(leaderboard_id,player_uid) DO UPDATE SET
              player_name=EXCLUDED.player_name,
              game_level=CASE
                WHEN $3 IN ('latest','realtime_latest') OR ($3 IN ('best','realtime_best') AND (($4='desc' AND EXCLUDED.score>leaderboard_entries.score) OR ($4='asc' AND EXCLUDED.score<leaderboard_entries.score)))
                THEN EXCLUDED.game_level ELSE leaderboard_entries.game_level END,
              score=CASE
                WHEN $3 IN ('latest','realtime_latest') OR ($3 IN ('best','realtime_best') AND (($4='desc' AND EXCLUDED.score>leaderboard_entries.score) OR ($4='asc' AND EXCLUDED.score<leaderboard_entries.score)))
                THEN EXCLUDED.score ELSE leaderboard_entries.score END,
              game_count=CASE
                WHEN $3 IN ('latest','realtime_latest') OR ($3 IN ('best','realtime_best') AND (($4='desc' AND EXCLUDED.score>leaderboard_entries.score) OR ($4='asc' AND EXCLUDED.score<leaderboard_entries.score)))
                THEN EXCLUDED.game_count ELSE leaderboard_entries.game_count END,
              metadata=CASE
                WHEN $3 IN ('latest','realtime_latest') OR ($3 IN ('best','realtime_best') AND (($4='desc' AND EXCLUDED.score>leaderboard_entries.score) OR ($4='asc' AND EXCLUDED.score<leaderboard_entries.score)))
                THEN EXCLUDED.metadata ELSE leaderboard_entries.metadata END,
              updated_at=CASE
                WHEN $3 IN ('latest','realtime_latest') OR ($3 IN ('best','realtime_best') AND (($4='desc' AND EXCLUDED.score>leaderboard_entries.score) OR ($4='asc' AND EXCLUDED.score<leaderboard_entries.score)))
                THEN NOW() ELSE leaderboard_entries.updated_at END,
              last_submitted_on=EXCLUDED.last_submitted_on`,
            [
              leaderboard.id,
              JSON.stringify(acceptedEntries),
              leaderboard.score_update_mode,
              leaderboard.sort_direction,
              leaderboard.collection_date,
            ],
          );
        },
        { mapId: req.apiKey.map_id },
      );
      res.json({ success: true });
    },
  );
}
