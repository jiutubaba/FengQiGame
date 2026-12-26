import { retryPendingFiles } from "../../services/file-cleanup.js";
import { sampleStorage } from "../../services/storage.js";
import { access, readdir, rm, mkdir, rename, rmdir } from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bundlePreloadWorkspace,
  createPreloadWorkspace,
} from "../../../shared/preload-workspace.js";
import { app } from "../../app.js";
import { config } from "../../config.js";
import { closeDatabase, pool, query } from "../../db/index.js";
import { migrate } from "../../db/migrate.js";
import {
  getAutomaticMetrics,
  recordMetricSessionEvent,
} from "../../services/metrics.js";
import { createUser } from "../../services/users.js";

const adminPassword = "Admin-password-2026!";
const userPassword = "User-password-2026!";
const updatedUserPassword = "User6!";

function expectNoEnvironmentFields(value) {
  expect(JSON.stringify(value)).not.toMatch(
    /\"(?:environment|runtimeEnv|runtime_env)\"/,
  );
}

describe.sequential("管理员、普通用户与游戏客户端全链路", () => {
  const admin = request.agent(app);
  const normalUser = request.agent(app);
  let mapId,
    userId,
    playerId,
    giftId,
    gameToken,
    gameKeyId,
    deniedMetricKeyId,
    metricKeyId,
    sharedMapToken,
    sharedMapKeyId,
    secondMapId,
    secondMapToken,
    secondMapKeyId,
    feedbackResponseId,
    anchorId,
    pointId;

  beforeAll(async () => {
    const databaseUrl = new URL(
      process.env.DATABASE_URL || "postgres://invalid",
    );
    if (
      process.env.NODE_ENV !== "test" ||
      databaseUrl.hostname !== "127.0.0.1" ||
      databaseUrl.pathname !== "/fengqi_test" ||
      !config.uploadDir.endsWith(path.join(".test-artifacts", "uploads"))
    ) {
      throw new Error(
        "集成测试只允许 NODE_ENV=test 且 DATABASE_URL 指向本机 fengqi_test 隔离库",
      );
    }
    await migrate();
    await query("TRUNCATE users RESTART IDENTITY CASCADE");
    await createUser({
      username: "test-admin",
      password: adminPassword,
      displayName: "测试管理员",
      role: "admin",
    });
  });

  afterAll(async () => {
    try {
      await query("TRUNCATE users RESTART IDENTITY CASCADE");
    } finally {
      await closeDatabase();
      await rm(path.join(config.rootDir, ".test-artifacts"), {
        recursive: true,
        force: true,
      });
    }
  });

  it("HTTP 安全头、跨站请求和非法 JSON 均按生产规则处理", async () => {
    const health = await request(app).get("/api/system/health").expect(200);
    expect(health.headers["x-powered-by"]).toBeUndefined();
    expect(health.headers["content-security-policy"]).toContain(
      "default-src 'self'",
    );
    expect(health.headers["content-security-policy"]).not.toContain(
      "upgrade-insecure-requests",
    );
    expect(health.headers["strict-transport-security"]).toBeUndefined();
    await request(app).get("/api/not-exists").expect(404);
    const invalidJson = await request(app)
      .post("/api/auth/login")
      .set("content-type", "application/json")
      .send("{invalid")
      .expect(400);
    expect(invalidJson.body.error.code).toBe("INVALID_JSON");
    await request(app)
      .post("/api/auth/login")
      .set("origin", "https://attacker.invalid")
      .send({ username: "test-admin", password: adminPassword })
      .expect(403);
  });

  it("单运行空间基线不存在环境列", async () => {
    const fqBusinessTables = [
      "maps",
      "players",
      "gift_entitlements",
      "anchors",
      "tracking_points",
      "map_logs",
      "map_metrics",
      "api_keys",
      "player_messages",
      "lottery_campaigns",
      "feedback_responses",
      "feedback_reads",
      "pending_file_deletions",
      "leaderboards",
      "leaderboard_daily_collections",
      "risk_rules",
      "risk_events",
      "fq_player_archives",
      "fq_global_archives",
      "fq_metric_sessions",
      "fq_metric_session_activity",
    ];
    const tables = await query(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema=current_schema()
          AND table_name=ANY($1::text[])
        ORDER BY table_name`,
      [fqBusinessTables],
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual(
      [...fqBusinessTables].sort(),
    );
    const forbiddenColumns = await query(
      `SELECT table_name,column_name
         FROM information_schema.columns
        WHERE table_schema=current_schema()
          AND table_name=ANY($1::text[])
          AND column_name IN ('environment','runtime_env')
        ORDER BY table_name,column_name`,
      [fqBusinessTables],
    );
    expect(forbiddenColumns.rows).toEqual([]);
    const feedbackScoreColumns = await query(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_schema=current_schema()
          AND table_name='feedback_responses'
          AND column_name LIKE '%_score'
        ORDER BY column_name`,
    );
    expect(feedbackScoreColumns.rows.map((row) => row.column_name)).toEqual([
      "gameplay_score",
      "onboarding_score",
      "progression_score",
      "rewards_score",
      "visuals_score",
    ]);
  });

  it("管理员登录并创建地图与普通用户", async () => {
    await admin
      .post("/api/auth/login")
      .send({ username: "test-admin", password: adminPassword })
      .expect(200);
    const mapResponse = await admin
      .post("/api/maps")
      .send({
        name: "全链路测试地图",
        description: "integration",
        platform: "kk",
      })
      .expect(201);
    mapId = mapResponse.body.data.id;
    expect(mapResponse.body.data.platform).toBe("kk");
    expectNoEnvironmentFields(mapResponse.body);
    const userResponse = await admin
      .post("/api/admin/users")
      .send({
        username: "test-user",
        password: userPassword,
        displayName: "测试用户",
        role: "user",
      })
      .expect(201);
    userId = userResponse.body.data.id;
    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({ permissions: ["map.view", "metrics.view"] })
      .expect(200);
  });

  it("普通用户只能访问被授权的地图与功能", async () => {
    await normalUser
      .post("/api/auth/login")
      .send({ username: "test-user", password: userPassword })
      .expect(200);
    const maps = await normalUser.get("/api/maps").expect(200);
    expect(maps.body.data).toHaveLength(1);
    expectNoEnvironmentFields(maps.body);
    await normalUser.get(`/api/maps/${mapId}/metrics`).expect(200);
    await normalUser.get(`/api/maps/${mapId}/players`).expect(403);
    await normalUser.get("/api/admin/users").expect(403);
    for (const suffix of [
      "limit=1.5",
      "page=Infinity",
      "page=1e30",
      "sortBy=bad",
    ]) {
      const invalid = await admin
        .get(`/api/maps/${mapId}/players?${suffix}`)
        .expect(400);
      expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    }
    await admin.get(`/api/maps/${mapId}/files/invalid/download`).expect(400);
  });

  it("反馈问卷公开提交、综合评分和后台权限完整生效", async () => {
    await normalUser.get(`/api/maps/${mapId}/feedback`).expect(403);
    const initial = await admin.get(`/api/maps/${mapId}/feedback`).expect(200);
    expect(initial.body.data.summary).toMatchObject({
      responseCount: 0,
      averageScore: null,
    });
    expect(initial.body.data.publicPath).toMatch(/^\/feedback\/fb_/);

    const publicApiPath = `/api/public${initial.body.data.publicPath}`;
    const survey = await request(app).get(publicApiPath).expect(200);
    expect(survey.body.data).toMatchObject({
      projectName: "全链路测试地图",
      platform: "kk",
    });
    const ratings = {
      onboarding: 5,
      visuals: 4,
      gameplay: 3,
      rewards: 5,
      progression: 4,
    };
    await request(app).post(publicApiPath).send({ ratings }).expect(400);
    await request(app)
      .post(publicApiPath)
      .send({
        ratings: Object.fromEntries(
          Object.entries(ratings).map(([key, value]) => [key, String(value)]),
        ),
        qq: "numeric-strings-must-not-pass",
      })
      .expect(400);
    await request(app)
      .post(publicApiPath)
      .send({
        ratings: {
          onboarding: 5,
          visuals: 4,
          gameplay: 3,
          cover: 5,
          rewards: 4,
        },
        qq: "legacy-feedback",
      })
      .expect(400);
    const submitted = await request(app)
      .post(publicApiPath)
      .send({
        ratings,
        qq: "123456789",
        optimizationSuggestion: "缩短前期等待时间",
        futureContent: "增加团队挑战",
      })
      .expect(201);
    expect(submitted.body.data.averageScore).toBe(4.2);
    expect(submitted.body.data.id).toBeUndefined();

    const result = await admin.get(`/api/maps/${mapId}/feedback`).expect(200);
    feedbackResponseId = result.body.data.responses[0].id;
    expect(result.body.data.summary).toEqual({
      responseCount: 1,
      averageScore: 4.2,
      dimensions: {
        onboarding: 5,
        visuals: 4,
        gameplay: 3,
        rewards: 5,
        progression: 4,
      },
    });
    expect(result.body.data.responses[0]).toMatchObject({
      averageScore: 4.2,
      qq: "123456789",
      wechat: "",
      isStarred: false,
      optimizationSuggestion: "缩短前期等待时间",
      futureContent: "增加团队挑战",
    });

    await request(app)
      .post(publicApiPath)
      .send({
        ratings: {
          onboarding: 2,
          visuals: 3,
          gameplay: 3,
          rewards: 4,
          progression: 3,
        },
        wechat: "wechat-filter-002",
        optimizationSuggestion: "希望存档成长目标更明确",
        futureContent: "增加单人挑战",
      })
      .expect(201);
    await request(app)
      .post(publicApiPath)
      .send({
        ratings: {
          onboarding: 5,
          visuals: 5,
          gameplay: 5,
          rewards: 5,
          progression: 5,
        },
        qq: "987654321",
        wechat: "wechat-filter-003",
        optimizationSuggestion: "",
        futureContent: "增加大型团队副本",
      })
      .expect(201);

    const responseDirectory = await admin
      .get(`/api/maps/${mapId}/feedback`)
      .expect(200);
    const wechatResponseId = responseDirectory.body.data.responses.find(
      (item) => item.wechat === "wechat-filter-002",
    ).id;
    const completeContactResponseId =
      responseDirectory.body.data.responses.find(
        (item) => item.wechat === "wechat-filter-003",
      ).id;

    const scoreSorted = await admin
      .get(`/api/maps/${mapId}/feedback?sort=score_asc`)
      .expect(200);
    expect(scoreSorted.body.data.responses.map((item) => item.id)).toEqual([
      wechatResponseId,
      feedbackResponseId,
      completeContactResponseId,
    ]);
    const searched = await admin
      .get(`/api/maps/${mapId}/feedback?q=${encodeURIComponent("存档成长")}`)
      .expect(200);
    expect(searched.body.data.pagination.total).toBe(1);
    expect(searched.body.data.responses[0].id).toBe(wechatResponseId);
    const bothContacts = await admin
      .get(`/api/maps/${mapId}/feedback?contact=both&score=5`)
      .expect(200);
    expect(bothContacts.body.data.responses).toHaveLength(1);
    expect(bothContacts.body.data.responses[0].id).toBe(
      completeContactResponseId,
    );
    await admin.get(`/api/maps/${mapId}/feedback?sort=not_allowed`).expect(400);
    await admin
      .post(`/api/maps/${mapId}/feedback/responses/batch`)
      .send({ action: "star", responseIds: [feedbackResponseId] })
      .expect(200);
    const starredOnly = await admin
      .get(`/api/maps/${mapId}/feedback?starred=starred`)
      .expect(200);
    expect(starredOnly.body.data.pagination.total).toBe(1);
    expect(starredOnly.body.data.responses[0]).toMatchObject({
      id: feedbackResponseId,
      isStarred: true,
    });

    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({ permissions: ["map.view", "metrics.view", "feedback.view"] })
      .expect(200);
    await normalUser.get(`/api/maps/${mapId}/feedback`).expect(200);
    await normalUser
      .post(`/api/maps/${mapId}/feedback/responses/batch`)
      .send({ action: "unstar", responseIds: [feedbackResponseId] })
      .expect(403);
    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({
        permissions: [
          "map.view",
          "metrics.view",
          "feedback.view",
          "feedback.manage",
        ],
      })
      .expect(200);
    await normalUser
      .post(`/api/maps/${mapId}/feedback/responses/batch`)
      .send({ action: "unstar", responseIds: [feedbackResponseId] })
      .expect(200);
    await admin
      .post(`/api/maps/${mapId}/feedback/responses/batch`)
      .send({
        action: "delete",
        responseIds: [wechatResponseId, completeContactResponseId],
      })
      .expect(200);
    const remaining = await admin
      .get(`/api/maps/${mapId}/feedback`)
      .expect(200);
    expect(remaining.body.data.summary.responseCount).toBe(1);
    expect(remaining.body.data.responses[0]).toMatchObject({
      id: feedbackResponseId,
      isStarred: false,
    });
    const feedbackAudit = await query(
      "SELECT details::text AS details FROM audit_logs WHERE action='feedback.delete' ORDER BY id DESC LIMIT 1",
    );
    expect(feedbackAudit.rows[0].details).toContain('"count": 2');
    expect(feedbackAudit.rows[0].details).not.toContain("wechat-filter");
    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({ permissions: ["map.view", "metrics.view", "feedback.view"] })
      .expect(200);
  });

  it("游戏客户端写入玩家，后台批量设置当前礼包资格，消息仍需确认领取", async () => {
    const keyResponse = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "集成测试客户端",
        permissions: [
          "game.players.write",
          "game.archives.read",
          "game.archives.write",
          "game.logs.write",
          "game.metrics.write",
          "game.points.write",
          "game.leaderboards.read",
          "game.leaderboards.write",
          "game.risk.write",
          "game.messages.read",
          "game.gifts.read",
        ],
      })
      .expect(201);
    gameToken = keyResponse.body.data.token;
    gameKeyId = keyResponse.body.data.id;
    expectNoEnvironmentFields(keyResponse.body);

    const keyList = await admin.get(`/api/maps/${mapId}/api-keys`).expect(200);
    expect(keyList.body.data[0]).toMatchObject({
      id: gameKeyId,
      token_prefix: gameToken.slice(0, 12),
      token_available: true,
    });
    expect(keyList.body.data[0]).not.toHaveProperty("token");
    expectNoEnvironmentFields(keyList.body);
    await normalUser
      .get(`/api/maps/${mapId}/api-keys/${gameKeyId}`)
      .expect(403);
    const keyDetail = await admin
      .get(`/api/maps/${mapId}/api-keys/${gameKeyId}`)
      .expect(200);
    expect(keyDetail.body.data).toMatchObject({
      id: gameKeyId,
      token: gameToken,
      token_available: true,
    });
    expectNoEnvironmentFields(keyDetail.body);
    const storedKey = await query(
      "SELECT token_hash,token_ciphertext FROM api_keys WHERE id=$1",
      [gameKeyId],
    );
    expect(storedKey.rows[0].token_hash).not.toBe(gameToken);
    expect(storedKey.rows[0].token_ciphertext).not.toContain(gameToken);
    const viewAudit = await query(
      "SELECT details::text AS details FROM audit_logs WHERE action='api_key.view' AND resource_id=$1 ORDER BY id DESC LIMIT 1",
      [String(gameKeyId)],
    );
    expect(viewAudit.rows[0].details).toContain('"tokenAvailable": true');
    expect(viewAudit.rows[0].details).not.toContain(gameToken);

    const upsertedPlayers = await request(app)
      .post("/api/fq/players/upsert")
      .set("fq-map-key", gameToken)
      .send({
        players: [
          {
            uid: "player-001",
            name: "链路玩家",
            level: 10,
            gameLevel: "N2",
          },
          {
            uid: "player-002",
            name: "批量资格玩家",
            level: 5,
            gameLevel: "N1",
          },
          {
            uid: "player-003",
            name: "链路玩家",
            level: 1,
            gameLevel: "N1",
          },
          {
            uid: "player-004",
            name: "无资格玩家",
            level: 1,
            gameLevel: "N1",
          },
        ],
      })
      .expect(200);
    expect(upsertedPlayers.body).toEqual({ success: true });
    const players = await admin.get(`/api/maps/${mapId}/players`).expect(200);
    const playersByLevel = await admin
      .get(
        `/api/maps/${mapId}/players?sortBy=level&sortDirection=asc&limit=100`,
      )
      .expect(200);
    expect(playersByLevel.body.data.map((player) => player.level)).toEqual([
      1, 1, 5, 10,
    ]);
    expect(players.body.pagination).toMatchObject({
      page: 1,
      limit: 20,
      total: 4,
    });
    expect(players.body.data.every((player) => player.uidLocked)).toBe(true);
    const secondPlayerPage = await admin
      .get(`/api/maps/${mapId}/players?page=2&limit=2`)
      .expect(200);
    expect(secondPlayerPage.body.pagination).toMatchObject({
      page: 2,
      limit: 2,
      total: 4,
    });
    expect(secondPlayerPage.body.data).toHaveLength(2);
    for (const resource of ["players", "gifts/entitlements/players"]) {
      const beyond = await admin
        .get(`/api/maps/${mapId}/${resource}?q=链路玩家&page=3&limit=1`)
        .expect(200);
      expect(beyond.body.data).toEqual([]);
      expect(beyond.body.pagination).toEqual({ page: 3, limit: 1, total: 2 });
    }
    expect(
      new Set([
        ...(
          await admin.get(`/api/maps/${mapId}/players?page=1&limit=2`)
        ).body.data.map((player) => player.id),
        ...secondPlayerPage.body.data.map((player) => player.id),
      ]).size,
    ).toBe(4);
    playerId = players.body.data.find(
      (player) => player.uid === "player-001",
    ).id;
    const secondPlayerId = players.body.data.find(
      (player) => player.uid === "player-002",
    ).id;
    const sameNamePlayerId = players.body.data.find(
      (player) => player.uid === "player-003",
    ).id;
    const unmatchedPlayerId = players.body.data.find(
      (player) => player.uid === "player-004",
    ).id;
    const lockedUidUpdate = await admin
      .patch(`/api/maps/${mapId}/players/${playerId}`)
      .send({ uid: "player-001-changed" })
      .expect(409);
    expect(lockedUidUpdate.body.error.code).toBe("PLAYER_UID_LOCKED");
    const lockedProfileUpdate = await admin
      .patch(`/api/maps/${mapId}/players/${playerId}`)
      .send({ level: 11 })
      .expect(200);
    expect(lockedProfileUpdate.body.data).toMatchObject({
      uid: "player-001",
      level: 11,
      uidLocked: true,
    });
    const placeholder = await admin
      .post(`/api/maps/${mapId}/players`)
      .send({ uid: "placeholder-old", name: "后台占位玩家" })
      .expect(201);
    expect(placeholder.body.data.uidLocked).toBe(false);
    const renamedPlaceholder = await admin
      .patch(`/api/maps/${mapId}/players/${placeholder.body.data.id}`)
      .send({ uid: "placeholder-new" })
      .expect(200);
    expect(renamedPlaceholder.body.data.uid).toBe("placeholder-new");
    const duplicateUid = await admin
      .patch(`/api/maps/${mapId}/players/${placeholder.body.data.id}`)
      .send({ uid: "player-004" })
      .expect(409);
    expect(duplicateUid.body.error.code).toBe("PLAYER_UID_CONFLICT");
    await admin
      .delete(`/api/maps/${mapId}/players/${placeholder.body.data.id}`)
      .expect(200);

    const giftResponse = await admin
      .post(`/api/maps/${mapId}/gifts`)
      .send({ giftKey: "chain_gift", name: "链路礼包" })
      .expect(201);
    giftId = giftResponse.body.data.id;
    expect(giftResponse.body.data.defaultValue).toBe(0);
    const businessPlaceholder = await admin
      .post(`/api/maps/${mapId}/players`)
      .send({ uid: "business-placeholder", name: "已有资格占位玩家" })
      .expect(201);
    await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [businessPlaceholder.body.data.id],
        gifts: [{ giftId, value: 1 }],
      })
      .expect(200);
    const lockedBusinessUid = await admin
      .patch(`/api/maps/${mapId}/players/${businessPlaceholder.body.data.id}`)
      .send({ uid: "business-placeholder-changed" })
      .expect(409);
    expect(lockedBusinessUid.body.error.code).toBe("PLAYER_UID_LOCKED");
    const editableBusinessName = await admin
      .patch(`/api/maps/${mapId}/players/${businessPlaceholder.body.data.id}`)
      .send({ name: "资格玩家可改名" })
      .expect(200);
    expect(editableBusinessName.body.data).toMatchObject({
      uid: "business-placeholder",
      name: "资格玩家可改名",
      uidLocked: true,
    });
    await admin
      .delete(`/api/maps/${mapId}/players/${businessPlaceholder.body.data.id}`)
      .expect(200);
    await normalUser
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [playerId],
        gifts: [{ giftId, value: 2 }],
      })
      .expect(403);
    await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [playerId, secondPlayerId],
        gifts: [{ giftId, value: 2 }],
      })
      .expect(200);
    await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [sameNamePlayerId],
        gifts: [{ giftId, value: 5 }],
      })
      .expect(200);
    const entitlements = await admin
      .get(`/api/maps/${mapId}/gifts/entitlements`)
      .expect(200);
    expect(entitlements.body.data).toEqual([
      expect.objectContaining({ playerId, giftId, value: 2 }),
      expect.objectContaining({ playerId: secondPlayerId, giftId, value: 2 }),
      expect.objectContaining({ playerId: sameNamePlayerId, giftId, value: 5 }),
    ]);
    const giftsWithEntitlementCount = await admin
      .get(`/api/maps/${mapId}/gifts`)
      .expect(200);
    expect(
      giftsWithEntitlementCount.body.data.find((gift) => gift.id === giftId),
    ).toMatchObject({
      enabled: true,
      entitlementCount: 3,
    });
    const entitlementPlayers = await admin
      .get(`/api/maps/${mapId}/gifts/entitlements/players?page=2&limit=2`)
      .expect(200);
    expect(entitlementPlayers.body.pagination).toMatchObject({
      page: 2,
      limit: 2,
      total: 4,
    });
    expect(entitlementPlayers.body.data).toHaveLength(2);
    const entitlementSearch = await admin
      .get(`/api/maps/${mapId}/gifts/entitlements/players?q=批量资格`)
      .expect(200);
    expect(entitlementSearch.body.pagination.total).toBe(1);
    expect(entitlementSearch.body.data[0]).toMatchObject({
      id: secondPlayerId,
      entitlements: [expect.objectContaining({ giftId, value: 2 })],
    });
    await normalUser
      .get(`/api/maps/${mapId}/gifts/entitlements/players?giftIds=${giftId}`)
      .expect(403);
    const entitlementGiftFilter = await admin
      .get(`/api/maps/${mapId}/gifts/entitlements/players?giftIds=${giftId}`)
      .expect(200);
    expect(entitlementGiftFilter.body.pagination.total).toBe(3);
    expect(
      new Set(entitlementGiftFilter.body.data.map((player) => player.id)),
    ).toEqual(new Set([playerId, secondPlayerId, sameNamePlayerId]));
    const secondaryGift = await admin
      .post(`/api/maps/${mapId}/gifts`)
      .send({ giftKey: "filter_gift", name: "筛选专用礼包" })
      .expect(201);
    const mixedGifts = await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [playerId, secondPlayerId],
        gifts: [
          { giftId, value: 0 },
          { giftId: secondaryGift.body.data.id, value: 3 },
        ],
      })
      .expect(200);
    expect(mixedGifts.body.data).toEqual({ count: 4, removed: 2, upserted: 2 });
    const mixedRows = await query(
      "SELECT player_id,gift_id,value FROM gift_entitlements WHERE map_id=$1 AND player_id=ANY($2::bigint[]) ORDER BY player_id",
      [mapId, [playerId, secondPlayerId]],
    );
    expect(mixedRows.rows).toHaveLength(2);
    expect(
      mixedRows.rows.every(
        (row) =>
          Number(row.gift_id) === secondaryGift.body.data.id &&
          Number(row.value) === 3,
      ),
    ).toBe(true);
    const restoredGifts = await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [playerId, secondPlayerId],
        gifts: [
          { giftId, value: 2 },
          { giftId: secondaryGift.body.data.id, value: 0 },
        ],
      })
      .expect(200);
    expect(restoredGifts.body.data).toEqual({
      count: 4,
      removed: 2,
      upserted: 2,
    });
    await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [unmatchedPlayerId],
        gifts: [{ giftId: secondaryGift.body.data.id, value: 1 }],
      })
      .expect(200);
    const multiGiftFilter = await admin
      .get(
        `/api/maps/${mapId}/gifts/entitlements/players?giftIds=${giftId},${secondaryGift.body.data.id}`,
      )
      .expect(200);
    expect(multiGiftFilter.body.pagination.total).toBe(4);
    const combinedSearchAndGiftFilter = await admin
      .get(
        `/api/maps/${mapId}/gifts/entitlements/players?q=无资格&giftIds=${giftId}`,
      )
      .expect(200);
    expect(combinedSearchAndGiftFilter.body.pagination.total).toBe(0);
    await admin
      .get(`/api/maps/${mapId}/gifts/entitlements/players?giftIds=invalid`)
      .expect(400);
    await admin
      .delete(`/api/maps/${mapId}/gifts/${secondaryGift.body.data.id}`)
      .expect(200);
    await admin
      .post(`/api/maps/${mapId}/messages`)
      .send({
        playerIds: [playerId],
        subject: "链路消息",
        content: "这是一条集成测试消息",
      })
      .expect(201);

    const deliveries = await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", gameToken)
      .send({
        uids: ["player-001", "player-002", "player-003", "player-004"],
      })
      .expect(200);
    expect(deliveries.body.data.players[0].gifts).toHaveLength(1);
    expect(deliveries.body.data.players[0].gifts[0]).toEqual({
      gift_key: "chain_gift",
      value: 5,
    });
    expect(deliveries.body.data.players[0].messages).toHaveLength(1);
    expect(deliveries.body.data.players[0].messages[0]).toEqual({
      id: expect.anything(),
      subject: "链路消息",
      content: "这是一条集成测试消息",
      attachments: [],
    });
    expect(deliveries.body.data.players[1].gifts).toHaveLength(1);
    expect(deliveries.body.data.players[1].gifts[0].value).toBe(2);
    expect(deliveries.body.data.players[2].gifts).toEqual([
      expect.objectContaining({ gift_key: "chain_gift", value: 5 }),
    ]);
    expect(deliveries.body.data.players[2].messages).toHaveLength(0);
    expect(deliveries.body.data.players[3].gifts).toHaveLength(0);
    const giftsOnly = await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"], includeMessages: false })
      .expect(200);
    expect(giftsOnly.body.data.players[0]).toEqual({
      uid: "player-001",
      gifts: [{ gift_key: "chain_gift", value: 5 }],
    });
    const giftsOnlyKey = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "仅礼包读取客户端",
        permissions: ["game.gifts.read"],
      })
      .expect(201);
    await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", giftsOnlyKey.body.data.token)
      .send({ uids: ["player-001"], includeMessages: false })
      .expect(200);
    await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", giftsOnlyKey.body.data.token)
      .send({ uids: ["player-001"] })
      .expect(403);
    const acknowledged = await request(app)
      .post(
        `/api/fq/messages/${deliveries.body.data.players[0].messages[0].id}/ack`,
      )
      .set("fq-map-key", gameToken)
      .send({ uid: "player-001" })
      .expect(200);
    expect(acknowledged.body).toEqual({ success: true });
    const clearedDeliveries = await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(clearedDeliveries.body.data.players[0].gifts).toHaveLength(1);
    expect(clearedDeliveries.body.data.players[0].messages).toHaveLength(0);
    await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({
        playerIds: [playerId, secondPlayerId, sameNamePlayerId],
        gifts: [{ giftId, value: 0 }],
      })
      .expect(200);
    const cancelled = await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", gameToken)
      .send({
        uids: ["player-001", "player-002", "player-003", "player-004"],
      })
      .expect(200);
    expect(cancelled.body.data.players[0].gifts).toHaveLength(0);
    expect(cancelled.body.data.players[1].gifts).toHaveLength(0);
    expect(cancelled.body.data.players[2].gifts).toHaveLength(0);
    expect(cancelled.body.data.players[3].gifts).toHaveLength(0);
    await admin
      .delete(`/api/maps/${mapId}/players/${secondPlayerId}`)
      .expect(200);
    await admin
      .delete(`/api/maps/${mapId}/players/${sameNamePlayerId}`)
      .expect(200);
    await admin
      .delete(`/api/maps/${mapId}/players/${unmatchedPlayerId}`)
      .expect(200);
  });

  it("活跃时间并列和无活跃记录跨页，玩家与礼包选择器保持相同顺序", async () => {
    const created = await query(
      "INSERT INTO maps(name,feedback_token) VALUES ('分页边界样例',gen_random_uuid()::text) RETURNING id",
    );
    const id = Number(created.rows[0].id);
    try {
      await query(
        `INSERT INTO players(map_id,uid,name,last_active_at) VALUES
          ($1,'newer','新玩家','2026-09-02T00:00:00Z'),
          ($1,'empty-a','占位一',NULL),
          ($1,'older-a','旧玩家一','2026-09-01T00:00:00Z'),
          ($1,'older-b','旧玩家二','2026-09-01T00:00:00Z'),
          ($1,'empty-b','占位二',NULL)`,
        [id],
      );
      for (const [resource, direction, expected] of [
        ["players", "desc", ["newer", "older-b", "older-a"]],
        ["players", "asc", ["older-b", "older-a", "newer"]],
        ["gifts/entitlements/players", "desc", ["newer", "older-b", "older-a"]],
      ]) {
        const found = [];
        for (let page = 1; page <= 4; page++) {
          const result = await admin
            .get(
              `/api/maps/${id}/${resource}?limit=2&page=${page}&sortDirection=${direction}`,
            )
            .expect(200);
          expect(result.body.pagination).toEqual({ page, limit: 2, total: 5 });
          expect(result.body.data).toHaveLength([2, 2, 1, 0][page - 1]);
          for (const player of result.body.data) {
            found.push(player.uid);
            if (resource === "players")
              expect(player.uidLocked).toBe(!player.uid.startsWith("empty"));
            else {
              expect(player).not.toHaveProperty("profile");
              expect(player).not.toHaveProperty("uidLocked");
            }
          }
        }
        expect(found).toEqual([...expected, "empty-b", "empty-a"]);
        await normalUser.get(`/api/maps/${id}/${resource}`).expect(403);
      }
    } finally {
      await query("DELETE FROM maps WHERE id=$1", [id]);
    }
  });

  it("玩家列表按正常和三类封禁状态在服务端筛选", async () => {
    const rows = [
      { uid: "filter-scope-normal", name: "筛选正常" },
      { uid: "filter-scope-item", name: "筛选物品", itemBan: true },
      { uid: "filter-scope-data", name: "筛选存档", dataBan: true },
      { uid: "filter-scope-rank", name: "筛选榜单", rankBan: true },
      {
        uid: "filter-scope-overlap",
        name: "筛选重叠",
        itemBan: true,
        rankBan: true,
      },
    ];
    try {
      for (const row of rows) {
        await admin.post(`/api/maps/${mapId}/players`).send(row).expect(201);
      }

      const all = await admin
        .get(`/api/maps/${mapId}/players?q=filter-scope&limit=100`)
        .expect(200);
      expect(all.body.pagination.total).toBe(5);

      const normal = await admin
        .get(
          `/api/maps/${mapId}/players?q=filter-scope&banStatus=normal&limit=100`,
        )
        .expect(200);
      expect(normal.body.data.map((player) => player.uid)).toEqual([
        "filter-scope-normal",
      ]);

      const item = await admin
        .get(`/api/maps/${mapId}/players?q=filter-scope&banStatus=item&limit=1`)
        .expect(200);
      expect(item.body.data).toHaveLength(1);
      expect(item.body.pagination.total).toBe(2);

      const data = await admin
        .get(
          `/api/maps/${mapId}/players?q=filter-scope&banStatus=data&limit=100`,
        )
        .expect(200);
      expect(data.body.data.map((player) => player.uid)).toEqual([
        "filter-scope-data",
      ]);

      const rank = await admin
        .get(
          `/api/maps/${mapId}/players?q=filter-scope&banStatus=rank&limit=100`,
        )
        .expect(200);
      expect(new Set(rank.body.data.map((player) => player.uid))).toEqual(
        new Set(["filter-scope-rank", "filter-scope-overlap"]),
      );

      await admin
        .get(`/api/maps/${mapId}/players?banStatus=invalid`)
        .expect(400);
    } finally {
      await query("DELETE FROM players WHERE map_id=$1 AND uid LIKE $2", [
        mapId,
        "filter-scope-%",
      ]);
    }
  });

  it("FQ 存档支持首次读取、版本写入、幂等重放、冲突保护和存档封禁", async () => {
    const empty = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(empty.body.data.mapId).toBe(mapId);
    expect(empty.body.data.preloadCode).toBe("");
    expectNoEnvironmentFields(empty.body);
    expect(empty.body.data.players[0]).toEqual({
      uid: "player-001",
      dataBanned: false,
      revision: 0,
      values: {},
    });
    expect(empty.body.data.global).toEqual({ revision: 0, values: {} });

    const firstSaveBody = {
      requestId: "FQ-player-001-save-1",
      expectedRevision: 0,
      values: { gold: 100, inventory: ["sword"] },
    };
    const firstSave = await request(app)
      .post("/api/fq/archives/players/player-001/save")
      .set("fq-map-key", gameToken)
      .send(firstSaveBody)
      .expect(200);
    expect(firstSave.body).toEqual({
      success: true,
      data: { archive: { revision: 1 } },
    });

    const replayed = await request(app)
      .post("/api/fq/archives/players/player-001/save")
      .set("fq-map-key", gameToken)
      .send(firstSaveBody)
      .expect(200);
    expect(replayed.body).toEqual(firstSave.body);

    const concurrentBody = {
      requestId: "FQ-player-002-concurrent",
      expectedRevision: 0,
      values: { gold: 20 },
    };
    const concurrent = await Promise.all([
      request(app)
        .post("/api/fq/archives/players/player-002/save")
        .set("fq-map-key", gameToken)
        .send(concurrentBody)
        .expect(200),
      request(app)
        .post("/api/fq/archives/players/player-002/save")
        .set("fq-map-key", gameToken)
        .send(concurrentBody)
        .expect(200),
    ]);
    expect(
      concurrent.every((response) => response.body.data.archive.revision === 1),
    ).toBe(true);

    const reused = await request(app)
      .post("/api/fq/archives/players/player-001/save")
      .set("fq-map-key", gameToken)
      .send({ ...firstSaveBody, values: { gold: 999 } })
      .expect(409);
    expect(reused.body.error.code).toBe("FQ_REQUEST_REUSED");

    const stale = await request(app)
      .post("/api/fq/archives/players/player-001/save")
      .set("fq-map-key", gameToken)
      .send({
        requestId: "FQ-player-001-stale",
        expectedRevision: 0,
        values: { gold: 120 },
      })
      .expect(409);
    expect(stale.body.error).toMatchObject({
      code: "FQ_ARCHIVE_REVISION_CONFLICT",
      details: { currentRevision: 1 },
    });

    const globalSave = await request(app)
      .post("/api/fq/archives/global/save")
      .set("fq-map-key", gameToken)
      .send({
        requestId: "FQ-global-save-1",
        expectedRevision: 0,
        values: { season: 1, serverOpen: true },
      })
      .expect(200);
    expect(globalSave.body).toEqual({
      success: true,
      data: { archive: { revision: 1 } },
    });
    const loaded = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(loaded.body.data.players[0].values.gold).toBe(100);
    expect(loaded.body.data.global.values).toEqual({
      season: 1,
      serverOpen: true,
    });

    await admin
      .put(`/api/maps/${mapId}/gifts/entitlements`)
      .send({ playerIds: [playerId], gifts: [{ giftId, value: 3 }] })
      .expect(200);
    await admin
      .patch(`/api/maps/${mapId}/players/${playerId}`)
      .send({ dataBan: true })
      .expect(200);
    await request(app)
      .get("/api/fq/archives/players/player-001")
      .set("fq-map-key", gameToken)
      .expect(403);
    await request(app)
      .post("/api/fq/archives/players/player-001/save")
      .set("fq-map-key", gameToken)
      .send({
        requestId: "FQ-player-001-banned",
        expectedRevision: 1,
        values: { gold: 120 },
      })
      .expect(403);
    const bannedBootstrap = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(bannedBootstrap.body.data.players[0]).toMatchObject({
      dataBanned: true,
      revision: 0,
      values: {},
    });
    const bannedDeliveries = await request(app)
      .post("/api/fq/deliveries/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(bannedDeliveries.body.data.players[0].messages).toEqual([]);
    expect(bannedDeliveries.body.data.players[0].gifts).toEqual([
      expect.objectContaining({ gift_key: "chain_gift", value: 3 }),
    ]);
    await admin
      .patch(`/api/maps/${mapId}/players/${playerId}`)
      .send({ dataBan: false })
      .expect(200);
    const archivedUidUpdate = await admin
      .patch(`/api/maps/${mapId}/players/${playerId}`)
      .send({ uid: "player-renamed" })
      .expect(409);
    expect(archivedUidUpdate.body.error.code).toBe("PLAYER_UID_LOCKED");
    const preservedArchive = await request(app)
      .get("/api/fq/archives/players/player-001")
      .set("fq-map-key", gameToken)
      .expect(200);
    expect(preservedArchive.body.data).toEqual({
      revision: 1,
      values: firstSaveBody.values,
    });

    await request(app)
      .post("/api/fq/bootstrap")
      .set("x-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(401);
  });

  it("客户端上报日志和指标并进入后台查询链路", async () => {
    await request(app)
      .post("/api/fq/logs")
      .set("fq-map-key", gameToken)
      .send({ context: "[integration] chain ok", playerCount: 1 })
      .expect(200);
    await request(app)
      .post("/api/fq/metrics")
      .set("fq-map-key", gameToken)
      .send({
        date: "2026-07-14",
        cumulativeUsers: 1,
        onlineUsers: 1,
        totalGameCount: 1,
        dailyNewUsers: 1,
        dailyActiveUsers: 1,
      })
      .expect(200);
    const metrics = await admin.get(`/api/maps/${mapId}/metrics`).expect(200);
    const logs = await admin.get(`/api/maps/${mapId}/logs`).expect(200);
    expect(metrics.body.data.source).toBe("snapshot");
    expect(metrics.body.data.summary.cumulativeUsers).toBe(1);
    expect(metrics.body.data.summary.validGameCount).toBeNull();
    expect(logs.body.data[0].context).toBe("[integration] chain ok");
  });

  it("自动指标会话幂等、隔离、在线状态及 11 项公式均按北京时间聚合", async () => {
    const deniedKey = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "无指标权限客户端",
        permissions: ["game.players.write"],
      })
      .expect(201);
    deniedMetricKeyId = deniedKey.body.data.id;
    await request(app)
      .post("/api/fq/metrics/sessions/start")
      .set("fq-map-key", deniedKey.body.data.token)
      .send({ sessionId: "denied-session", uids: ["metric-user"] })
      .expect(403);

    const metricKey = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "自动指标客户端",
        permissions: ["game.metrics.write"],
      })
      .expect(201);
    metricKeyId = metricKey.body.data.id;
    const metricToken = metricKey.body.data.token;
    const sessionStart = {
      sessionId: "metric-room-1",
      uids: ["same-uid", "same-uid"],
    };
    const firstMetricStart = await request(app)
      .post("/api/fq/metrics/sessions/start")
      .set("fq-map-key", metricToken)
      .send(sessionStart)
      .expect(200);
    expect(firstMetricStart.body).toEqual({ success: true });
    await request(app)
      .post("/api/fq/metrics/sessions/start")
      .set("fq-map-key", metricToken)
      .send(sessionStart)
      .expect(200);
    await request(app)
      .post("/api/fq/metrics/sessions/heartbeat")
      .set("fq-map-key", metricToken)
      .send({ sessionId: "missing-session", uids: [] })
      .expect(404);
    await request(app)
      .post("/api/fq/metrics/sessions/start")
      .set("fq-map-key", metricToken)
      .send({
        sessionId: "too-many-uids",
        uids: Array.from({ length: 25 }, (_, index) => `uid-${index}`),
      })
      .expect(400);

    let automaticMetrics = await getAutomaticMetrics(mapId);
    expect(automaticMetrics.rows.at(-1)).toMatchObject({
      cumulative_users: "1",
      online_users: "1",
      total_game_count: "0",
      valid_game_count: "0",
    });
    await request(app)
      .post("/api/fq/metrics/sessions/start")
      .set("fq-map-key", metricToken)
      .send({ sessionId: "metric-room-2", uids: ["same-uid"] })
      .expect(200);
    automaticMetrics = await getAutomaticMetrics(mapId);
    expect(automaticMetrics.rows.at(-1).online_users).toBe("1");
    await request(app)
      .post("/api/fq/metrics/sessions/end")
      .set("fq-map-key", metricToken)
      .send({ sessionId: "metric-room-1", uids: ["same-uid"] })
      .expect(200);
    automaticMetrics = await getAutomaticMetrics(mapId);
    expect(automaticMetrics.rows.at(-1).online_users).toBe("1");
    await request(app)
      .post("/api/fq/metrics/sessions/end")
      .set("fq-map-key", metricToken)
      .send({ sessionId: "metric-room-2", uids: ["same-uid"] })
      .expect(200);
    automaticMetrics = await getAutomaticMetrics(mapId);
    expect(automaticMetrics.rows.at(-1).online_users).toBe("0");

    const timeoutNow = new Date();
    await recordMetricSessionEvent({
      mapId,
      sessionId: "metric-timeout-room",
      uids: ["same-uid"],
      event: "start",
      now: new Date(timeoutNow.getTime() - 121_000),
    });
    automaticMetrics = await getAutomaticMetrics(mapId, timeoutNow);
    expect(automaticMetrics.rows.at(-1).online_users).toBe("0");
    await request(app)
      .post("/api/fq/metrics/sessions/heartbeat")
      .set("fq-map-key", metricToken)
      .send({ sessionId: "metric-timeout-room", uids: ["same-uid"] })
      .expect(200);
    automaticMetrics = await getAutomaticMetrics(mapId);
    expect(automaticMetrics.rows.at(-1).online_users).toBe("1");
    await request(app)
      .post("/api/fq/metrics/sessions/end")
      .set("fq-map-key", metricToken)
      .send({ sessionId: "metric-timeout-room", uids: ["same-uid"] })
      .expect(200);

    const metricEvent = (sessionId, uids, now) =>
      recordMetricSessionEvent({
        mapId,
        sessionId,
        uids,
        event: "start",
        now,
      });
    await metricEvent(
      "formula-d0",
      ["u1", "u2", "u3", "u4"],
      "2026-01-01T04:00:00Z",
    );
    await metricEvent("formula-d1", ["u1", "u5"], "2026-01-02T04:00:00Z");
    await metricEvent("formula-d7-1", ["u2", "u4"], "2026-01-08T04:00:00Z");
    await metricEvent("formula-d7-2", ["u4"], "2026-01-08T05:00:00Z");
    await metricEvent("formula-d7-3", ["u4"], "2026-01-08T06:00:00Z");
    await metricEvent("formula-d7-4", ["u4"], "2026-01-08T07:00:00Z");
    await metricEvent("formula-return", ["u3"], "2026-02-01T04:00:00Z");

    const d1 = await getAutomaticMetrics(mapId, "2026-01-02T12:00:00Z");
    expect(d1.rows.at(-1)).toMatchObject({
      cumulative_users: "5",
      total_game_count: "0",
      valid_game_count: "0",
      daily_new_users: "1",
      daily_active_users: "2",
      active_user_retention_rate: "25.00",
      active_user_retained_count: "1",
      active_user_cohort_count: "4",
      new_user_retention_rate: "25.00",
      new_user_retained_count: "1",
      new_user_cohort_count: "4",
    });
    expect(Number(d1.rows.at(-1).seven_day_retention_rate)).toBe(0);
    expect(Number(d1.rows.at(-1).replay_rate)).toBe(0);
    const d7 = await getAutomaticMetrics(mapId, "2026-01-08T12:00:00Z");
    expect(d7.rows.at(-1)).toMatchObject({
      daily_active_users: "2",
      seven_day_retention_rate: "50.00",
      seven_day_retained_count: "2",
      seven_day_cohort_count: "4",
      replay_rate: "50.00",
      replay_user_count: "1",
      replay_cohort_count: "2",
    });
    const d30 = await getAutomaticMetrics(mapId, "2026-01-31T12:00:00Z");
    expect(d30.rows.at(-1).lost_user_count).toBe("1");
    const returned = await getAutomaticMetrics(mapId, "2026-02-01T12:00:00Z");
    expect(returned.rows).toHaveLength(30);
    expect(returned.rows[0]).toMatchObject({
      cumulative_users: "5",
      daily_new_users: "0",
      daily_active_users: "0",
      active_user_retained_count: "0",
      active_user_cohort_count: "2",
    });
    expect(returned.rows.at(-1)).toMatchObject({
      cumulative_users: "5",
      online_users: "0",
      total_game_count: "0",
      valid_game_count: "0",
      daily_new_users: "0",
      daily_active_users: "1",
      lost_user_count: "2",
      return_user_count: "1",
    });
    expect(Number(returned.rows.at(-1).active_user_retention_rate)).toBe(0);
    expect(Number(returned.rows.at(-1).new_user_retention_rate)).toBe(0);
    expect(Number(returned.rows.at(-1).seven_day_retention_rate)).toBe(0);
    expect(Number(returned.rows.at(-1).replay_rate)).toBe(0);

    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-exact-ten",
      uids: ["same-uid"],
      event: "start",
      now: "2026-04-01T04:00:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-exact-ten",
      uids: ["same-uid"],
      event: "end",
      now: "2026-04-01T04:10:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-exact-ten",
      uids: ["same-uid"],
      event: "end",
      now: "2026-04-02T04:10:01Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-over-ten",
      uids: ["same-uid"],
      event: "start",
      now: "2026-04-01T05:00:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-over-ten",
      uids: ["same-uid"],
      event: "end",
      now: "2026-04-01T05:10:01Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-heartbeat",
      uids: ["same-uid"],
      event: "start",
      now: "2026-04-02T05:00:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-heartbeat",
      uids: ["same-uid"],
      event: "heartbeat",
      now: "2026-04-02T05:11:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-cross-midnight",
      uids: ["same-uid"],
      event: "start",
      now: "2026-04-03T15:55:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "duration-cross-midnight",
      uids: ["same-uid"],
      event: "end",
      now: "2026-04-03T16:06:00Z",
    });
    const aprilMetrics = await getAutomaticMetrics(
      mapId,
      "2026-04-04T04:00:00Z",
    );
    expect(aprilMetrics.rows.at(-4)).toMatchObject({
      total_game_count: "1",
      valid_game_count: "1",
    });
    expect(aprilMetrics.rows.at(-3)).toMatchObject({
      total_game_count: "2",
      valid_game_count: "1",
    });
    expect(aprilMetrics.rows.at(-2)).toMatchObject({
      total_game_count: "3",
      valid_game_count: "1",
    });
    expect(aprilMetrics.rows.at(-1)).toMatchObject({
      total_game_count: "3",
      valid_game_count: "0",
    });
    const juneMetrics = await getAutomaticMetrics(
      mapId,
      "2026-06-01T04:00:00Z",
    );
    expect(juneMetrics.rows).toHaveLength(30);
    expect(
      juneMetrics.rows.every(
        (row) =>
          row.cumulative_users === "6" &&
          row.total_game_count === "3" &&
          row.valid_game_count === "0" &&
          row.daily_active_users === "0",
      ),
    ).toBe(true);
    const automatic = await admin.get(`/api/maps/${mapId}/metrics`).expect(200);
    expect(automatic.body.data.source).toBe("automatic");
    expect(automatic.body.data.epochDate).toBe("2026-01-01");
    expect(automatic.body.data.summary.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      automatic.body.data.trends.every((item) =>
        /^\d{4}-\d{2}-\d{2}$/.test(item.date),
      ),
    ).toBe(true);
    expect(automatic.body.data.summary.cumulativeUsers).toBe(6);
    expect(automatic.body.data.summary.validGameCount).toBe(0);
    const mapCenter = await admin.get("/api/maps").expect(200);
    expect(mapCenter.body.data[0]).toMatchObject({
      cumulativeUsers: 6,
      totalGameCount: 3,
    });

    await recordMetricSessionEvent({
      mapId,
      sessionId: "cross-midnight-replay",
      uids: ["cross-midnight-user"],
      event: "start",
      now: "2026-03-01T15:59:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "cross-midnight-replay",
      uids: ["cross-midnight-user"],
      event: "start",
      now: "2026-03-01T16:01:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "cross-midnight-replay",
      uids: ["cross-midnight-user"],
      event: "end",
      now: "2026-03-01T16:02:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "cross-midnight-replay",
      uids: ["cross-midnight-user"],
      event: "end",
      now: "2026-03-02T16:02:00Z",
    });
    await recordMetricSessionEvent({
      mapId,
      sessionId: "cross-midnight-replay",
      uids: ["late-heartbeat-user"],
      event: "heartbeat",
      now: "2026-03-03T04:00:00Z",
    });
    const replayedActivity = await query(
      `SELECT player_uid,TO_CHAR(active_date,'YYYY-MM-DD') AS active_date
         FROM fq_metric_session_activity
        WHERE map_id=$1 AND session_id='cross-midnight-replay'
        ORDER BY active_date,player_uid`,
      [mapId],
    );
    expect(replayedActivity.rows).toEqual([
      { player_uid: "cross-midnight-user", active_date: "2026-03-01" },
      { player_uid: "cross-midnight-user", active_date: "2026-03-02" },
    ]);
  });

  it("趋势窗口首日保留早期用户、30/31 天边界和跨日首次入局", async () => {
    const created = await query(
      "INSERT INTO maps(name,feedback_token) VALUES ('指标边界样例',gen_random_uuid()::text) RETURNING id",
    );
    const id = Number(created.rows[0].id);
    const day = (offset) =>
      new Date(Date.parse("2026-09-01T04:00:00Z") + offset * 86_400_000);
    const event = (sessionId, offset, uids, event = "start") =>
      recordMetricSessionEvent({
        mapId: id,
        sessionId,
        now: day(offset),
        uids,
        event,
      });
    try {
      await event("old", -90, ["gone", "return", "several", "old"]);
      await event("again", -61, ["several"]);
      await event("before", -31, ["gap31", "several"]);
      await event("limit", -30, ["gap30", "lost", "several"]);
      await event("week", -7, ["week", "weekOther"]);
      await event("overnight", -1, ["yesterday", "carry"]);
      await event("overnight", 0, ["carry"], "heartbeat");
      await event("first", 0, [
        "gap30",
        "gap31",
        "return",
        "week",
        "yesterday",
        "new",
        "replay",
      ]);
      for (let i = 0; i < 3; i++)
        await event("repeat-" + i, 0, ["carry", "replay"]);
      await event("next", 1, ["lost"]);
      const metrics = await getAutomaticMetrics(id, day(29));
      expect(metrics.rows).toHaveLength(30);
      expect(metrics.rows[0]).toMatchObject({
        cumulative_users: "13",
        daily_active_users: "8",
        daily_new_users: "2",
        lost_user_count: "2",
        return_user_count: "2",
        active_user_retained_count: "2",
        active_user_cohort_count: "2",
        new_user_retained_count: "2",
        new_user_cohort_count: "2",
        seven_day_retained_count: "1",
        seven_day_cohort_count: "2",
        replay_user_count: "1",
        replay_cohort_count: "8",
      });
      expect(metrics.rows[1]).toMatchObject({
        return_user_count: "1",
        daily_new_users: "0",
      });
      await normalUser.get(`/api/maps/${id}/metrics`).expect(403);
    } finally {
      await query("DELETE FROM maps WHERE id=$1", [id]);
    }
  });

  it("地图局部编辑、地图配置和系统设置均能持久化", async () => {
    const patched = await admin
      .patch(`/api/maps/${mapId}`)
      .send({ name: "全链路验收地图" })
      .expect(200);
    expect(patched.body.data.description).toBe("integration");
    expectNoEnvironmentFields(patched.body);

    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({ permissions: ["map.view", "metrics.view", "map.edit"] })
      .expect(200);
    const deniedPreload = await normalUser
      .put(`/api/maps/${mapId}/config`)
      .send({
        preloadWorkspace: {
          version: 1,
          entry: "main.lua",
          folders: [],
          files: [{ path: "main.lua", content: "return false" }],
        },
      })
      .expect(403);
    expect(deniedPreload.body.error.code).toBe("FORBIDDEN");
    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({ permissions: ["map.view", "metrics.view"] })
      .expect(200);

    const legacyPreloadSource = "-- 旧版接口注释\nreturn   true";
    const legacyPreloadBundle = bundlePreloadWorkspace(
      createPreloadWorkspace(legacyPreloadSource),
    );
    const configResponse = await admin
      .put(`/api/maps/${mapId}/config`)
      .send({
        ranks: [{ id: "rank-1", name: "青铜" }],
        globals: [{ key: "season", value: 1 }],
        preloadCode: legacyPreloadSource,
      })
      .expect(200);
    expect(configResponse.body.data.ranks).toHaveLength(1);
    const loadedConfig = await admin
      .get(`/api/maps/${mapId}/config`)
      .expect(200);
    expect(loadedConfig.body.data.preloadCode).toBe(legacyPreloadBundle);
    expect(loadedConfig.body.data.preloadWorkspace).toEqual({
      version: 1,
      entry: "main.lua",
      folders: [],
      files: [{ path: "main.lua", content: legacyPreloadSource }],
    });

    const preloadWorkspace = {
      version: 1,
      entry: "main.lua",
      folders: ["scripts"],
      files: [
        {
          path: "main.lua",
          content:
            'local config = require("scripts/config.lua")\nreturn config.enabled',
        },
        {
          path: "scripts/config.lua",
          content: "return { enabled = true }",
        },
        {
          path: "scripts/unused.lua",
          content: 'return "UNUSED_PRELOAD_MODULE"',
        },
      ],
    };
    const workspaceResponse = await admin
      .put(`/api/maps/${mapId}/config`)
      .send({
        preloadWorkspace,
        expectedUpdatedAt: loadedConfig.body.data.updatedAt,
      })
      .expect(200);
    const bundledPreload = bundlePreloadWorkspace(preloadWorkspace);
    expect(bundledPreload).not.toContain("UNUSED_PRELOAD_MODULE");
    expect(workspaceResponse.body.data.preloadCode).toBe(bundledPreload);
    expect(workspaceResponse.body.data.preloadWorkspace).toEqual(
      preloadWorkspace,
    );
    const preloadBootstrap = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(preloadBootstrap.body.data.preloadCode).toBe(bundledPreload);
    const dynamicWorkspace = {
      version: 1,
      entry: "main.lua",
      folders: [],
      files: [
        {
          path: "main.lua",
          content: "return require(moduleName)",
        },
        {
          path: "dynamic.lua",
          content: 'return "DYNAMIC_PRELOAD_MODULE"',
        },
      ],
    };
    const dynamicResponse = await admin
      .put(`/api/maps/${mapId}/config`)
      .send({
        preloadWorkspace: dynamicWorkspace,
        expectedUpdatedAt: workspaceResponse.body.data.updatedAt,
      })
      .expect(200);
    const dynamicBundle = bundlePreloadWorkspace(dynamicWorkspace);
    expect(dynamicBundle).toContain("DYNAMIC_PRELOAD_MODULE");
    expect(dynamicResponse.body.data.preloadCode).toBe(dynamicBundle);
    const bootstrapAfterDynamicRelease = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(bootstrapAfterDynamicRelease.body.data.preloadCode).toBe(
      dynamicBundle,
    );
    const failedPreloadRelease = await admin
      .put(`/api/maps/${mapId}/config`)
      .send({
        preloadCode: 'local value = "未结束',
        expectedUpdatedAt: dynamicResponse.body.data.updatedAt,
      })
      .expect(400);
    expect(failedPreloadRelease.body.error).toMatchObject({
      code: "PRELOAD_BUILD_FAILED",
      message: expect.stringContaining("预加载代码打包失败"),
    });
    const bootstrapAfterFailedRelease = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(bootstrapAfterFailedRelease.body.data.preloadCode).toBe(
      dynamicBundle,
    );
    const persistedArtifact = "-- bootstrap 不应再次精简\nreturn true";
    await query(
      `UPDATE map_configs
          SET config=jsonb_set(config,'{preloadCode}',to_jsonb($1::text),true)
        WHERE map_id=$2`,
      [persistedArtifact, mapId],
    );
    const unchangedBootstrap = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(unchangedBootstrap.body.data.preloadCode).toBe(persistedArtifact);
    const stalePreload = await admin
      .put(`/api/maps/${mapId}/config`)
      .send({
        preloadWorkspace,
        expectedUpdatedAt: loadedConfig.body.data.updatedAt,
      })
      .expect(409);
    expect(stalePreload.body.error.code).toBe("CONFLICT");
    await admin
      .put(`/api/maps/${mapId}/config`)
      .send({ preloadCode: `return "${"x".repeat(256 * 1024 - 9)}"` })
      .expect(200);
    await admin
      .put(`/api/maps/${mapId}/config`)
      .send({ preloadCode: "-- 可移除注释\n".repeat(25_000) })
      .expect(200);
    const oversizedPreload = await admin
      .put(`/api/maps/${mapId}/config`)
      .send({ preloadCode: `return "${"x".repeat(256 * 1024 - 8)}"` })
      .expect(400);
    expect(oversizedPreload.body.error).toMatchObject({
      code: "PRELOAD_CODE_TOO_LARGE",
      message: "打包后的预加载代码不能超过 256 KiB",
    });

    await admin
      .put("/api/admin/settings")
      .send({ siteNotice: "全链路验收", maintenance: false })
      .expect(200);
    const settings = await admin.get("/api/admin/settings").expect(200);
    expect(settings.body.data.siteNotice).toBe("全链路验收");
    expect(settings.body.data.maintenance).toBe(false);
  });

  it("难度通关率按玩家及局计数，校验开关、幂等、并发、跨日与版本", async () => {
    const map = (await admin.get(`/api/maps/${mapId}`).expect(200)).body.data;
    expect(map.analyticsFeatures).toEqual([]);
    const selection = {
      type: "difficulty_select",
      feature: "difficulty",
      eventId: "difficulty-select-1",
      playId: "play-1",
      uid: "analysis-a",
      difficulty: 1,
      version: "v1",
    };
    const clear = {
      type: "difficulty_clear",
      feature: "difficulty",
      eventId: "difficulty-clear-1",
      playId: "play-1",
      uid: "analysis-a",
    };
    const post = (body) =>
      request(app)
        .post("/api/fq/analytics/events")
        .set("fq-map-key", gameToken)
        .send(body);
    const get = (suffix = "") =>
      admin.get(
        `/api/maps/${mapId}/analytics/difficulty?date=2026-09-17${suffix}`,
      );
    expect((await post(selection).expect(403)).body.error.code).toBe(
      "FEATURE_DISABLED",
    );
    await get().expect(403);
    await normalUser
      .put(`/api/maps/${mapId}/analytics-features`)
      .send({ features: ["difficulty"], revision: 0 })
      .expect(403);
    for (const feature of ["unknown", "progression", "challenges"]) {
      await admin
        .put(`/api/maps/${mapId}/analytics-features`)
        .send({ features: [feature], revision: 0 })
        .expect(400);
      await admin
        .get(`/api/maps/${mapId}/analytics/${feature}?date=2026-09-17`)
        .expect(400);
    }
    await admin
      .put(`/api/maps/${mapId}/analytics-features`)
      .send({ features: ["difficulty", "choices", "stages"], revision: 0 })
      .expect(200);
    await admin
      .put(`/api/maps/${mapId}/analytics-features`)
      .send({ features: [], revision: 0 })
      .expect(409);
    await post({ ...selection, mapId: 999 }).expect(400);
    for (const difficulty of [0, -1, 1.5, 1001, "normal"])
      await post({ ...selection, difficulty }).expect(400);
    await post({ ...clear, uid: "missing" }).expect(409);
    await Promise.all([
      post(selection).expect(200),
      post(selection).expect(200),
    ]);
    await post({ ...selection, difficulty: 2 }).expect(409);
    await post({
      ...selection,
      eventId: "another-selection",
      difficulty: 2,
    }).expect(409);
    await post(clear).expect(200);
    await post(clear).expect(200);
    await post({ ...clear, eventId: "another-clear" }).expect(409);
    await post({
      ...selection,
      eventId: "select-second-player",
      uid: "analysis-b",
    }).expect(200);
    await post({
      ...clear,
      eventId: "clear-second-player",
      uid: "analysis-b",
    }).expect(200);
    await post({
      ...selection,
      eventId: "select-second-play",
      playId: "play-2",
    }).expect(200);
    await post({
      ...selection,
      eventId: "select-third-player",
      playId: "play-3",
      uid: "analysis-c",
    }).expect(200);
    for (const difficulty of [10, 2])
      await post({
        ...selection,
        eventId: `select-difficulty-${difficulty}`,
        playId: `play-difficulty-${difficulty}`,
        difficulty,
      }).expect(200);
    await query(
      "UPDATE analytics_difficulty_runs SET selected_at='2026-09-16T16:00:00Z',cleared_at=CASE WHEN cleared_at IS NOT NULL THEN '2026-09-18T01:00:00Z'::timestamptz END WHERE map_id=$1",
      [mapId],
    );
    const stats = (await get("&version=v1").expect(200)).body.data;
    expect(stats.rows.map((row) => row.difficulty)).toEqual([1, 2, 10]);
    expect(stats.rows[0]).toEqual({
      difficulty: 1,
      selected_users: 3,
      cleared_users: 2,
      selected_count: 4,
      cleared_count: 2,
    });
    expect(stats.rows[1]).toEqual({
      difficulty: 2,
      selected_users: 1,
      cleared_users: 0,
      selected_count: 1,
      cleared_count: 0,
    });
    expect((await get("&version=v2").expect(200)).body.data.rows).toEqual([]);
    for (const date of ["2026-09-16", "2026-09-18"])
      expect(
        (
          await admin
            .get(`/api/maps/${mapId}/analytics/difficulty?date=${date}`)
            .expect(200)
        ).body.data.rows,
      ).toEqual([]);
    await admin
      .get(`/api/maps/${mapId}/analytics/difficulty?date=2026-02-30`)
      .expect(400);
    await admin
      .put(`/api/maps/${mapId}/analytics-features`)
      .send({ features: [], revision: 1 })
      .expect(200);
    await post(selection).expect(403);
    await get().expect(403);
    await admin
      .put(`/api/maps/${mapId}/analytics-features`)
      .send({ features: ["difficulty", "choices", "stages"], revision: 2 })
      .expect(200);
    expect((await get().expect(200)).body.data.rows).toEqual(stats.rows);
  });

  it("选项记录候选曝光与选择，阶段记录主动退出，分析数据按地图隔离", async () => {
    const post = (body) =>
      request(app)
        .post("/api/fq/analytics/events")
        .set("fq-map-key", gameToken)
        .send(body);
    const choice = {
      type: "choice",
      feature: "choices",
      eventId: "choice-1",
      choiceId: "choice-1",
      uid: "analysis-a",
      objectKey: "equipment",
      objectName: "装备选择",
      version: "v1",
      position: 1,
      candidates: [
        { key: "a", name: "装备甲" },
        { key: "b", name: "装备乙" },
      ],
      selectedKey: "b",
    };
    await post({ ...choice, selectedKey: "c" }).expect(400);
    await post({
      ...choice,
      candidates: [choice.candidates[0], choice.candidates[0]],
    }).expect(400);
    await post(choice).expect(200);
    await post(choice).expect(200);
    await post({
      ...choice,
      eventId: "choice-2",
      choiceId: "choice-2",
      selectedKey: null,
    }).expect(200);
    await post({
      ...choice,
      eventId: "choice-3",
      choiceId: "choice-3",
      position: 2,
      selectedKey: "a",
    }).expect(200);
    await query(
      "UPDATE analytics_choices SET created_at='2026-09-17T04:00:00Z' WHERE map_id=$1",
      [mapId],
    );
    const stats = (
      await admin
        .get(`/api/maps/${mapId}/analytics/choices?date=2026-09-17`)
        .expect(200)
    ).body.data.rows;
    expect(stats).toHaveLength(4);
    expect(
      stats.find((row) => row.position === 1 && row.candidate_key === "b"),
    ).toMatchObject({
      offered: 2,
      selected: 1,
      offered_users: 1,
      selected_users: 1,
    });
    for (const feature of ["stages"]) {
      const start = {
        type: "start",
        feature,
        eventId: `${feature}-start`,
        runId: "generic-run",
        objectKey: "target",
        objectName: "通用目标",
        version: "v1",
        uids: ["analysis-a"],
      };
      await post(start).expect(200);
      await post({
        type: "end",
        feature,
        eventId: `${feature}-end`,
        runId: "generic-run",
        outcome: "exit",
        durationSeconds: 80,
        reason: "地图自定义原因",
      }).expect(200);
      await query(
        "UPDATE analytics_attempts SET started_at='2026-09-17T00:00:00Z' WHERE map_id=$1 AND feature=$2",
        [mapId, feature],
      );
      const row = (
        await admin
          .get(`/api/maps/${mapId}/analytics/${feature}?date=2026-09-17`)
          .expect(200)
      ).body.data.rows[0];
      expect(row.attempts).toBe(1);
      expect(row.unresolved).toBe(0);
      expect(row.exits).toBe(1);
    }
    const isolated = (
      await admin.post("/api/maps").send({ name: "分析隔离项目" }).expect(201)
    ).body.data.id;
    await admin
      .put(`/api/maps/${isolated}/analytics-features`)
      .send({ features: ["choices", "difficulty"], revision: 0 })
      .expect(200);
    expect(
      (
        await admin
          .get(`/api/maps/${isolated}/analytics/choices?date=2026-09-17`)
          .expect(200)
      ).body.data.rows,
    ).toEqual([]);
    expect(
      (
        await admin
          .get(`/api/maps/${isolated}/analytics/difficulty?date=2026-09-17`)
          .expect(200)
      ).body.data.rows,
    ).toEqual([]);
    await normalUser
      .get(`/api/maps/${isolated}/analytics/difficulty?date=2026-09-17`)
      .expect(403);
    await normalUser
      .get(`/api/maps/${isolated}/analytics/choices?date=2026-09-17`)
      .expect(403);
    const restricted = (
      await admin
        .post(`/api/maps/${isolated}/api-keys`)
        .send({ name: "只读分析验收", permissions: ["game.archives.read"] })
        .expect(201)
    ).body.data;
    await request(app)
      .post("/api/fq/analytics/events")
      .set("fq-map-key", restricted.token)
      .send(choice)
      .expect(403);
    const audits = await query(
      "SELECT details FROM audit_logs WHERE map_id=$1 AND action='map.analytics.configure'",
      [mapId],
    );
    expect(audits.rows.length).toBe(3);
    expect(JSON.stringify(audits.rows)).not.toContain("analysis-a");
    await admin.delete(`/api/maps/${isolated}`).expect(200);
  });

  it("主播和埋点支持增改查，游戏客户端可上报埋点", async () => {
    const anchor = await admin
      .post(`/api/maps/${mapId}/anchors`)
      .send({
        name: "验收主播",
        enabled: true,
        giftConfig: { ticket: 2 },
      })
      .expect(201);
    anchorId = anchor.body.data.id;
    const anchorUpdated = await admin
      .patch(`/api/maps/${mapId}/anchors/${anchorId}`)
      .send({ enabled: false })
      .expect(200);
    expect(anchorUpdated.body.data.enabled).toBe(false);
    expect(anchorUpdated.body.data.giftConfig).toEqual({ ticket: 2 });

    const point = await admin
      .post(`/api/maps/${mapId}/points`)
      .send({ pointKey: "acceptance_start", name: "验收开始" })
      .expect(201);
    pointId = point.body.data.id;
    await request(app)
      .post("/api/fq/points/acceptance_start/increment")
      .set("fq-map-key", gameToken)
      .send({ amount: 3 })
      .expect(200);
    const points = await admin.get(`/api/maps/${mapId}/points`).expect(200);
    expect(points.body.data[0].id).toBe(pointId);
    expect(points.body.data[0].triggerCount).toBe(3);
  });

  it("排行榜仅在请求时返回已发布的公开摘要，不暴露私有字段或受坏数据影响", async () => {
    const key = "public_profile_test";
    const created = await admin
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({
        leaderboardKey: key,
        name: key,
        scoreUpdateMode: "realtime_latest",
        sortDirection: "desc",
      })
      .expect(201);
    const adminPath = `/api/maps/${mapId}/leaderboards/${created.body.data.id}`;
    const gamePath = `/api/fq/leaderboards/${key}`;
    const profile = {
      mapLevel: 13,
      gameCount: 77,
      heroName: "剑修",
      battlePower: 120.5,
      equipmentScore: 837,
      equipmentNames: ["竹冠", "布衣"],
    };
    const send = (entries) =>
      request(app)
        .post(`${gamePath}/entries`)
        .set("fq-map-key", gameToken)
        .send({ entries })
        .expect(200);
    const read = (data, token = gameToken) =>
      request(app)
        .post(`${gamePath}/query`)
        .set("fq-map-key", token)
        .send(data);
    await send([
      {
        uid: "private-1",
        name: "甲",
        score: 90,
        metadata: {
          secret: 123,
          publicProfile: { ...profile, uid: "private-1", talents: [1] },
        },
      },
      { uid: "private-2", name: "乙", score: 80, metadata: { profile } },
      {
        uid: "private-3",
        name: "丙",
        score: 70,
        metadata: {
          publicProfile: { ...profile, equipmentNames: [{}] },
        },
      },
      {
        uid: "private-4",
        name: "丁",
        score: 60,
        metadata: {
          publicProfile: { ...profile, heroName: "|cffff0000伪装" },
        },
      },
    ]);
    expect(
      (await read({ includeProfile: true }).expect(200)).body.data.entries,
    ).toEqual([]);
    await admin.post(`${adminPath}/publish`).send({ limit: 100 }).expect(201);
    await send([
      {
        uid: "private-1",
        name: "新候选",
        score: 91,
        metadata: { publicProfile: { ...profile, mapLevel: 99 } },
      },
    ]);
    await read({ includeProfile: "true" }).expect(400);
    const otherMap = (
      await admin.post("/api/maps").send({ name: "榜单隔离项目" }).expect(201)
    ).body.data.id;
    const otherKey = (
      await admin
        .post(`/api/maps/${otherMap}/api-keys`)
        .send({ name: "榜单隔离", permissions: ["game.leaderboards.read"] })
        .expect(201)
    ).body.data.token;
    await read({ includeProfile: true }, otherKey).expect(404);
    await admin.delete(`/api/maps/${otherMap}`).expect(200);
    const basic = (await read({}).expect(200)).body.data.entries;
    expect(basic).toHaveLength(4);
    for (const row of basic)
      expect(Object.keys(row).sort()).toEqual([
        "achievedAtText",
        "name",
        "score",
      ]);
    const expanded = (await read({ includeProfile: true }).expect(200)).body
      .data.entries;
    expect(expanded).toEqual([{ ...basic[0], profile }, ...basic.slice(1)]);
    expect(expanded[0].name).toBe("甲");
    await admin.delete(adminPath).expect(200);
  });

  it("排行榜四种采集策略支持升降序、同日重报、策略切换和快照隔离", async () => {
    for (const mode of ["latest", "best", "realtime_latest", "realtime_best"]) {
      for (const direction of ["asc", "desc"]) {
        const key = `${mode}_${direction}`;
        const created = await admin
          .post(`/api/maps/${mapId}/leaderboards`)
          .send({
            leaderboardKey: key,
            name: key,
            scoreUpdateMode: mode,
            sortDirection: direction,
          })
          .expect(201);
        const id = created.body.data.id;
        const realtime = mode.startsWith("realtime_");
        const upload = (score, version = score) =>
          request(app)
            .post(`/api/fq/leaderboards/${key}/entries`)
            .set("fq-map-key", gameToken)
            .send({
              entries: [
                {
                  uid: "strategy-probe",
                  name: "策略验收",
                  score,
                  gameLevel: `N${version}`,
                  gameCount: version,
                  metadata: { version },
                },
              ],
            })
            .expect(200);
        const read = () =>
          admin
            .get(`/api/maps/${mapId}/leaderboards/${id}/entries`)
            .expect(200);
        const gameRead = () =>
          request(app)
            .post(`/api/fq/leaderboards/${key}/query`)
            .set("fq-map-key", gameToken)
            .send({ uids: ["strategy-probe"] })
            .expect(200);
        await upload(100);
        await admin
          .post(`/api/maps/${mapId}/leaderboards/${id}/publish`)
          .send({ limit: 100 })
          .expect(201);
        await upload(150);
        await upload(120);
        const expected =
          mode === "realtime_latest"
            ? 120
            : mode === "realtime_best" && direction === "desc"
              ? 150
              : 100;
        const live = (await read()).body.data.entries[0];
        expect(live).toMatchObject({
          score: expected,
          gameLevel: `N${expected}`,
          gameCount: expected,
          metadata: { version: expected },
        });
        const published = (await gameRead()).body.data;
        expect(published.entries[0].score).toBe(100);
        expect(published.submittedTodayUids).toEqual(
          realtime ? [] : ["strategy-probe"],
        );
        await upload(expected, 999);
        const equal = (await read()).body.data.entries[0];
        if (mode !== "realtime_latest") {
          expect(equal).toMatchObject({
            score: expected,
            gameLevel: live.gameLevel,
            gameCount: live.gameCount,
            metadata: live.metadata,
            updatedAt: live.updatedAt,
          });
        } else {
          expect(equal).toMatchObject({
            gameLevel: "N999",
            gameCount: 999,
            metadata: { version: 999 },
          });
        }
        if (mode === "realtime_best") {
          await Promise.all([upload(90), upload(200), upload(110)]);
          expect((await read()).body.data.entries[0].score).toBe(
            direction === "asc" ? 90 : 200,
          );
        }
        // 实时采集也保留当日事实，切回每日策略不能再次采集。
        if (realtime) {
          const beforeSwitch = (await read()).body.data.entries[0].score;
          await admin
            .patch(`/api/maps/${mapId}/leaderboards/${id}`)
            .send({ scoreUpdateMode: "latest" })
            .expect(200);
          await upload(500);
          expect((await read()).body.data.entries[0].score).toBe(beforeSwitch);
          expect((await gameRead()).body.data.submittedTodayUids).toEqual([
            "strategy-probe",
          ]);
        }
        await admin
          .patch(`/api/maps/${mapId}/leaderboards/${id}`)
          .send({ scoreUpdateMode: "realtime_latest" })
          .expect(200);
        await upload(80);
        expect((await read()).body.data.entries[0].score).toBe(80);
        expect((await gameRead()).body.data.submittedTodayUids).toEqual([]);
        const collections = await query(
          "SELECT count(*)::int AS count FROM leaderboard_daily_collections WHERE leaderboard_id=$1",
          [id],
        );
        expect(collections.rows[0].count).toBe(1);
        await admin.delete(`/api/maps/${mapId}/leaderboards/${id}`).expect(200);
      }
    }
  });

  it("排行榜批量移除校验权限和归属，原子删除且保留快照与采集事实", async () => {
    const board = await admin
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({
        leaderboardKey: "batch_delete_test",
        name: "批量移除测试",
        scoreUpdateMode: "latest",
      })
      .expect(201);
    const boardId = board.body.data.id;
    const base = `/api/maps/${mapId}/leaderboards/${boardId}`;
    await request(app)
      .post("/api/fq/leaderboards/batch_delete_test/entries")
      .set("fq-map-key", gameToken)
      .send({
        entries: [
          { uid: "batch-a", name: "批量甲", score: 20 },
          { uid: "batch-b", name: "批量乙", score: 10 },
        ],
      })
      .expect(200);
    const live = await admin.get(`${base}/entries`).expect(200);
    const entryIds = live.body.data.entries.map((entry) => entry.id);
    const snapshot = await admin
      .post(`${base}/publish`)
      .send({ limit: 100 })
      .expect(201);
    const payload = { entryIds, confirm: true };
    await normalUser
      .post(`${base}/entries/batch-delete`)
      .send(payload)
      .expect(403);
    for (const body of [
      { entryIds: [], confirm: true },
      { entryIds },
      { entryIds: [entryIds[0], entryIds[0]], confirm: true },
      { entryIds: Array.from({ length: 101 }, (_, i) => i + 1), confirm: true },
    ]) {
      await admin.post(`${base}/entries/batch-delete`).send(body).expect(400);
    }
    const otherBoard = await admin
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({
        leaderboardKey: "batch_delete_other",
        name: "其它榜单",
      })
      .expect(201);
    await admin
      .post(
        `/api/maps/${mapId}/leaderboards/${otherBoard.body.data.id}/entries/batch-delete`,
      )
      .send(payload)
      .expect(404);
    await admin
      .post(
        `/api/maps/${mapId + 100000}/leaderboards/${boardId}/entries/batch-delete`,
      )
      .send(payload)
      .expect(404);
    await admin
      .post(`${base}/entries/batch-delete`)
      .send({ entryIds: [entryIds[0], Number.MAX_SAFE_INTEGER], confirm: true })
      .expect(404);
    const before = await admin.get(`${base}/entries`).expect(200);
    expect(before.body.data.entries.map((entry) => entry.id)).toEqual(entryIds);
    const removed = await admin
      .post(`${base}/entries/batch-delete`)
      .send(payload)
      .expect(200);
    expect(removed.body.data.count).toBe(2);
    expect(
      (await admin.get(`${base}/entries`).expect(200)).body.data.entries,
    ).toEqual([]);
    const history = await admin
      .get(`${base}/entries?snapshotId=${snapshot.body.data.id}`)
      .expect(200);
    expect(history.body.data.entries.map((entry) => entry.uid)).toEqual([
      "batch-a",
      "batch-b",
    ]);
    await request(app)
      .post("/api/fq/leaderboards/batch_delete_test/entries")
      .set("fq-map-key", gameToken)
      .send({ entries: [{ uid: "batch-a", name: "批量甲", score: 30 }] })
      .expect(200);
    expect(
      (await admin.get(`${base}/entries`).expect(200)).body.data.entries,
    ).toEqual([]);
    const audit = await query(
      "SELECT details FROM audit_logs WHERE action='leaderboard.entries.delete' AND map_id=$1 AND resource_id=$2",
      [mapId, String(boardId)],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].details).toEqual({ entryIds, count: 2 });
    await admin.delete(base).expect(200);
    await admin
      .delete(`/api/maps/${mapId}/leaderboards/${otherBoard.body.data.id}`)
      .expect(200);
  });

  it("排行榜整榜清空会删除全部实时候选并保留快照与采集事实", async () => {
    const board = await admin
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({
        leaderboardKey: "clear_entries_test",
        name: "整榜清空测试",
        scoreUpdateMode: "realtime_latest",
      })
      .expect(201);
    const boardId = board.body.data.id;
    const base = `/api/maps/${mapId}/leaderboards/${boardId}`;
    const entries = Array.from({ length: 105 }, (_, index) => ({
      uid: `clear-${String(index).padStart(3, "0")}`,
      name: `清空玩家${index}`,
      score: 105 - index,
    }));
    await request(app)
      .post("/api/fq/leaderboards/clear_entries_test/entries")
      .set("fq-map-key", gameToken)
      .send({ entries })
      .expect(200);
    const before = await admin.get(`${base}/entries?limit=100`).expect(200);
    expect(before.body.data.entries).toHaveLength(100);
    expect(before.body.pagination.total).toBe(105);
    const snapshot = await admin
      .post(`${base}/publish`)
      .send({ limit: 100 })
      .expect(201);

    await normalUser
      .post(`${base}/entries/clear`)
      .send({ confirm: true })
      .expect(403);
    await admin.post(`${base}/entries/clear`).send({}).expect(400);
    await admin
      .post(`/api/maps/${mapId + 100000}/leaderboards/${boardId}/entries/clear`)
      .send({ confirm: true })
      .expect(404);

    const cleared = await admin
      .post(`${base}/entries/clear`)
      .send({ confirm: true })
      .expect(200);
    expect(cleared.body.data.count).toBe(105);
    const liveAfterClear = await admin.get(`${base}/entries`).expect(200);
    expect(liveAfterClear.body.data.entries).toEqual([]);
    expect(liveAfterClear.body.pagination.total).toBe(0);
    const history = await admin
      .get(`${base}/entries?snapshotId=${snapshot.body.data.id}&limit=100`)
      .expect(200);
    expect(history.body.data.entries).toHaveLength(100);
    const collections = await query(
      "SELECT count(*)::int AS count FROM leaderboard_daily_collections WHERE leaderboard_id=$1",
      [boardId],
    );
    expect(collections.rows[0].count).toBe(105);
    const audit = await query(
      "SELECT details FROM audit_logs WHERE action='leaderboard.entries.clear' AND map_id=$1 AND resource_id=$2",
      [mapId, String(boardId)],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].details).toEqual({ count: 105 });

    await request(app)
      .post("/api/fq/leaderboards/clear_entries_test/entries")
      .set("fq-map-key", gameToken)
      .send({ entries: [entries[0]] })
      .expect(200);
    expect(
      (await admin.get(`${base}/entries`).expect(200)).body.data.entries,
    ).toHaveLength(1);
    await admin.delete(base).expect(200);
  });

  it("排行榜大整数边界精确入库、排序和发布，越界拒绝整批", async () => {
    const created = await admin
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({
        leaderboardKey: "score_boundary",
        name: "分数边界测试",
        scoreUpdateMode: "realtime_latest",
      })
      .expect(201);
    const boardId = created.body.data.id;
    const scores = [
      Number.MAX_SAFE_INTEGER,
      Number.MAX_SAFE_INTEGER - 1,
      1e15 + 1,
      1.25,
      Number.MIN_SAFE_INTEGER,
    ];
    await request(app)
      .post("/api/fq/leaderboards/score_boundary/entries")
      .set("fq-map-key", gameToken)
      .send({
        entries: scores.map((score, index) => ({
          uid: `boundary-${index}`,
          name: `边界${index}`,
          score: String(score),
        })),
      })
      .expect(200);
    const stored = await query(
      "SELECT score::text FROM leaderboard_entries WHERE leaderboard_id=$1 ORDER BY score DESC",
      [boardId],
    );
    expect(stored.rows.map((row) => row.score)).toEqual(
      scores.map((score) => score.toFixed(6)),
    );
    const live = await admin
      .get(`/api/maps/${mapId}/leaderboards/${boardId}/entries`)
      .expect(200);
    expect(live.body.data.entries.map((entry) => entry.score)).toEqual(scores);
    for (const score of [
      Number.MAX_SAFE_INTEGER + 1,
      Number.MIN_SAFE_INTEGER - 1,
    ]) {
      const rejected = await request(app)
        .post("/api/fq/leaderboards/score_boundary/entries")
        .set("fq-map-key", gameToken)
        .send({
          entries: [
            { uid: "boundary-0", name: "不可写入", score: 0 },
            { uid: "overflow", name: "越界", score },
          ],
        })
        .expect(400);
      expect(rejected.body.error.code).toBe("VALIDATION_ERROR");
    }
    await admin
      .post(`/api/maps/${mapId}/leaderboards/${boardId}/publish`)
      .send({ limit: 100 })
      .expect(201);
    const published = await request(app)
      .post("/api/fq/leaderboards/score_boundary/query")
      .set("fq-map-key", gameToken)
      .send({})
      .expect(200);
    expect(published.body.data.entries.map((entry) => entry.score)).toEqual(
      scores,
    );
    await admin
      .delete(`/api/maps/${mapId}/leaderboards/${boardId}`)
      .expect(200);
  });

  it("排行榜发布快照、风险事件幂等上报与玩家封禁形成闭环", async () => {
    await normalUser.get(`/api/maps/${mapId}/leaderboards`).expect(403);
    await normalUser.get(`/api/maps/${mapId}/risk/events`).expect(403);

    const leaderboard = await admin
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({
        leaderboardKey: "landing_power_v1",
        name: "落地战力榜",
        valueLabel: "战力",
        sortDirection: "desc",
        scoreUpdateMode: "best",
      })
      .expect(201);
    const leaderboardId = leaderboard.body.data.id;
    expect(leaderboard.body.data.scoreUpdateMode).toBe("best");
    await admin
      .patch(`/api/maps/${mapId}/leaderboards/${leaderboardId}`)
      .send({ leaderboardKey: "renamed-key" })
      .expect(400);
    await admin
      .post(`/api/maps/${mapId}/leaderboards/${leaderboardId}/publish`)
      .send({ limit: 101 })
      .expect(400);
    const unpublished = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(unpublished.body.data).toEqual({
      published: false,
      publishedAtText: "",
      entries: [],
      playerRanks: [],
      submittedTodayUids: [],
    });

    const firstUpload = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/entries")
      .set("fq-map-key", gameToken)
      .send({
        entries: [
          {
            uid: "player-001",
            name: "链路玩家",
            gameLevel: "N2",
            score: 9900,
            gameCount: 18,
            metadata: { season: 3 },
          },
          {
            uid: "player-002",
            name: "候补玩家",
            gameLevel: "N1",
            score: 7700,
            gameCount: 9,
          },
        ],
      })
      .expect(200);
    expect(firstUpload.body).toEqual({ success: true });
    const stillUnpublished = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001", "missing-player"], limit: 100 })
      .expect(200);
    expect(stillUnpublished.body.data.published).toBe(false);
    expect(stillUnpublished.body.data.entries).toEqual([]);
    expect(stillUnpublished.body.data.submittedTodayUids).toEqual([
      "player-001",
    ]);

    const live = await admin
      .get(`/api/maps/${mapId}/leaderboards/${leaderboardId}/entries`)
      .expect(200);
    expect(live.body.data.entries.map((item) => item.uid)).toEqual([
      "player-001",
      "player-002",
    ]);
    const deletionProbe = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/entries")
      .set("fq-map-key", gameToken)
      .send({
        entries: [
          {
            uid: "daily-delete-probe",
            name: "当日删除门闩测试",
            score: 1,
          },
          { uid: "player-001", name: "当日重报不可覆盖", score: 1 },
        ],
      })
      .expect(200);
    expect(deletionProbe.body).toEqual({ success: true });
    const liveWithProbe = await admin
      .get(`/api/maps/${mapId}/leaderboards/${leaderboardId}/entries`)
      .expect(200);
    expect(
      liveWithProbe.body.data.entries.find(
        (entry) => entry.uid === "player-001",
      ),
    ).toMatchObject({ name: "链路玩家", score: 9900 });
    const probeEntry = liveWithProbe.body.data.entries.find(
      (entry) => entry.uid === "daily-delete-probe",
    );
    await admin
      .delete(
        `/api/maps/${mapId}/leaderboards/${leaderboardId}/entries/${probeEntry.id}`,
      )
      .expect(200);
    const retryAfterDeletion = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/entries")
      .set("fq-map-key", gameToken)
      .send({
        entries: [
          {
            uid: "daily-delete-probe",
            name: "当日删除门闩测试",
            score: 2,
          },
        ],
      })
      .expect(200);
    expect(retryAfterDeletion.body).toEqual({ success: true });
    const liveAfterRetry = await admin
      .get(`/api/maps/${mapId}/leaderboards/${leaderboardId}/entries`)
      .expect(200);
    expect(
      liveAfterRetry.body.data.entries.some(
        (entry) => entry.uid === "daily-delete-probe",
      ),
    ).toBe(false);
    const snapshot = await admin
      .post(`/api/maps/${mapId}/leaderboards/${leaderboardId}/publish`)
      .send({ limit: 100 })
      .expect(201);
    expect(snapshot.body.data.entryCount).toBe(2);

    const firstPublished = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001", "missing-player"], limit: 100 })
      .expect(200);
    expect(firstPublished.body.data.published).toBe(true);
    expect(firstPublished.body.data.entries.map((item) => item.name)).toEqual([
      "链路玩家",
      "候补玩家",
    ]);
    expect(firstPublished.body.data.playerRanks).toEqual([
      { rank: 1, uid: "player-001" },
    ]);
    expect(firstPublished.body.data.entries[0].achievedAtText).toMatch(
      /^\d{2}-\d{2} \d{2}:\d{2}$/,
    );

    const skippedSameDay = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/entries")
      .set("fq-map-key", gameToken)
      .send({
        entries: [
          {
            uid: "player-001",
            name: "链路玩家新名",
            gameLevel: "N9",
            score: 8800,
            gameCount: 99,
            metadata: { formulaVersion: "worse" },
          },
        ],
      })
      .expect(200);
    expect(skippedSameDay.body).toEqual({ success: true });
    const liveAfterSameDayRetry = await admin
      .get(`/api/maps/${mapId}/leaderboards/${leaderboardId}/entries`)
      .expect(200);
    expect(
      liveAfterSameDayRetry.body.data.entries.find(
        (entry) => entry.uid === "player-001",
      ),
    ).toMatchObject({ name: "链路玩家", score: 9900 });

    await query(
      `UPDATE leaderboard_entries SET last_submitted_on=(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date-1
        WHERE leaderboard_id=$1 AND player_uid='player-001'`,
      [leaderboardId],
    );
    await query(
      `UPDATE leaderboard_daily_collections
          SET collection_date=(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date-1
        WHERE leaderboard_id=$1 AND player_uid='player-001'`,
      [leaderboardId],
    );
    const betterEntry = {
      entries: [
        {
          uid: "player-001",
          name: "链路玩家新名",
          gameLevel: "N3",
          score: 12000,
          gameCount: 10,
          metadata: { formulaVersion: "landing_power_v1" },
        },
      ],
    };
    const concurrentDailyUploads = await Promise.all([
      request(app)
        .post("/api/fq/leaderboards/landing_power_v1/entries")
        .set("fq-map-key", gameToken)
        .send(betterEntry)
        .expect(200),
      request(app)
        .post("/api/fq/leaderboards/landing_power_v1/entries")
        .set("fq-map-key", gameToken)
        .send(betterEntry)
        .expect(200),
    ]);
    expect(
      concurrentDailyUploads.every(
        (response) =>
          response.body.success === true && response.body.data === undefined,
      ),
    ).toBe(true);
    const currentDailyCollections = await query(
      `SELECT COUNT(*)::int AS count
         FROM leaderboard_daily_collections
        WHERE leaderboard_id=$1 AND player_uid='player-001'
          AND collection_date=(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date`,
      [leaderboardId],
    );
    expect(currentDailyCollections.rows[0].count).toBe(1);

    const beforeRepublish = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(beforeRepublish.body.data.entries[0]).toMatchObject({
      name: "链路玩家",
      score: 9900,
    });
    expect(beforeRepublish.body.data.playerRanks[0]).toEqual({
      rank: 1,
      uid: "player-001",
    });
    await admin
      .post(`/api/maps/${mapId}/leaderboards/${leaderboardId}/publish`)
      .send({ limit: 100 })
      .expect(201);
    const afterRepublish = await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/query")
      .set("fq-map-key", gameToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(afterRepublish.body.data.entries[0]).toMatchObject({
      name: "链路玩家新名",
      score: 12000,
    });
    expect(afterRepublish.body.data.playerRanks[0]).toEqual({
      rank: 1,
      uid: "player-001",
    });

    const writeOnlyKey = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "仅读榜权限拒绝测试",
        permissions: ["game.leaderboards.write"],
      })
      .expect(201);
    await request(app)
      .post("/api/fq/leaderboards/landing_power_v1/query")
      .set("fq-map-key", writeOnlyKey.body.data.token)
      .send({ uids: [] })
      .expect(403);
    await admin
      .delete(`/api/maps/${mapId}/api-keys/${writeOnlyKey.body.data.id}`)
      .expect(200);
    const rule = await admin
      .post(`/api/maps/${mapId}/risk/rules`)
      .send({
        ruleKey: "abnormal_power_growth",
        name: "战力异常增长",
        severity: "critical",
      })
      .expect(201);
    expect(rule.body.data.ruleKey).toBe("abnormal_power_growth");
    const reported = await request(app)
      .post("/api/fq/risk/events")
      .set("fq-map-key", gameToken)
      .send({
        eventId: "risk-event-001",
        ruleKey: "abnormal_power_growth",
        uid: "player-001",
        playerName: "链路玩家",
        count: 3,
        details: { delta: 8800 },
      })
      .expect(201);
    expect(reported.body.data.created).toBe(true);
    const repeated = await request(app)
      .post("/api/fq/risk/events")
      .set("fq-map-key", gameToken)
      .send({
        eventId: "risk-event-001",
        ruleKey: "abnormal_power_growth",
        uid: "player-001",
        playerName: "链路玩家",
        count: 3,
      })
      .expect(200);
    expect(repeated.body.data.created).toBe(false);

    const riskEvents = await admin
      .get(`/api/maps/${mapId}/risk/events?status=open`)
      .expect(200);
    expect(riskEvents.body.data.items).toHaveLength(1);
    expect(riskEvents.body.data.summary.critical).toBe(1);

    await admin
      .put(`/api/admin/users/${userId}/maps/${mapId}`)
      .send({
        permissions: [
          "map.view",
          "metrics.view",
          "leaderboards.view",
          "risk.view",
        ],
      })
      .expect(200);
    await normalUser.get(`/api/maps/${mapId}/leaderboards`).expect(200);
    await normalUser.get(`/api/maps/${mapId}/risk/events`).expect(200);
    await normalUser
      .post(`/api/maps/${mapId}/leaderboards`)
      .send({ leaderboardKey: "forbidden", name: "无权限榜单" })
      .expect(403);

    const blockedEvent = await admin
      .patch(`/api/maps/${mapId}/risk/events/${reported.body.data.id}`)
      .send({
        status: "blocked",
        rankBan: true,
        note: "集成测试确认封禁",
      })
      .expect(200);
    expect(blockedEvent.body.data.rankBan).toBe(true);
    const reviewedEvent = await admin
      .patch(`/api/maps/${mapId}/risk/events/${reported.body.data.id}`)
      .send({ status: "reviewed" })
      .expect(200);
    expect(reviewedEvent.body.data).toMatchObject({
      rankBan: true,
      details: { resolutionNote: "集成测试确认封禁" },
    });
    const liveAfterBlock = await admin
      .get(`/api/maps/${mapId}/leaderboards/${leaderboardId}/entries`)
      .expect(200);
    expect(liveAfterBlock.body.data.entries.map((item) => item.uid)).toEqual([
      "player-002",
    ]);
    const published = await admin
      .get(
        `/api/maps/${mapId}/leaderboards/${leaderboardId}/entries?snapshotId=${snapshot.body.data.id}`,
      )
      .expect(200);
    expect(published.body.data.entries).toHaveLength(2);
    const remainingLiveEntry = liveAfterBlock.body.data.entries[0];
    await normalUser
      .post(
        `/api/maps/${mapId}/leaderboards/${leaderboardId}/entries/${remainingLiveEntry.id}/rank-ban`,
      )
      .expect(403);
    const rankBan = await admin
      .post(
        `/api/maps/${mapId}/leaderboards/${leaderboardId}/entries/${remainingLiveEntry.id}/rank-ban`,
      )
      .expect(200);
    expect(rankBan.body.data).toMatchObject({
      entryId: remainingLiveEntry.id,
      uid: "player-002",
      rankBan: true,
    });
    const liveAfterRankBan = await admin
      .get(`/api/maps/${mapId}/leaderboards/${leaderboardId}/entries`)
      .expect(200);
    expect(liveAfterRankBan.body.data.entries).toHaveLength(0);
    const publishedAfterRankBan = await admin
      .get(
        `/api/maps/${mapId}/leaderboards/${leaderboardId}/entries?snapshotId=${snapshot.body.data.id}`,
      )
      .expect(200);
    expect(publishedAfterRankBan.body.data.entries).toHaveLength(2);
    const players = await admin.get(`/api/maps/${mapId}/players`).expect(200);
    expect(
      players.body.data.find((item) => item.uid === "player-001").rankBan,
    ).toBe(true);
    expect(
      players.body.data.find((item) => item.uid === "player-002").rankBan,
    ).toBe(true);
    const rankBanAudit = await query(
      `SELECT action,resource_type,details FROM audit_logs
        WHERE map_id=$1 AND action='leaderboard.player.ban'
        ORDER BY id DESC LIMIT 1`,
      [mapId],
    );
    expect(rankBanAudit.rows[0]).toMatchObject({
      action: "leaderboard.player.ban",
      resource_type: "player",
      details: {
        leaderboardId,
        entryId: remainingLiveEntry.id,
        uid: "player-002",
      },
    });
    await query("DELETE FROM players WHERE id=$1 AND map_id=$2", [
      rankBan.body.data.playerId,
      mapId,
    ]);
  });

  it("同地图多 Key 共享数据，同 UID 在不同地图仍隔离", async () => {
    const sharedKeyResponse = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "同地图轮换客户端",
        permissions: [
          "game.players.write",
          "game.archives.read",
          "game.archives.write",
        ],
      })
      .expect(201);
    sharedMapToken = sharedKeyResponse.body.data.token;
    sharedMapKeyId = sharedKeyResponse.body.data.id;
    expectNoEnvironmentFields(sharedKeyResponse.body);

    const sharedBootstrap = await request(app)
      .post("/api/fq/bootstrap")
      .set("fq-map-key", sharedMapToken)
      .send({ uids: ["player-001"] })
      .expect(200);
    expect(sharedBootstrap.body.data.mapId).toBe(mapId);
    expectNoEnvironmentFields(sharedBootstrap.body);
    expect(sharedBootstrap.body.data.players[0].values.gold).toBe(100);

    const secondMap = await admin
      .post("/api/maps")
      .send({
        name: "第二张隔离地图",
        description: "integration isolation",
        platform: "oasis_qiyuan",
      })
      .expect(201);
    secondMapId = secondMap.body.data.id;
    expect(secondMap.body.data.platform).toBe("oasis_qiyuan");
    expectNoEnvironmentFields(secondMap.body);
    const secondFeedback = await admin
      .get(`/api/maps/${secondMapId}/feedback`)
      .expect(200);
    await request(app)
      .post(`/api/public${secondFeedback.body.data.publicPath}`)
      .send({
        ratings: {
          onboarding: 2,
          visuals: 2,
          gameplay: 2,
          rewards: 2,
          progression: 2,
        },
        wechat: "second-map-player",
      })
      .expect(201);
    await admin
      .post(`/api/maps/${secondMapId}/feedback/responses/batch`)
      .send({ action: "star", responseIds: [feedbackResponseId] })
      .expect(404);
    const [firstMapFeedback, secondMapFeedback] = await Promise.all([
      admin.get(`/api/maps/${mapId}/feedback`),
      admin.get(`/api/maps/${secondMapId}/feedback`),
    ]);
    expect(firstMapFeedback.body.data.summary.responseCount).toBe(1);
    expect(firstMapFeedback.body.data.summary.averageScore).toBe(4.2);
    expect(secondMapFeedback.body.data.summary.responseCount).toBe(1);
    expect(secondMapFeedback.body.data.summary.averageScore).toBe(2);
    const secondKey = await admin
      .post(`/api/maps/${secondMapId}/api-keys`)
      .send({
        name: "第二地图客户端",
        permissions: [
          "game.players.write",
          "game.archives.read",
          "game.archives.write",
        ],
      })
      .expect(201);
    secondMapToken = secondKey.body.data.token;
    secondMapKeyId = secondKey.body.data.id;
    expectNoEnvironmentFields(secondKey.body);

    await request(app)
      .post("/api/fq/players/upsert")
      .set("fq-map-key", secondMapToken)
      .send({
        players: [{ uid: "player-001", name: "第二地图同 UID 玩家", level: 3 }],
      })
      .expect(200);
    await request(app)
      .post("/api/fq/archives/players/player-001/save")
      .set("fq-map-key", secondMapToken)
      .send({
        requestId: "FQ-second-map-player-001",
        expectedRevision: 0,
        values: { map: "second" },
      })
      .expect(200);

    const firstMapPlayers = await admin
      .get(`/api/maps/${mapId}/players`)
      .expect(200);
    const secondMapPlayers = await admin
      .get(`/api/maps/${secondMapId}/players`)
      .expect(200);
    expect(firstMapPlayers.body.data).toHaveLength(1);
    expect(firstMapPlayers.body.data[0].name).toBe("链路玩家");
    expect(secondMapPlayers.body.data).toHaveLength(1);
    expect(secondMapPlayers.body.data[0].name).toBe("第二地图同 UID 玩家");

    const [primaryArchive, sharedArchive, secondArchive] = await Promise.all([
      request(app)
        .get("/api/fq/archives/players/player-001")
        .set("fq-map-key", gameToken),
      request(app)
        .get("/api/fq/archives/players/player-001")
        .set("fq-map-key", sharedMapToken),
      request(app)
        .get("/api/fq/archives/players/player-001")
        .set("fq-map-key", secondMapToken),
    ]);
    expect(primaryArchive.body.data.values.gold).toBe(100);
    expect(sharedArchive.body.data.values.gold).toBe(100);
    expect(secondArchive.body.data.values.map).toBe("second");

    await admin
      .delete(`/api/maps/${secondMapId}/api-keys/${secondMapKeyId}`)
      .expect(200);
    await admin.delete(`/api/maps/${secondMapId}`).expect(200);
  });

  it("项目概览按功能授权，反馈已读只属于当前账号和地图", async () => {
    const base = "/api/maps/" + mapId;
    const auth = "/api/admin/users/" + userId + "/maps/" + mapId;
    const original = (
      await query(
        "SELECT permissions FROM map_permissions WHERE map_id=$1 AND user_id=$2",
        [mapId, userId],
      )
    ).rows[0].permissions;
    const review = { responseIds: [feedbackResponseId] };
    try {
      await admin
        .put(auth)
        .send({ permissions: ["players.view"] })
        .expect(200);
      const restricted = (await normalUser.get("/api/maps").expect(200)).body
        .data;
      expect(restricted).toHaveLength(1);
      expect(restricted[0].id).toBe(mapId);
      expect(restricted[0].playerCount).toBeGreaterThan(0);
      for (const field of [
        "pendingRisk",
        "unreadFeedback",
        "cumulativeUsers",
        "lastReportedAt",
        "dailyActiveUsers",
        "onlineUsers",
      ]) {
        expect(restricted[0]).not.toHaveProperty(field);
      }
      await normalUser.get(base + "/players").expect(200);
      await normalUser.get(base + "/metrics").expect(403);
      await normalUser
        .post(base + "/feedback/read")
        .send(review)
        .expect(403);
      await normalUser.get("/api/system/status").expect(403);
      await admin
        .put(auth)
        .send({ permissions: ["feedback.view"] })
        .expect(200);
      const initial = (await normalUser.get("/api/maps").expect(200)).body
        .data[0];
      expect(initial.unreadFeedback).toBe(1);
      expect(initial).not.toHaveProperty("playerCount");
      const nav = (
        await normalUser.get("/api/maps?view=navigation").expect(200)
      ).body.data[0];
      expect(nav.id).toBe(mapId);
      expect(nav).not.toHaveProperty("unreadFeedback");
      expect(nav).toEqual((await normalUser.get(base).expect(200)).body.data);
      await normalUser.get("/api/maps?view=invalid").expect(400);
      await normalUser
        .post("/api/maps/" + secondMapId + "/feedback/read")
        .send(review)
        .expect(403);
      const other = (await admin.get("/api/maps/" + secondMapId + "/feedback"))
        .body.data.responses[0].id;
      await normalUser
        .post(base + "/feedback/read")
        .send({ responseIds: [feedbackResponseId, other] })
        .expect(404);
      const unread = async (agent) =>
        (await agent.get(base + "/feedback?unread=1").expect(200)).body.data;
      expect((await unread(normalUser)).pagination.total).toBe(1);
      for (const count of [1, 0]) {
        expect(
          (
            await normalUser
              .post(base + "/feedback/read")
              .send(review)
              .expect(200)
          ).body.data.count,
        ).toBe(count);
      }
      expect((await unread(normalUser)).pagination.total).toBe(0);
      expect((await unread(admin)).pagination.total).toBe(1);
      expect(
        (await normalUser.get("/api/maps")).body.data[0].unreadFeedback,
      ).toBe(0);
      await normalUser
        .post(base + "/feedback/responses/batch")
        .send({ ...review, action: "delete" })
        .expect(403);
    } finally {
      await admin.put(auth).send({ permissions: original }).expect(200);
    }
  });

  it("按分钟记录最后使用仍逐次校验密钥状态与授权", async () => {
    const result = await admin
      .post("/api/maps/" + mapId + "/api-keys")
      .send({ name: "测试使用频率", permissions: ["game.archives.read"] })
      .expect(201);
    const { id, token } = result.body.data;
    const read = () =>
      request(app).get("/api/fq/archives/global").set("fq-map-key", token);
    const info = async () =>
      (
        await query(
          "SELECT xmin::text AS version,last_used_at FROM api_keys WHERE id=$1",
          [id],
        )
      ).rows[0];
    expect((await info()).last_used_at).toBe(null);
    await read().expect(200);
    const before = await info();
    expect(before.last_used_at).toBeTruthy();
    await Promise.all([read().expect(200), read().expect(200)]);
    const after = await info();
    if (
      Math.floor(before.last_used_at.getTime() / 60000) ===
      Math.floor(after.last_used_at.getTime() / 60000)
    ) {
      expect(after.version).toBe(before.version);
    }
    await query(
      "UPDATE api_keys SET last_used_at=NOW()-interval '2 minutes',permissions=ARRAY['game.metrics.write'] WHERE id=$1",
      [id],
    );
    const old = await info();
    await read().expect(403);
    expect((await info()).last_used_at.getTime()).toBeGreaterThan(
      old.last_used_at.getTime(),
    );
    await admin.delete("/api/maps/" + mapId + "/api-keys/" + id).expect(200);
    await read().expect(401);
  });

  it("删除后磁盘失败可回收，绝不递归或删除仍被引用的文件", async () => {
    const base = "/api/maps/" + mapId + "/files";
    const upload = await admin
      .post(base + "/upload")
      .attach("files", Buffer.from("fixture"), "retry.txt")
      .expect(201);
    const id = upload.body.data[0].id;
    const name = (
      await query(
        "SELECT storage_name FROM map_files WHERE map_id=$1 AND id=$2",
        [mapId, id],
      )
    ).rows[0].storage_name;
    const file = path.join(config.uploadDir, "map-" + mapId, name);
    await query(
      "INSERT INTO pending_file_deletions(map_id,storage_name) VALUES($1,$2)",
      [mapId, name],
    );
    await retryPendingFiles();
    await access(file);
    await rename(file, file + ".hold");
    await mkdir(file);
    const removed = await admin.delete(base + "/" + id).expect(500);
    expect(removed.body.error.code).toBe("FILE_DELETE_CLEANUP_FAILED");
    const queued = async () =>
      (
        await query(
          "SELECT attempts FROM pending_file_deletions WHERE map_id=$1 AND storage_name=$2",
          [mapId, name],
        )
      ).rows;
    expect(await queued()).toEqual([{ attempts: 1 }]);
    await admin.get(base + "/" + id + "/download").expect(404);
    await rmdir(file);
    await rename(file + ".hold", file);
    await retryPendingFiles();
    await access(file);
    await query(
      "UPDATE pending_file_deletions SET retry_at=NOW() WHERE map_id=$1 AND storage_name=$2",
      [mapId, name],
    );
    await retryPendingFiles();
    expect(await queued()).toEqual([]);
    await expect(access(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("风控按等级与状态筛选并分页，摘要保持全图口径", async () => {
    const base = "/api/maps/" + secondMapId + "/risk/events";
    await query(
      `INSERT INTO risk_events(map_id,event_key,rule_key,rule_name,severity,player_uid,player_name,status)
      SELECT $1,'ops-'||g,'fixture','synthetic', CASE WHEN g%5=0 THEN 'critical' ELSE 'low' END,'demo','sample','open' FROM generate_series(1,115) g`,
      [secondMapId],
    );
    try {
      const urgent = await admin
        .get(base + "?status=open&severity=critical&limit=20&page=2")
        .expect(200);
      expect(urgent.body.data.items).toHaveLength(3);
      expect(
        urgent.body.data.items.every((event) => event.severity === "critical"),
      ).toBe(true);
      expect(urgent.body.pagination.total).toBe(23);
      expect(urgent.body.data.summary.total).toBe(115);
      const beyond = await admin
        .get(base + "?status=open&severity=critical&q=demo&limit=20&page=3")
        .expect(200);
      expect(beyond.body.data.items).toEqual([]);
      expect(beyond.body.pagination.total).toBe(23);
      expect(beyond.body.data.summary).toEqual(urgent.body.data.summary);
      const all = await admin.get(base + "?status=open&limit=20").expect(200);
      expect(
        all.body.data.items.every((event) => event.severity === "critical"),
      ).toBe(true);
      await admin.get(base + "?severity=unknown").expect(400);
      await normalUser.get(base + "?severity=critical").expect(403);
    } finally {
      await query(
        "DELETE FROM risk_events WHERE map_id=$1 AND rule_key='fixture'",
        [secondMapId],
      );
    }
  });

  it("同刻重复心跳不改写已有活跃记录，仍接收新 UID", async () => {
    const input = {
      mapId: secondMapId,
      sessionId: "same-timestamp-test",
      uids: ["member-a"],
      now: "2026-08-15T12:00:00Z",
    };
    await recordMetricSessionEvent({ ...input, event: "start" });
    const versions = async () =>
      (
        await query(
          `SELECT s.xmin::text AS session_version,a.xmin::text AS activity_version
      FROM fq_metric_sessions s JOIN fq_metric_session_activity a USING(map_id,session_id)
      WHERE s.map_id=$1 AND s.session_id=$2 AND a.player_uid='member-a'`,
          [secondMapId, input.sessionId],
        )
      ).rows[0];
    const before = await versions();
    await recordMetricSessionEvent({
      ...input,
      event: "heartbeat",
      uids: ["member-b", "member-a"],
    });
    expect(await versions()).toEqual(before);
    expect(
      (
        await query(
          "SELECT COUNT(*)::int n FROM fq_metric_session_activity WHERE map_id=$1 AND session_id=$2",
          [secondMapId, input.sessionId],
        )
      ).rows[0].n,
    ).toBe(2);
    await query(
      "DELETE FROM fq_metric_sessions WHERE map_id=$1 AND session_id=$2",
      [secondMapId, input.sessionId],
    );
  });

  it("容量采样按日去重，仅管理员能读取聚合监测信息", async () => {
    await sampleStorage();
    await sampleStorage();
    const { storage } = (await admin.get("/api/system/status").expect(200)).body
      .data;
    expect(storage.bytes).toBeGreaterThan(0);
    expect(
      storage.samples.filter((s) => s.date === storage.samples.at(-1).date),
    ).toHaveLength(1);
    expect(storage.queries.total).toBeGreaterThan(0);
    expect(storage.queries).not.toHaveProperty("sql");
    await normalUser.get("/api/system/status").expect(403);
  });

  it("文件夹、文件上传、列表、下载和级联删除形成闭环", async () => {
    const oversizedIndex = await admin
      .post(`/api/maps/${mapId}/files/upload`)
      .field("items[1]", "invalid")
      .expect(400);
    expect(oversizedIndex.body.error.code).toBe("LIMIT_FIELD_ARRAY_INDEX");
    const oversizedFile = await admin
      .post(`/api/maps/${mapId}/files/upload`)
      .attach("files", Buffer.alloc(config.uploadMaxBytes + 1), "too-large.txt")
      .expect(400);
    expect(oversizedFile.body.error.code).toBe("LIMIT_FILE_SIZE");
    const unchanged = await admin.get(`/api/maps/${mapId}/files`).expect(200);
    expect(unchanged.body.data).toHaveLength(0);
    const rejected = await admin
      .post(`/api/maps/${mapId}/files/upload`)
      .attach("files", Buffer.from("echo unsafe"), {
        filename: "伪装脚本.sh",
        contentType: "application/octet-stream",
      })
      .expect(400);
    expect(rejected.body.error.code).toBe("FILE_TYPE_REJECTED");
    const folder = await admin
      .post(`/api/maps/${mapId}/files/folder`)
      .send({ name: "验收目录" })
      .expect(201);
    const upload = await admin
      .post(
        `/api/maps/${mapId}/files/upload?folder=${encodeURIComponent("验收目录")}`,
      )
      .attach("files", Buffer.from("fengqi acceptance file"), "acceptance.txt")
      .expect(201);
    expect(upload.body.data).toHaveLength(1);
    const file = upload.body.data[0];
    const list = await admin
      .get(`/api/maps/${mapId}/files?folder=${encodeURIComponent("验收目录")}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    const downloaded = await admin
      .get(`/api/maps/${mapId}/files/${file.id}/download`)
      .expect(200);
    expect(downloaded.headers["content-disposition"]).toContain("attachment");
    expect(downloaded.text).toBe("fengqi acceptance file");
    await admin
      .delete(`/api/maps/${mapId}/files/${folder.body.data.id}`)
      .expect(200);
    const emptyList = await admin
      .get(`/api/maps/${mapId}/files?folder=${encodeURIComponent("验收目录")}`)
      .expect(200);
    expect(emptyList.body.data).toHaveLength(0);
    const literalFolders = [];
    for (const name of ["a_", "ab", "a%", "目录😀"]) {
      const created = await admin
        .post(`/api/maps/${mapId}/files/folder`)
        .send({ name })
        .expect(201);
      literalFolders.push(created.body.data);
      await admin
        .post(
          `/api/maps/${mapId}/files/upload?folder=${encodeURIComponent(name)}`,
        )
        .attach("files", Buffer.from(name), "literal.txt")
        .expect(201);
      const listed = await admin
        .get(`/api/maps/${mapId}/files?folder=${encodeURIComponent(name)}`)
        .expect(200);
      expect(listed.body.data).toHaveLength(1);
    }
    await admin
      .delete(`/api/maps/${mapId}/files/${literalFolders[0].id}`)
      .expect(200);
    for (const folder of literalFolders.slice(1)) {
      const remaining = await admin
        .get(
          `/api/maps/${mapId}/files?folder=${encodeURIComponent(folder.name)}`,
        )
        .expect(200);
      expect(remaining.body.data).toHaveLength(1);
      await admin.delete(`/api/maps/${mapId}/files/${folder.id}`).expect(200);
    }
  });

  it("公开抽奖支持报名、防重复、开奖、状态受控永久删除与级联清理", async () => {
    const campaign = await admin
      .post(`/api/maps/${mapId}/lotteries`)
      .send({
        title: "全链路验收抽奖",
        description: "公开页验收",
        winnerCount: 1,
        rewardConfig: [{ giftId, quantity: 1 }],
      })
      .expect(201);
    const campaignId = campaign.body.data.id;
    const token = campaign.body.data.publicPath.split("/").at(-1);
    const publicBefore = await request(app)
      .get(`/api/public/lotteries/${token}`)
      .expect(200);
    expect(publicBefore.body.data.participantCount).toBe(0);
    await request(app)
      .post(`/api/public/lotteries/${token}/entries`)
      .send({ playerName: "参与者甲", playerUid: "lottery-player-a" })
      .expect(201);
    await request(app)
      .post(`/api/public/lotteries/${token}/entries`)
      .send({ playerName: "参与者甲", playerUid: "lottery-player-a" })
      .expect(409);
    await request(app)
      .post(`/api/public/lotteries/${token}/entries`)
      .send({ playerName: "参与者乙", playerUid: "lottery-player-b" })
      .expect(201);
    const draw = await admin
      .post(`/api/maps/${mapId}/lotteries/${campaignId}/draw`)
      .expect(200);
    expect(draw.body.data).toHaveLength(1);
    const publicAfter = await request(app)
      .get(`/api/public/lotteries/${token}`)
      .expect(200);
    expect(publicAfter.body.data.status).toBe("drawn");
    expect(publicAfter.body.data.participantCount).toBe(2);
    expect(publicAfter.body.data.winners).toHaveLength(1);

    await normalUser
      .delete(`/api/maps/${mapId}/lotteries/${campaignId}/permanent`)
      .expect(403);
    await admin
      .delete(`/api/maps/${secondMapId}/lotteries/${campaignId}/permanent`)
      .expect(404);
    const entriesBeforeDelete = await query(
      "SELECT COUNT(*)::int AS count FROM lottery_entries WHERE campaign_id=$1",
      [campaignId],
    );
    expect(entriesBeforeDelete.rows[0].count).toBe(2);
    await admin
      .delete(`/api/maps/${mapId}/lotteries/${campaignId}/permanent`)
      .expect(200);
    await request(app).get(`/api/public/lotteries/${token}`).expect(404);
    const entriesAfterDelete = await query(
      "SELECT COUNT(*)::int AS count FROM lottery_entries WHERE campaign_id=$1",
      [campaignId],
    );
    expect(entriesAfterDelete.rows[0].count).toBe(0);

    const futureCampaign = await admin
      .post(`/api/maps/${mapId}/lotteries`)
      .send({
        title: "未到期群抽",
        drawAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      })
      .expect(201);
    const futureCampaignId = futureCampaign.body.data.id;
    const blockedDelete = await admin
      .delete(`/api/maps/${mapId}/lotteries/${futureCampaignId}/permanent`)
      .expect(409);
    expect(blockedDelete.body.error.code).toBe("LOTTERY_DELETE_NOT_ALLOWED");
    await admin
      .delete(`/api/maps/${mapId}/lotteries/${futureCampaignId}`)
      .expect(200);
    await admin
      .delete(`/api/maps/${mapId}/lotteries/${futureCampaignId}/permanent`)
      .expect(200);

    const expiredCampaign = await admin
      .post(`/api/maps/${mapId}/lotteries`)
      .send({
        title: "已到期未开奖群抽",
        drawAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      })
      .expect(201);
    const expiredCampaignId = expiredCampaign.body.data.id;
    await admin
      .delete(`/api/maps/${mapId}/lotteries/${expiredCampaignId}/permanent`)
      .expect(200);
    const campaigns = await admin
      .get(`/api/maps/${mapId}/lotteries`)
      .expect(200);
    expect(
      campaigns.body.data.some((item) =>
        [campaignId, futureCampaignId, expiredCampaignId].includes(item.id),
      ),
    ).toBe(false);
    const deleteAudits = await query(
      `SELECT resource_id FROM audit_logs
        WHERE action='lottery.delete' AND map_id=$1
        ORDER BY id`,
      [mapId],
    );
    expect(deleteAudits.rows.map((row) => Number(row.resource_id))).toEqual([
      campaignId,
      futureCampaignId,
      expiredCampaignId,
    ]);
  });

  it("报名与开奖并发时，等待活动锁后重新验证报名状态", async () => {
    const campaign = await admin
      .post(`/api/maps/${mapId}/lotteries`)
      .send({ title: "并发报名状态验证" })
      .expect(201);
    const campaignId = campaign.body.data.id;
    const token = campaign.body.data.publicPath.split("/").at(-1);
    const client = await pool.connect();
    let entryRequest;
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT id FROM lottery_campaigns WHERE id=$1 FOR UPDATE",
        [campaignId],
      );
      entryRequest = request(app)
        .post(`/api/public/lotteries/${token}/entries`)
        .send({ playerName: "并发参与者", playerUid: "concurrent-entry" })
        .then((response) => response);
      let blocked = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const waiting = await query(`SELECT 1 FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock'
            AND query LIKE '%lottery_campaigns%' AND query LIKE '%FOR SHARE%'`);
        if (waiting.rowCount) {
          blocked = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(blocked).toBe(true);
      await client.query(
        "UPDATE lottery_campaigns SET status='drawn' WHERE id=$1",
        [campaignId],
      );
      await client.query("COMMIT");
      expect((await entryRequest).status).toBe(409);
      expect(
        (
          await query(
            "SELECT COUNT(*)::int AS count FROM lottery_entries WHERE campaign_id=$1",
            [campaignId],
          )
        ).rows[0].count,
      ).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      client.release();
      if (entryRequest) await entryRequest;
      await query("DELETE FROM lottery_campaigns WHERE id=$1", [campaignId]);
    }
  });

  it("个人资料、密码更新、退出登录和重新登录均有效", async () => {
    await normalUser
      .patch("/api/auth/profile")
      .send({
        displayName: "验收普通用户",
        phone: "13800000000",
        profile: { description: "全链路" },
      })
      .expect(200);
    const profile = await normalUser.get("/api/auth/me").expect(200);
    expect(profile.body.data.user.displayName).toBe("验收普通用户");
    expect(profile.body.data.user.profile.description).toBe("全链路");
    await normalUser
      .patch("/api/auth/profile")
      .send({ displayName: "仅修改姓名" })
      .expect(200);
    const partialProfile = await normalUser.get("/api/auth/me").expect(200);
    expect(partialProfile.body.data.user).toMatchObject({
      displayName: "仅修改姓名",
      phone: "13800000000",
      profile: { description: "全链路" },
    });
    await normalUser
      .post("/api/auth/password")
      .send({
        currentPassword: userPassword,
        newPassword: "Ab1!x",
      })
      .expect(400);
    await normalUser
      .post("/api/auth/password")
      .send({ currentPassword: userPassword, newPassword: updatedUserPassword })
      .expect(200);
    await normalUser.post("/api/auth/logout").expect(200);
    await normalUser.get("/api/auth/me").expect(401);
    await normalUser
      .post("/api/auth/login")
      .send({ username: "test-user", password: userPassword })
      .expect(401);
    await normalUser
      .post("/api/auth/login")
      .send({ username: "test-user", password: updatedUserPassword })
      .expect(200);
  });

  it("配置写入先等待地图锁，不占用清理所需的配置行", async () => {
    const created = await admin
      .post("/api/maps")
      .send({ name: "锁顺序隔离项目" })
      .expect(201);
    const lockMapId = created.body.data.id;
    const blocker = await pool.connect();
    let pending;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM maps WHERE id=$1 FOR UPDATE", [
        lockMapId,
      ]);
      pending = admin
        .put(`/api/maps/${lockMapId}/config`)
        .send({ globals: [{ key: "lock_order", value: 1 }] })
        .then((response) => response);
      let waiting = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const locks = await query(`SELECT 1 FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock'
            AND query LIKE '%FROM maps%' AND query LIKE '%FOR KEY SHARE%'`);
        if (locks.rowCount) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      const unlockedChild = await blocker.query(
        "SELECT map_id FROM map_configs WHERE map_id=$1 FOR UPDATE NOWAIT",
        [lockMapId],
      );
      expect(unlockedChild.rowCount).toBe(1);
      await blocker.query("COMMIT");
      const saved = await pending;
      expect(saved.status).toBe(200);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      if (pending) await pending;
      await query("DELETE FROM maps WHERE id=$1", [lockMapId]);
    }
  });

  it("审计写入失败时，权限、投递、配置、清理与发布一起回滚", async () => {
    const mapName = "审计回滚隔离项目";
    const auditMap = await admin
      .post("/api/maps")
      .send({ name: mapName })
      .expect(201);
    const auditMapId = auditMap.body.data.id;
    const base = `/api/maps/${auditMapId}`;
    const account = await admin
      .post("/api/admin/users")
      .send({
        username: "audit-rollback-user",
        displayName: "审计回滚用户",
        password: userPassword,
        role: "user",
      })
      .expect(201);
    const accountId = account.body.data.id;
    const accountSession = request.agent(app);
    await accountSession
      .post("/api/auth/login")
      .send({ username: "audit-rollback-user", password: userPassword })
      .expect(200);
    await admin
      .put(`/api/admin/users/${accountId}/maps/${auditMapId}`)
      .send({ permissions: ["map.view", "metrics.view"] })
      .expect(200);
    const player = await admin
      .post(`${base}/players`)
      .send({ uid: "audit-player", name: "审计测试玩家" })
      .expect(201);
    const auditPlayerId = player.body.data.id;
    await admin
      .post(`${base}/messages`)
      .send({
        playerIds: [auditPlayerId],
        subject: "原始消息",
        content: "回滚后保留",
      })
      .expect(201);
    const key = await admin
      .post(`${base}/api-keys`)
      .send({
        name: "审计测试Key",
        permissions: ["game.players.write"],
      })
      .expect(201);
    const board = await admin
      .post(`${base}/leaderboards`)
      .send({
        leaderboardKey: "audit_board",
        name: "审计测试榜单",
      })
      .expect(201);
    const boardId = board.body.data.id;
    await query(
      `INSERT INTO leaderboard_entries(leaderboard_id,player_uid,player_name,score)
      VALUES($1,'audit-player','审计测试玩家',10)`,
      [boardId],
    );
    const campaign = await admin
      .post(`${base}/lotteries`)
      .send({ title: "审计测试抽奖" })
      .expect(201);
    const campaignId = campaign.body.data.id;
    const auditFile = await admin
      .post(`${base}/files/upload`)
      .attach(
        "files",
        Buffer.from("audit-file-preserved"),
        "audit-existing.txt",
      )
      .expect(201);
    const auditFileId = auditFile.body.data[0].id;
    await query(
      `INSERT INTO lottery_entries(campaign_id,participant_key,player_name)
      VALUES($1,'audit-entry','审计测试参与者')`,
      [campaignId],
    );
    await recordMetricSessionEvent({
      mapId: auditMapId,
      sessionId: "audit-session",
      uids: ["audit-player"],
      event: "start",
    });
    const snapshot = async () => {
      const scopes = [
        ["maps", "id=$1"],
        ["map_configs", "map_id=$1"],
        ["map_permissions", "map_id=$1"],
        ["api_keys", "map_id=$1"],
        ["players", "map_id=$1"],
        ["player_messages", "map_id=$1"],
        ["leaderboards", "map_id=$1"],
        ["lottery_campaigns", "map_id=$1"],
        ["map_files", "map_id=$1"],
        ["fq_metric_sessions", "map_id=$1"],
        ["fq_metric_session_activity", "map_id=$1"],
        [
          "lottery_entries",
          "campaign_id IN (SELECT id FROM lottery_campaigns WHERE map_id=$1)",
        ],
        [
          "leaderboard_entries",
          "leaderboard_id IN (SELECT id FROM leaderboards WHERE map_id=$1)",
        ],
        [
          "leaderboard_snapshots",
          "leaderboard_id IN (SELECT id FROM leaderboards WHERE map_id=$1)",
        ],
      ];
      const state = {};
      for (const [table, where] of scopes) {
        state[table] = (
          await query(
            `SELECT to_jsonb(t) AS row FROM ${table} t WHERE ${where}
          ORDER BY to_jsonb(t)::text`,
            [auditMapId],
          )
        ).rows;
      }
      state.user = (
        await query("SELECT to_jsonb(t) AS row FROM users t WHERE id=$1", [
          accountId,
        ])
      ).rows;
      state.sessions = (
        await query(
          "SELECT to_jsonb(t) AS row FROM sessions t WHERE user_id=$1 ORDER BY token_hash",
          [accountId],
        )
      ).rows;
      return state;
    };
    const before = await snapshot();
    await query(`CREATE FUNCTION test_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'isolated audit failure'; END $$`);
    await query(
      "CREATE TRIGGER test_reject_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION test_reject_audit()",
    );
    try {
      const attempts = [
        [
          "清理运行数据",
          () =>
            admin.post(`${base}/runtime/clear`).send({ confirmName: mapName }),
        ],
        [
          "配置保存",
          () =>
            admin
              .put(`${base}/config`)
              .send({ globals: [{ key: "rollback", value: 1 }] }),
        ],
        ["玩家删除", () => admin.delete(`${base}/players/${auditPlayerId}`)],
        [
          "消息投递",
          () =>
            admin.post(`${base}/messages`).send({
              playerIds: [auditPlayerId],
              subject: "不可投递",
              content: "不得生成",
            }),
        ],
        [
          "账号停用",
          () =>
            admin
              .patch(`/api/admin/users/${accountId}`)
              .send({ status: "disabled" }),
        ],
        [
          "密码重置",
          () =>
            admin
              .post(`/api/admin/users/${accountId}/password`)
              .send({ password: updatedUserPassword }),
        ],
        [
          "权限撤销",
          () =>
            admin
              .put(`/api/admin/users/${accountId}/maps/${auditMapId}`)
              .send({ permissions: [] }),
        ],
        [
          "Key创建",
          () =>
            admin
              .post(`${base}/api-keys`)
              .send({ name: "不可创建", permissions: ["game.players.write"] }),
        ],
        ["Key停用", () => admin.delete(`${base}/api-keys/${key.body.data.id}`)],
        [
          "快照发布",
          () =>
            admin
              .post(`${base}/leaderboards/${boardId}/publish`)
              .send({ limit: 100 }),
        ],
        ["群抽开奖", () => admin.post(`${base}/lotteries/${campaignId}/draw`)],
        ["群抽取消", () => admin.delete(`${base}/lotteries/${campaignId}`)],
        [
          "文件上传",
          () =>
            admin
              .post(`${base}/files/upload`)
              .attach("files", Buffer.from("isolated"), "audit.txt"),
        ],
        ["文件删除", () => admin.delete(`${base}/files/${auditFileId}`)],
      ];
      for (const [label, invoke] of attempts) {
        const failed = await invoke().expect(500);
        expect(failed.body.error.code, label).toBe("INTERNAL_ERROR");
        expect(await snapshot(), label).toEqual(before);
      }
      await accountSession.get("/api/auth/me").expect(200);
      const preservedFile = await admin
        .get(`${base}/files/${auditFileId}/download`)
        .expect(200);
      expect(preservedFile.text).toBe("audit-file-preserved");
    } finally {
      await query("DROP TRIGGER test_reject_audit ON audit_logs");
      await query("DROP FUNCTION test_reject_audit()");
      await query("DELETE FROM maps WHERE id=$1", [auditMapId]);
      await query("DELETE FROM users WHERE id=$1", [accountId]);
    }
  }, 20_000);

  it("管理员运维、审计、清理、凭据停用和地图归档完整生效", async () => {
    await normalUser
      .post(`/api/maps/${mapId}/runtime/clear`)
      .send({ confirmName: "全链路验收地图" })
      .expect(403);
    await admin.get("/api/system/status").expect(200);
    const audit = await admin.get("/api/system/audit?limit=100").expect(200);
    const auditRows = [...audit.body.data];
    for (let page = 2; (page - 1) * 100 < audit.body.pagination.total; page++) {
      auditRows.push(
        ...(
          await admin
            .get(`/api/system/audit?limit=100&page=${page}`)
            .expect(200)
        ).body.data,
      );
    }
    expect(auditRows.some((item) => item.action === "lottery.draw")).toBe(true);
    expect(
      auditRows.some((item) => item.action === "gift.entitlements.set"),
    ).toBe(true);
    await admin
      .post(`/api/maps/${mapId}/runtime/clear`)
      .send({ confirmName: "名称不匹配" })
      .expect(409);
    const cleared = await admin
      .post(`/api/maps/${mapId}/runtime/clear`)
      .send({ confirmName: "全链路验收地图" })
      .expect(200);
    expect(cleared.body.data.players).toBe(1);
    expect(cleared.body.data.logs).toBe(1);
    expect(cleared.body.data.metrics).toBe(1);
    expect(cleared.body.data.automaticMetricSessions).toBe(15);
    expect(cleared.body.data.analyticsAttempts).toBe(1);
    expect(cleared.body.data.analyticsDifficultyRuns).toBe(6);
    expect(cleared.body.data.analyticsChoices).toBe(3);
    for (const table of [
      "analytics_difficulty_runs",
      "analytics_attempts",
      "analytics_choices",
      "analytics_events",
    ]) {
      expect(
        (
          await query(
            `SELECT COUNT(*)::int AS count FROM ${table} WHERE map_id=$1`,
            [mapId],
          )
        ).rows[0].count,
      ).toBe(0);
    }
    expect(
      (await admin.get(`/api/maps/${mapId}`).expect(200)).body.data
        .analyticsFeatures,
    ).toHaveLength(3);
    expect(cleared.body.data.leaderboardEntries).toBe(2);
    expect(cleared.body.data.leaderboardSnapshots).toBe(2);
    expect(cleared.body.data.leaderboardDailyCollections).toBe(4);
    expect(cleared.body.data.riskEvents).toBe(1);
    expect(cleared.body.data.playerArchives).toBe(2);
    expect(cleared.body.data.globalArchives).toBe(1);
    expect(cleared.body.data.entitlements).toBe(1);
    const pointsAfterClear = await admin
      .get(`/api/maps/${mapId}/points`)
      .expect(200);
    expect(pointsAfterClear.body.data[0].triggerCount).toBe(0);

    await admin.delete(`/api/maps/${mapId}/anchors/${anchorId}`).expect(200);
    await admin.delete(`/api/maps/${mapId}/points/${pointId}`).expect(200);
    await admin.delete(`/api/maps/${mapId}/gifts/${giftId}`).expect(200);
    await admin.delete(`/api/maps/${mapId}/api-keys/${gameKeyId}`).expect(200);
    await request(app)
      .post("/api/fq/logs")
      .set("fq-map-key", gameToken)
      .send({ context: "disabled key" })
      .expect(401);
    await admin
      .delete(`/api/maps/${mapId}/api-keys/${deniedMetricKeyId}`)
      .expect(200);
    await admin
      .delete(`/api/maps/${mapId}/api-keys/${metricKeyId}`)
      .expect(200);
    await admin
      .delete(`/api/maps/${mapId}/api-keys/${sharedMapKeyId}`)
      .expect(200);
    await admin.delete(`/api/maps/${mapId}`).expect(200);
    expect((await admin.get("/api/maps").expect(200)).body.data).toHaveLength(
      0,
    );
    expect(
      (await normalUser.get("/api/maps").expect(200)).body.data,
    ).toHaveLength(0);
  });

  it("永久删除地图经过双重服务端校验并清除数据库与上传目录", async () => {
    const mapName = "全链路验收地图";
    const confirmation = { confirmMapId: mapId, confirmName: mapName };

    await normalUser
      .delete(`/api/maps/${mapId}/permanent`)
      .send(confirmation)
      .expect(403);
    const mismatch = await admin
      .delete(`/api/maps/${mapId}/permanent`)
      .send({ confirmMapId: mapId, confirmName: "错误地图名称" })
      .expect(409);
    expect(mismatch.body.error.code).toBe("MAP_DELETE_CONFIRMATION_MISMATCH");

    const deleteKeyResponse = await admin
      .post(`/api/maps/${mapId}/api-keys`)
      .send({
        name: "永久删除验收 Key",
        permissions: ["game.players.write"],
      })
      .expect(201);
    const deleteToken = deleteKeyResponse.body.data.token;
    const player = await query(
      `INSERT INTO players(map_id,uid,name)
       VALUES($1,'delete-player','待删玩家')
       ON CONFLICT(map_id,uid)
       DO UPDATE SET name=EXCLUDED.name
       RETURNING id`,
      [mapId],
    );
    await query(
      `INSERT INTO fq_player_archives(map_id,player_uid,archive_data)
       VALUES($1,'delete-player',$2::jsonb)
       ON CONFLICT(map_id,player_uid)
       DO UPDATE SET archive_data=EXCLUDED.archive_data`,
      [mapId, JSON.stringify({ deleteCheck: true })],
    );
    await query(
      `INSERT INTO fq_global_archives(map_id,archive_data)
       VALUES($1,$2::jsonb)
       ON CONFLICT(map_id)
       DO UPDATE SET archive_data=EXCLUDED.archive_data`,
      [mapId, JSON.stringify({ deleteCheck: true })],
    );
    const gift = await query(
      `INSERT INTO gifts(map_id,gift_key,name)
       VALUES($1,'delete-check-gift','永久删除验收礼包')
       RETURNING id`,
      [mapId],
    );
    await query(
      `INSERT INTO gift_entitlements(map_id,gift_id,player_id,value)
       VALUES($1,$2,$3,1)`,
      [mapId, gift.rows[0].id, player.rows[0].id],
    );
    await query(
      `INSERT INTO player_messages(map_id,player_id,subject,content,created_by)
       VALUES($1,$2,'永久删除验收','待删除',$3)`,
      [mapId, player.rows[0].id, userId],
    );
    await query(
      `INSERT INTO anchors(map_id,name)
       VALUES($1,'永久删除验收主播')`,
      [mapId],
    );
    await query(
      `INSERT INTO tracking_points(map_id,point_key,name)
       VALUES($1,'delete-check-point','永久删除验收埋点')`,
      [mapId],
    );
    await query(
      `INSERT INTO map_logs(map_id,context)
       VALUES($1,'永久删除验收日志')`,
      [mapId],
    );
    await query(
      `INSERT INTO map_metrics(map_id,metric_date,cumulative_users)
       VALUES($1,'2026-07-16',1)
       ON CONFLICT(map_id,metric_date)
       DO UPDATE SET cumulative_users=EXCLUDED.cumulative_users`,
      [mapId],
    );
    await recordMetricSessionEvent({
      mapId,
      sessionId: "delete-check-session",
      uids: ["delete-player"],
      event: "start",
      now: "2026-07-16T04:00:00Z",
    });
    const leaderboard = await query(
      `INSERT INTO leaderboards(map_id,leaderboard_key,name)
       VALUES($1,'delete-check-board','永久删除验收榜单')
       RETURNING id`,
      [mapId],
    );
    await query(
      `INSERT INTO leaderboard_entries(leaderboard_id,player_uid,player_name,score)
       VALUES($1,'delete-player','待删玩家',10)`,
      [leaderboard.rows[0].id],
    );
    const snapshot = await query(
      `INSERT INTO leaderboard_snapshots(leaderboard_id,entry_count,published_by)
       VALUES($1,1,$2)
       RETURNING id`,
      [leaderboard.rows[0].id, userId],
    );
    await query(
      `INSERT INTO leaderboard_snapshot_entries(snapshot_id,rank,player_uid,player_name,score)
       VALUES($1,1,'delete-player','待删玩家',10)`,
      [snapshot.rows[0].id],
    );
    const riskRule = await query(
      `INSERT INTO risk_rules(map_id,rule_key,name)
       VALUES($1,'delete-check-rule','永久删除验收规则')
       RETURNING id`,
      [mapId],
    );
    await query(
      `INSERT INTO risk_events(map_id,event_key,rule_id,rule_key,rule_name,severity,player_uid,player_name)
       VALUES($1,'delete-check-event',$2,'delete-check-rule','永久删除验收规则','high','delete-player','待删玩家')`,
      [mapId, riskRule.rows[0].id],
    );
    const campaign = await query(
      `INSERT INTO lottery_campaigns(map_id,public_token,title,created_by)
       VALUES($1,'delete-check-public-token','永久删除验收群抽',$2)
       RETURNING id`,
      [mapId, userId],
    );
    await query(
      `INSERT INTO lottery_entries(campaign_id,participant_key,player_name)
       VALUES($1,'delete-check-player','永久删除验收参与者')`,
      [campaign.rows[0].id],
    );
    await admin
      .post(`/api/maps/${mapId}/files/upload`)
      .attach(
        "files",
        Buffer.from("permanent deletion acceptance"),
        "permanent-delete.txt",
      )
      .expect(201);

    const mapUploadDir = path.join(config.uploadDir, `map-${mapId}`);
    expect((await readdir(mapUploadDir)).length).toBeGreaterThan(0);

    await query(`
      CREATE OR REPLACE FUNCTION test_reject_map_delete()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'forced map delete rollback';
      END;
      $$
    `);
    await query(`
      CREATE TRIGGER test_reject_map_delete
      BEFORE DELETE ON maps
      FOR EACH ROW EXECUTE FUNCTION test_reject_map_delete()
    `);
    try {
      await admin
        .delete(`/api/maps/${mapId}/permanent`)
        .send(confirmation)
        .expect(500);
    } finally {
      await query("DROP TRIGGER IF EXISTS test_reject_map_delete ON maps");
      await query("DROP FUNCTION IF EXISTS test_reject_map_delete()");
    }
    await admin.get(`/api/maps/${mapId}`).expect(200);
    await access(mapUploadDir);
    expect(
      (await readdir(config.uploadDir)).some((name) =>
        name.startsWith(`.deleting-map-${mapId}-`),
      ),
    ).toBe(false);

    const deleted = await admin
      .delete(`/api/maps/${mapId}/permanent`)
      .send(confirmation)
      .expect(200);
    expect(deleted.body.data).toMatchObject({
      id: mapId,
      name: mapName,
      fileCleanup: { directoryExisted: true },
    });
    await admin.get(`/api/maps/${mapId}`).expect(404);
    await admin
      .delete(`/api/maps/${mapId}/permanent`)
      .send(confirmation)
      .expect(404);
    await request(app)
      .post("/api/fq/players/upsert")
      .set("fq-map-key", deleteToken)
      .send({ players: [{ uid: "after-delete", name: "删除后请求" }] })
      .expect(401);

    for (const table of [
      "map_permissions",
      "map_configs",
      "players",
      "gifts",
      "gift_entitlements",
      "anchors",
      "tracking_points",
      "map_logs",
      "map_files",
      "map_metrics",
      "analytics_difficulty_runs",
      "analytics_attempts",
      "analytics_choices",
      "analytics_events",
      "fq_metric_session_activity",
      "fq_metric_sessions",
      "api_keys",
      "player_messages",
      "lottery_campaigns",
      "feedback_responses",
      "leaderboards",
      "risk_rules",
      "risk_events",
      "fq_player_archives",
      "fq_global_archives",
    ]) {
      const count = await query(
        `SELECT COUNT(*)::int AS count FROM ${table} WHERE map_id=$1`,
        [mapId],
      );
      expect(count.rows[0].count, table).toBe(0);
    }
    expect(
      (
        await query(
          "SELECT COUNT(*)::int AS count FROM leaderboard_entries WHERE leaderboard_id=$1",
          [leaderboard.rows[0].id],
        )
      ).rows[0].count,
    ).toBe(0);
    expect(
      (
        await query(
          "SELECT COUNT(*)::int AS count FROM leaderboard_snapshots WHERE leaderboard_id=$1",
          [leaderboard.rows[0].id],
        )
      ).rows[0].count,
    ).toBe(0);
    expect(
      (
        await query(
          "SELECT COUNT(*)::int AS count FROM leaderboard_snapshot_entries WHERE snapshot_id=$1",
          [snapshot.rows[0].id],
        )
      ).rows[0].count,
    ).toBe(0);
    expect(
      (
        await query(
          "SELECT COUNT(*)::int AS count FROM lottery_entries WHERE campaign_id=$1",
          [campaign.rows[0].id],
        )
      ).rows[0].count,
    ).toBe(0);

    const deleteAudit = await query(
      `SELECT map_id,details
         FROM audit_logs
        WHERE action='map.delete' AND resource_id=$1
        ORDER BY id DESC
        LIMIT 1`,
      [mapId],
    );
    expect(deleteAudit.rows[0].map_id).toBeNull();
    expect(deleteAudit.rows[0].details).toMatchObject({
      mapId,
      name: mapName,
      fileCleanup: "completed",
      directoryExisted: true,
    });
    const historicalAudit = await query(
      `SELECT COUNT(*)::int AS count
         FROM audit_logs
        WHERE action='map.create' AND resource_id=$1 AND map_id IS NULL`,
      [mapId],
    );
    expect(historicalAudit.rows[0].count).toBe(1);
    await expect(access(mapUploadDir)).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(
      (await readdir(config.uploadDir)).some((name) =>
        name.startsWith(`.deleting-map-${mapId}-`),
      ),
    ).toBe(false);
  });
});
