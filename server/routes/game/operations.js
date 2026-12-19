import { z } from "zod";
import { HttpError } from "../../lib/errors.js";
import { validate } from "../../middleware/validation.js";
import { query } from "../../db/index.js";
import { requireApiPermission } from "../../middleware/auth.js";
import { playerUidSchema } from "./schema.js";

export function registerOperations(router) {
  router.post(
    "/risk/events",
    requireApiPermission("game.risk.write"),
    validate(
      z.object({
        eventId: z.string().trim().min(1).max(128),
        ruleKey: z.string().trim().min(1).max(128),
        uid: z.string().trim().min(1).max(128),
        playerName: z.string().trim().min(1).max(160),
        count: z.coerce.number().int().min(1).max(1_000_000).default(1),
        details: z.record(z.string(), z.unknown()).optional().default({}),
        occurredAt: z.iso.datetime({ offset: true }).optional(),
      }),
    ),
    async (req, res) => {
      const ruleResult = await query(
        `SELECT id,rule_key,name,severity FROM risk_rules
        WHERE map_id=$1 AND rule_key=$2 AND enabled=TRUE`,
        [req.apiKey.map_id, req.body.ruleKey],
      );
      const rule = ruleResult.rows[0];
      if (!rule)
        return res.status(404).json({
          success: false,
          error: {
            code: "RISK_RULE_NOT_FOUND",
            message: "风控规则不存在或已停用",
          },
        });

      const inserted = await query(
        `INSERT INTO risk_events(map_id,event_key,rule_id,rule_key,rule_name,severity,player_uid,player_name,occurrence_count,details,occurred_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,COALESCE($11::timestamptz,NOW()))
       ON CONFLICT(map_id,event_key) DO NOTHING
       RETURNING id,event_key,status,occurred_at`,
        [
          req.apiKey.map_id,
          req.body.eventId,
          rule.id,
          rule.rule_key,
          rule.name,
          rule.severity,
          req.body.uid,
          req.body.playerName,
          req.body.count,
          JSON.stringify(req.body.details),
          req.body.occurredAt || null,
        ],
      );
      if (inserted.rows[0])
        return res.status(201).json({
          success: true,
          data: { ...inserted.rows[0], created: true },
        });
      const existing = await query(
        `SELECT id,event_key,status,occurred_at FROM risk_events
        WHERE map_id=$1 AND event_key=$2`,
        [req.apiKey.map_id, req.body.eventId],
      );
      return res.json({
        success: true,
        data: { ...existing.rows[0], created: false },
      });
    },
  );

  router.post(
    "/deliveries/query",
    requireApiPermission("game.gifts.read"),
    validate(
      z.object({
        uids: z
          .array(playerUidSchema)
          .min(1)
          .max(24)
          .transform((uids) => [...new Set(uids)]),
        includeMessages: z.boolean().optional().default(true),
      }),
    ),
    async (req, res) => {
      if (
        req.body.includeMessages &&
        !req.apiKey.permissions.includes("game.messages.read")
      ) {
        throw new HttpError(403, "API Key 没有玩家消息读取权限", "FORBIDDEN");
      }
      const [messages, gifts] = await Promise.all([
        req.body.includeMessages
          ? query(
              `SELECT * FROM (
             SELECT p.uid,pm.id,pm.subject,pm.content,pm.attachments,
                  ROW_NUMBER() OVER (PARTITION BY p.uid ORDER BY pm.created_at) AS item_order
               FROM player_messages pm JOIN players p ON p.id=pm.player_id
              WHERE pm.map_id=$1 AND p.map_id=$1 AND p.uid=ANY($2::text[])
                AND p.data_ban IS DISTINCT FROM TRUE AND pm.status='pending'
           ) pending WHERE item_order<=100 ORDER BY uid,item_order`,
              [req.apiKey.map_id, req.body.uids],
            )
          : Promise.resolve({ rows: [] }),
        query(
          `WITH current_players AS (
           SELECT uid,name
             FROM players
            WHERE map_id=$1 AND uid=ANY($2::text[])
         )
         SELECT current_players.uid,g.gift_key,MAX(ge.value)::float8 AS value
           FROM current_players
           JOIN players entitled_players
             ON entitled_players.map_id=$1
            AND entitled_players.name=current_players.name
           JOIN gift_entitlements ge
             ON ge.map_id=$1
            AND ge.player_id=entitled_players.id
           JOIN gifts g ON g.id=ge.gift_id AND g.map_id=$1
          WHERE ge.value>0
          GROUP BY current_players.uid,g.id,g.gift_key
          ORDER BY current_players.uid,g.id`,
          [req.apiKey.map_id, req.body.uids],
        ),
      ]);
      const byUid = new Map(
        req.body.uids.map((uid) => [
          uid,
          {
            uid,
            ...(req.body.includeMessages ? { messages: [] } : {}),
            gifts: [],
          },
        ]),
      );
      for (const message of messages.rows) {
        const { uid, item_order: _itemOrder, ...data } = message;
        byUid.get(uid)?.messages.push(data);
      }
      for (const gift of gifts.rows) {
        const { uid, ...data } = gift;
        byUid.get(uid)?.gifts.push(data);
      }
      res.json({ success: true, data: { players: [...byUid.values()] } });
    },
  );

  router.post(
    "/messages/:messageId/ack",
    requireApiPermission("game.messages.read"),
    validate(
      z.object({ messageId: z.coerce.number().int().positive() }),
      "params",
    ),
    validate(z.object({ uid: z.string().trim().min(1).max(128) })),
    async (req, res) => {
      const result = await query(
        `UPDATE player_messages pm SET status='delivered',delivered_at=NOW()
      FROM players p WHERE pm.id=$1 AND pm.player_id=p.id AND pm.map_id=$2
        AND p.map_id=$2 AND p.uid=$3 AND pm.status='pending'
      RETURNING pm.id`,
        [req.params.messageId, req.apiKey.map_id, req.body.uid],
      );
      if (!result.rows[0])
        return res.status(404).json({
          success: false,
          error: { code: "MESSAGE_NOT_FOUND", message: "消息不存在或已经确认" },
        });
      res.json({ success: true });
    },
  );
}
