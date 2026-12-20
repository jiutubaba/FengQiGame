import pino from "pino";
import { describe, expect, it } from "vitest";
import { LOG_REDACT_PATHS, operationPath } from "../../app.js";
import { validationHint, responseLog } from "../../middleware/diagnostics.js";

describe("日志脱敏", () => {
  it("请求凭据和响应 Set-Cookie 不写入日志", () => {
    const rows = [];
    const logger = pino(
      { redact: LOG_REDACT_PATHS },
      { write: (line) => rows.push(JSON.parse(line)) },
    );

    logger.info({
      req: {
        headers: {
          cookie: "fq_session=request-secret",
          authorization: "Bearer request-secret",
          "fq-map-key": "map-secret",
        },
      },
      res: {
        headers: {
          "set-cookie": "fq_session=response-secret; HttpOnly",
          "content-type": "application/json",
        },
      },
      password: "password-secret",
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].req.headers.cookie).toBe("[Redacted]");
    expect(rows[0].req.headers.authorization).toBe("[Redacted]");
    expect(rows[0].req.headers["fq-map-key"]).toBe("[Redacted]");
    expect(rows[0].res.headers["set-cookie"]).toBe("[Redacted]");
    expect(rows[0].res.headers["content-type"]).toBe("application/json");
    expect(rows[0].password).toBe("[Redacted]");
  });
});

it("访问日志只保留操作类别，问卷地址与玩家字段不入日志", () => {
  expect(operationPath("/api/public/feedback/demo-only")).toBe("/api/public/_");
  expect(operationPath("/feedback/demo-only")).toBe("/_");
  expect(operationPath("/api/maps/19/players?q=sample")).toBe("/api/maps/_");
  expect(operationPath("/api/fq/metrics/sessions/heartbeat?name=sample")).toBe(
    "/api/fq/metrics/sessions/heartbeat",
  );
});

it("游戏校验失败只记录固定路由、协议字段和校验类别", () => {
  const field = validationHint("body", {
    path: ["entries", 17, "score"],
    code: "too_big",
    message: "private-value",
  });
  const raw = {
    req: {
      originalUrl:
        "/api/fq/leaderboards/private-board/entries?uid=private-player",
      route: { path: "/leaderboards/:leaderboardKey/entries" },
      apiKey: { name: "private-key" },
    },
    locals: { validationHint: field },
  };
  expect(responseLog({ statusCode: 400, raw })).toEqual({
    statusCode: 400,
    clientRoute: "/leaderboards/:leaderboardKey/entries",
    validation: { source: "body", field: "entries.score", rule: "too_big" },
  });
  expect(responseLog({ statusCode: 200, raw })).toEqual({ statusCode: 200 });
  expect(
    responseLog({
      statusCode: 400,
      raw: { ...raw, req: { originalUrl: "/api/maps/1/players" } },
    }),
  ).toEqual({ statusCode: 400 });
  expect(
    responseLog({
      statusCode: 400,
      raw: {
        req: { originalUrl: "/api/fq/bootstrap" },
        locals: { invalidJson: true },
      },
    }),
  ).toEqual({ statusCode: 400, rejection: "invalid_json" });
});

it("动态存档键、未知规则和嵌套玩家字段不得进入监测记录", () => {
  for (const [path, field] of [
    [["values", "private-key"], "values"],
    [["players", 0, "profile", "private-key"], "players.profile"],
    [["players", 0, "private-key"], "players"],
    [["private-key"], "_"],
  ]) {
    expect(
      validationHint("body", {
        path,
        code: "private-key",
        input: "private-value",
      }),
    ).toEqual({ source: "body", field, rule: "other" });
  }
});
