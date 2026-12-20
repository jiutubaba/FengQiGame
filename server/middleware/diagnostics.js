// 日志只允许协议字段和校验类别。动态键、数组序号、输入值和 Zod 消息不入日志。
const fields = new Set([
  "uid",
  "uids",
  "players",
  "entries",
  "requestId",
  "expectedRevision",
  "values",
  "sessionId",
  "context",
  "playerCount",
  "date",
  "includeMessages",
  "includeProfile",
  "eventId",
  "playId",
  "ruleKey",
  "playerName",
  "count",
  "details",
  "occurredAt",
  "type",
  "feature",
  "runId",
  "version",
  "difficulty",
  "objectKey",
  "objectName",
  "messageId",
  "amount",
  "limit",
  "leaderboardKey",
]);
const itemFields = new Set([
  "uid",
  "name",
  "level",
  "gameLevel",
  "score",
  "gameCount",
  "metadata",
  "profile",
]);
const rules = new Set([
  "invalid_type",
  "invalid_value",
  "invalid_format",
  "invalid_key",
  "too_big",
  "too_small",
  "unrecognized_keys",
  "invalid_union",
  "not_multiple_of",
  "custom",
]);

export function validationHint(location, issue) {
  const [first, index, member] = issue?.path || [];
  let field = fields.has(first) ? first : "_";
  if (
    (first === "players" || first === "entries") &&
    Number.isInteger(index) &&
    itemFields.has(member)
  )
    field += "." + member;
  return {
    source: location === "params" ? "params" : "body",
    field,
    rule: rules.has(issue?.code) ? issue.code : "other",
  };
}

export function responseLog({ statusCode, raw }) {
  const result = { statusCode };
  if (statusCode !== 400) return result;
  const req = raw?.req;
  if (!req?.originalUrl?.startsWith("/api/fq/")) return result;
  const route = req.route?.path;
  // Express 注册的模板只包含固定字段，切勿使用实际路径、params 或 query。
  if (req.apiKey && typeof route === "string" && raw.locals?.validationHint) {
    result.clientRoute = route;
    result.validation = raw.locals.validationHint;
  } else {
    result.rejection = raw.locals?.invalidJson ? "invalid_json" : "bad_request";
  }
  return result;
}
