import { z } from "zod";
import { query } from "../../db/index.js";
import { HttpError } from "../../lib/errors.js";

export const idSchema = z.coerce.number().int().positive();

export function pagination(input, defaultLimit = 20) {
  const page = Math.max(
      1,
      z.coerce
        .number()
        .int()
        .parse(input.page ?? 1),
    ),
    limit = Math.min(
      100,
      Math.max(
        1,
        z.coerce
          .number()
          .int()
          .parse(input.limit ?? defaultLimit),
      ),
    );
  const offset = (page - 1) * limit;
  if (!Number.isSafeInteger(offset))
    throw new HttpError(400, "分页范围超出限制", "VALIDATION_ERROR");
  return { page, limit, offset };
}

// 玩家管理和礼包选择器共用分页。只排序 ID 与排序键，整页为空时仍返回筛选总数。
export async function readPlayerPage({
  mapId,
  q,
  limit,
  offset,
  sortBy = "lastActiveAt",
  sortDirection = "desc",
  banStatus,
  giftIds,
  columns,
}) {
  const params = [mapId, limit, offset];
  const filters = ["p.map_id=$1"];
  if (q) {
    params.push(`%${q}%`);
    filters.push(
      `(p.uid ILIKE $${params.length} OR p.name ILIKE $${params.length})`,
    );
  }
  if (banStatus) {
    filters.push(
      {
        normal: "p.item_ban=FALSE AND p.data_ban=FALSE AND p.rank_ban=FALSE",
        item: "p.item_ban=TRUE",
        data: "p.data_ban=TRUE",
        rank: "p.rank_ban=TRUE",
      }[banStatus],
    );
  }
  if (giftIds?.length) {
    params.push(giftIds);
    filters.push(`EXISTS (
      SELECT 1 FROM gift_entitlements ge
        JOIN gifts g ON g.id=ge.gift_id AND g.map_id=$1
       WHERE ge.map_id=$1 AND ge.player_id=p.id AND ge.value>0
         AND ge.gift_id=ANY($${params.length}::bigint[])
    )`);
  }
  const column = sortBy === "level" ? "level" : "last_active_at";
  const direction = sortDirection === "asc" ? "ASC" : "DESC";
  // 默认索引按活跃时间倒序、NULL 在前。先从索引读已活跃玩家，
  // 仅当本页未满时才在末尾补入无活跃记录的手工玩家。
  const pageSql =
    filters.length === 1 && column === "last_active_at"
      ? `totals AS (
         SELECT COUNT(*)::int AS count,COUNT(last_active_at) AS active_count
           FROM players WHERE map_id=$1
       ), active_page AS (
         SELECT id,last_active_at AS sort_value FROM players
          WHERE map_id=$1 AND last_active_at IS NOT NULL
          ORDER BY last_active_at ${direction},id DESC LIMIT $2 OFFSET $3
       ), page AS (
         SELECT * FROM active_page
         UNION ALL
         (SELECT id,last_active_at AS sort_value FROM players
           WHERE map_id=$1 AND last_active_at IS NULL
           ORDER BY id DESC LIMIT ($2 - (SELECT COUNT(*) FROM active_page))
           OFFSET (SELECT GREATEST(0,$3-active_count) FROM totals))
       )`
      : `matches AS MATERIALIZED (
       SELECT p.id,p.${column} AS sort_value FROM players p
        WHERE ${filters.join(" AND ")}
     ), totals AS (
       SELECT COUNT(*)::int AS count FROM matches
     ), page AS (
       SELECT id,sort_value FROM matches
        ORDER BY sort_value ${direction} NULLS LAST,id DESC LIMIT $2 OFFSET $3
     )`;
  const { rows } = await query(
    `WITH ${pageSql}
     SELECT totals.count,p.id,p.uid,p.name,p.last_active_at${columns ? "," + columns : ""}
       FROM totals
       LEFT JOIN page ON TRUE
       LEFT JOIN players p ON p.map_id=$1 AND p.id=page.id
      ORDER BY page.sort_value ${direction} NULLS LAST,page.id DESC`,
    params,
  );
  return { rows: rows[0].id === null ? [] : rows, total: rows[0].count };
}
