# 自动生成代码事实

> 由 `npm run ai:docs:build` 确定性生成，禁止手工修改。

- 项目：`fengqi-game-admin`
- 版本：`1.0.0`
- API 路由：108
- 地图权限：17
- 客户端权限：11
- 数据库迁移：11

## 地图权限

| 常量 | 权限值 |
| --- | --- |
| `MAP_VIEW` | `map.view` |
| `MAP_EDIT` | `map.edit` |
| `METRICS_VIEW` | `metrics.view` |
| `PLAYERS_VIEW` | `players.view` |
| `PLAYERS_MANAGE` | `players.manage` |
| `LEADERBOARDS_VIEW` | `leaderboards.view` |
| `LEADERBOARDS_MANAGE` | `leaderboards.manage` |
| `RISK_VIEW` | `risk.view` |
| `RISK_MANAGE` | `risk.manage` |
| `GIFTS_MANAGE` | `gifts.manage` |
| `FEEDBACK_VIEW` | `feedback.view` |
| `FEEDBACK_MANAGE` | `feedback.manage` |
| `ANCHORS_MANAGE` | `anchors.manage` |
| `POINTS_MANAGE` | `points.manage` |
| `LOGS_VIEW` | `logs.view` |
| `FILES_MANAGE` | `files.manage` |
| `API_KEYS_MANAGE` | `api_keys.manage` |

## 游戏客户端权限

- `game.archives.read`
- `game.archives.write`
- `game.gifts.read`
- `game.leaderboards.read`
- `game.leaderboards.write`
- `game.logs.write`
- `game.messages.read`
- `game.metrics.write`
- `game.players.write`
- `game.points.write`
- `game.risk.write`

## API 路由

| 方法 | 路径 | 守门 | 来源 |
| --- | --- | --- | --- |
| GET | `/api/admin/permissions` | requireAdmin, requireAuth | `server/routes/admin.js` |
| GET | `/api/admin/settings` | requireAdmin, requireAuth | `server/routes/admin.js` |
| PUT | `/api/admin/settings` | requireAdmin, requireAuth | `server/routes/admin.js` |
| GET | `/api/admin/users` | requireAdmin, requireAuth | `server/routes/admin.js` |
| POST | `/api/admin/users` | requireAdmin, requireAuth | `server/routes/admin.js` |
| PATCH | `/api/admin/users/:userId` | requireAdmin, requireAuth | `server/routes/admin.js` |
| GET | `/api/admin/users/:userId/maps` | requireAdmin, requireAuth | `server/routes/admin.js` |
| PUT | `/api/admin/users/:userId/maps/:mapId` | requireAdmin, requireAuth | `server/routes/admin.js` |
| POST | `/api/admin/users/:userId/password` | requireAdmin, requireAuth | `server/routes/admin.js` |
| POST | `/api/auth/login` | public | `server/routes/auth.js` |
| POST | `/api/auth/logout` | requireAuth | `server/routes/auth.js` |
| GET | `/api/auth/me` | requireAuth | `server/routes/auth.js` |
| POST | `/api/auth/password` | requireAuth | `server/routes/auth.js` |
| PATCH | `/api/auth/profile` | requireAuth | `server/routes/auth.js` |
| POST | `/api/auth/register` | public | `server/routes/auth.js` |
| POST | `/api/fq/analytics/events` | api:game.metrics.write, loadApiKey | `server/routes/game.js` |
| GET | `/api/fq/archives/global` | api:game.archives.read, loadApiKey | `server/routes/game/archives.js` |
| POST | `/api/fq/archives/global/save` | api:game.archives.write, loadApiKey | `server/routes/game/archives.js` |
| GET | `/api/fq/archives/players/:uid` | api:game.archives.read, loadApiKey | `server/routes/game/archives.js` |
| POST | `/api/fq/archives/players/:uid/save` | api:game.archives.write, loadApiKey | `server/routes/game/archives.js` |
| POST | `/api/fq/bootstrap` | api:game.archives.read, loadApiKey | `server/routes/game/archives.js` |
| POST | `/api/fq/deliveries/query` | api:game.gifts.read, loadApiKey | `server/routes/game/operations.js` |
| POST | `/api/fq/leaderboards/:leaderboardKey/entries` | api:game.leaderboards.write, loadApiKey | `server/routes/game/leaderboards.js` |
| POST | `/api/fq/leaderboards/:leaderboardKey/query` | api:game.leaderboards.read, loadApiKey | `server/routes/game/leaderboards.js` |
| POST | `/api/fq/logs` | api:game.logs.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/messages/:messageId/ack` | api:game.messages.read, loadApiKey | `server/routes/game/operations.js` |
| POST | `/api/fq/metrics` | api:game.metrics.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/metrics/sessions/end` | api:game.metrics.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/metrics/sessions/heartbeat` | api:game.metrics.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/metrics/sessions/start` | api:game.metrics.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/players/upsert` | api:game.players.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/points/:pointKey/increment` | api:game.points.write, loadApiKey | `server/routes/game/reports.js` |
| POST | `/api/fq/risk/events` | api:game.risk.write, loadApiKey | `server/routes/game/operations.js` |
| GET | `/api/maps/` | requireAuth | `server/routes/maps/map-lifecycle.js` |
| POST | `/api/maps/` | requireAdmin, requireAuth | `server/routes/maps/map-lifecycle.js` |
| DELETE | `/api/maps/:mapId` | requireAdmin, requireAuth | `server/routes/maps/map-lifecycle.js` |
| GET | `/api/maps/:mapId` | map:MAP_VIEW | `server/routes/maps/map-lifecycle.js` |
| PATCH | `/api/maps/:mapId` | map:MAP_EDIT | `server/routes/maps/map-lifecycle.js` |
| PUT | `/api/maps/:mapId/analytics-features` | map:MAP_VIEW, requireAdmin | `server/routes/maps/analytics.js` |
| GET | `/api/maps/:mapId/analytics/:feature` | map:METRICS_VIEW | `server/routes/maps/analytics.js` |
| GET | `/api/maps/:mapId/anchors` | map:ANCHORS_MANAGE | `server/routes/maps/resources.js` |
| POST | `/api/maps/:mapId/anchors` | map:ANCHORS_MANAGE | `server/routes/maps/resources.js` |
| DELETE | `/api/maps/:mapId/anchors/:resourceId` | map:ANCHORS_MANAGE | `server/routes/maps/resources.js` |
| PATCH | `/api/maps/:mapId/anchors/:resourceId` | map:ANCHORS_MANAGE | `server/routes/maps/resources.js` |
| GET | `/api/maps/:mapId/api-keys` | map:API_KEYS_MANAGE | `server/routes/maps/api-keys.js` |
| POST | `/api/maps/:mapId/api-keys` | map:API_KEYS_MANAGE | `server/routes/maps/api-keys.js` |
| DELETE | `/api/maps/:mapId/api-keys/:keyId` | map:API_KEYS_MANAGE | `server/routes/maps/api-keys.js` |
| GET | `/api/maps/:mapId/api-keys/:keyId` | map:API_KEYS_MANAGE | `server/routes/maps/api-keys.js` |
| GET | `/api/maps/:mapId/config` | map:MAP_VIEW | `server/routes/maps/map-lifecycle.js` |
| PUT | `/api/maps/:mapId/config` | map:MAP_EDIT | `server/routes/maps/map-lifecycle.js` |
| GET | `/api/maps/:mapId/feedback` | map:FEEDBACK_VIEW | `server/routes/maps/feedback.js` |
| POST | `/api/maps/:mapId/feedback/read` | map:FEEDBACK_VIEW | `server/routes/maps/feedback.js` |
| POST | `/api/maps/:mapId/feedback/responses/batch` | map:FEEDBACK_MANAGE | `server/routes/maps/feedback.js` |
| GET | `/api/maps/:mapId/files` | map:FILES_MANAGE | `server/routes/maps/files.js` |
| DELETE | `/api/maps/:mapId/files/:fileId` | map:FILES_MANAGE | `server/routes/maps/files.js` |
| GET | `/api/maps/:mapId/files/:fileId/download` | map:FILES_MANAGE | `server/routes/maps/files.js` |
| POST | `/api/maps/:mapId/files/folder` | map:FILES_MANAGE | `server/routes/maps/files.js` |
| POST | `/api/maps/:mapId/files/upload` | map:FILES_MANAGE | `server/routes/maps/files.js` |
| GET | `/api/maps/:mapId/gifts` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| POST | `/api/maps/:mapId/gifts` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| DELETE | `/api/maps/:mapId/gifts/:giftId` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| PATCH | `/api/maps/:mapId/gifts/:giftId` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| GET | `/api/maps/:mapId/gifts/entitlements` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| PUT | `/api/maps/:mapId/gifts/entitlements` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| GET | `/api/maps/:mapId/gifts/entitlements/players` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| GET | `/api/maps/:mapId/leaderboards` | map:LEADERBOARDS_VIEW | `server/routes/maps/leaderboards.js` |
| POST | `/api/maps/:mapId/leaderboards` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| DELETE | `/api/maps/:mapId/leaderboards/:leaderboardId` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| PATCH | `/api/maps/:mapId/leaderboards/:leaderboardId` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| GET | `/api/maps/:mapId/leaderboards/:leaderboardId/entries` | map:LEADERBOARDS_VIEW | `server/routes/maps/leaderboards.js` |
| DELETE | `/api/maps/:mapId/leaderboards/:leaderboardId/entries/:entryId` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| POST | `/api/maps/:mapId/leaderboards/:leaderboardId/entries/:entryId/rank-ban` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| POST | `/api/maps/:mapId/leaderboards/:leaderboardId/entries/batch-delete` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| POST | `/api/maps/:mapId/leaderboards/:leaderboardId/entries/clear` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| POST | `/api/maps/:mapId/leaderboards/:leaderboardId/publish` | map:LEADERBOARDS_MANAGE | `server/routes/maps/leaderboards.js` |
| GET | `/api/maps/:mapId/logs` | map:LOGS_VIEW | `server/routes/maps/resources.js` |
| DELETE | `/api/maps/:mapId/logs/:logId` | map:MAP_EDIT | `server/routes/maps/resources.js` |
| GET | `/api/maps/:mapId/lotteries` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| POST | `/api/maps/:mapId/lotteries` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| DELETE | `/api/maps/:mapId/lotteries/:campaignId` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| POST | `/api/maps/:mapId/lotteries/:campaignId/draw` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| DELETE | `/api/maps/:mapId/lotteries/:campaignId/permanent` | map:GIFTS_MANAGE | `server/routes/maps/gifts.js` |
| GET | `/api/maps/:mapId/messages` | map:PLAYERS_VIEW | `server/routes/maps/players.js` |
| POST | `/api/maps/:mapId/messages` | map:PLAYERS_MANAGE | `server/routes/maps/players.js` |
| GET | `/api/maps/:mapId/metrics` | map:METRICS_VIEW | `server/routes/maps/map-lifecycle.js` |
| DELETE | `/api/maps/:mapId/permanent` | requireAdmin, requireAuth | `server/routes/maps/map-lifecycle.js` |
| GET | `/api/maps/:mapId/players` | map:PLAYERS_VIEW | `server/routes/maps/players.js` |
| POST | `/api/maps/:mapId/players` | map:PLAYERS_MANAGE | `server/routes/maps/players.js` |
| DELETE | `/api/maps/:mapId/players/:playerId` | map:PLAYERS_MANAGE | `server/routes/maps/players.js` |
| PATCH | `/api/maps/:mapId/players/:playerId` | map:PLAYERS_MANAGE | `server/routes/maps/players.js` |
| GET | `/api/maps/:mapId/points` | map:POINTS_MANAGE | `server/routes/maps/resources.js` |
| POST | `/api/maps/:mapId/points` | map:POINTS_MANAGE | `server/routes/maps/resources.js` |
| DELETE | `/api/maps/:mapId/points/:resourceId` | map:POINTS_MANAGE | `server/routes/maps/resources.js` |
| PATCH | `/api/maps/:mapId/points/:resourceId` | map:POINTS_MANAGE | `server/routes/maps/resources.js` |
| GET | `/api/maps/:mapId/risk/events` | map:RISK_VIEW | `server/routes/maps/risk.js` |
| PATCH | `/api/maps/:mapId/risk/events/:eventId` | map:RISK_MANAGE | `server/routes/maps/risk.js` |
| GET | `/api/maps/:mapId/risk/rules` | map:RISK_VIEW | `server/routes/maps/risk.js` |
| POST | `/api/maps/:mapId/risk/rules` | map:RISK_MANAGE | `server/routes/maps/risk.js` |
| DELETE | `/api/maps/:mapId/risk/rules/:ruleId` | map:RISK_MANAGE | `server/routes/maps/risk.js` |
| PATCH | `/api/maps/:mapId/risk/rules/:ruleId` | map:RISK_MANAGE | `server/routes/maps/risk.js` |
| POST | `/api/maps/:mapId/runtime/clear` | requireAdmin, requireAuth | `server/routes/maps/map-lifecycle.js` |
| GET | `/api/public/feedback/:token` | public | `server/routes/public.js` |
| POST | `/api/public/feedback/:token` | public | `server/routes/public.js` |
| GET | `/api/public/lotteries/:token` | public | `server/routes/public.js` |
| POST | `/api/public/lotteries/:token/entries` | public | `server/routes/public.js` |
| GET | `/api/system/audit` | requireAdmin, requireAuth | `server/routes/system.js` |
| GET | `/api/system/health` | public | `server/routes/system.js` |
| GET | `/api/system/status` | requireAdmin, requireAuth | `server/routes/system.js` |

## 前端路由

- `*`
- `/`
- `/admin/audit`
- `/admin/settings`
- `/admin/users`
- `/feedback/:token`
- `/login`
- `/lottery/:token`
- `/maps`
- `/maps/:mapId`
- `/maps/:mapId/:section`
- `/profile`

## 数据库迁移

| 文件 | 新建表 | 修改表 | SHA-256 |
| --- | --- | --- | --- |
| `server/db/migrations/001_single_map_baseline.sql` | anchors, api_keys, audit_logs, fq_global_archives, fq_metric_session_activity, fq_metric_sessions, fq_player_archives, gift_entitlements, gifts, leaderboard_entries, leaderboard_snapshot_entries, leaderboard_snapshots, leaderboards, lottery_campaigns, lottery_entries, map_configs, map_files, map_logs, map_metrics, map_permissions, maps, player_messages, players, risk_events, risk_rules, sessions, system_settings, tracking_points, users | — | `8abaed2687a2` |
| `server/db/migrations/002_leaderboard_daily_collections.sql` | leaderboard_daily_collections | — | `a2171fb49693` |
| `server/db/migrations/003_project_platforms_and_feedback.sql` | feedback_responses | maps | `6d73818d778c` |
| `server/db/migrations/004_feedback_management.sql` | — | feedback_responses | `620307cbf477` |
| `server/db/migrations/005_leaderboard_realtime_modes.sql` | — | leaderboards | `71869d9f0068` |
| `server/db/migrations/006_optional_analytics.sql` | — | maps | `d67ab9f1c7a7` |
| `server/db/migrations/007_difficulty_analytics.sql` | — | maps | `6e8ab154b182` |
| `server/db/migrations/008_session_heartbeat.concurrent.sql` | — | — | `74fbd565ebb1` |
| `server/db/migrations/009_activity_heartbeat.concurrent.sql` | — | — | `7f82efd7d025` |
| `server/db/migrations/010_operator_feedback_and_cleanup.sql` | feedback_reads, pending_file_deletions | — | `8d47331ed76f` |
| `server/db/migrations/011_storage_samples.sql` | system_storage_samples | — | `fa08f2800c1b` |

## 环境变量

- 运行时校验：`ADMIN_DISPLAY_NAME`、`ADMIN_PASSWORD`、`ADMIN_USERNAME`、`API_KEY_ENCRYPTION_KEY`、`COOKIE_SECURE`、`DATABASE_URL`、`LOG_LEVEL`、`NODE_ENV`、`PORT`、`PUBLIC_REGISTRATION`、`SESSION_COOKIE_NAME`、`SESSION_TTL_HOURS`、`TRUST_PROXY`、`UPLOAD_MAX_MB`
- 部署模板：`ADMIN_DISPLAY_NAME`、`ADMIN_PASSWORD`、`ADMIN_USERNAME`、`API_KEY_ENCRYPTION_KEY`、`COOKIE_SECURE`、`DATABASE_URL`、`DEPLOYMENT_MODE`、`LOG_LEVEL`、`NODE_ENV`、`PORT`、`POSTGRES_DB`、`POSTGRES_PASSWORD`、`POSTGRES_USER`、`PUBLIC_REGISTRATION`、`SESSION_COOKIE_NAME`、`SESSION_TTL_HOURS`、`SITE_ADDRESS`、`SITE_ALIAS_ADDRESS`、`TRUST_PROXY`、`UPLOAD_MAX_MB`

## 测试入口

### `server/tests/integration/full-chain.test.js`

- HTTP 安全头、跨站请求和非法 JSON 均按生产规则处理
- 单运行空间基线不存在环境列
- 管理员登录并创建地图与普通用户
- 普通用户只能访问被授权的地图与功能
- 反馈问卷公开提交、综合评分和后台权限完整生效
- 游戏客户端写入玩家，后台批量设置当前礼包资格，消息仍需确认领取
- 活跃时间并列和无活跃记录跨页，玩家与礼包选择器保持相同顺序
- 玩家列表按正常和三类封禁状态在服务端筛选
- FQ 存档支持首次读取、版本写入、幂等重放、冲突保护和存档封禁
- 客户端上报日志和指标并进入后台查询链路
- 自动指标会话幂等、隔离、在线状态及 11 项公式均按北京时间聚合
- 趋势窗口首日保留早期用户、30/31 天边界和跨日首次入局
- 地图局部编辑、地图配置和系统设置均能持久化
- 难度通关率按玩家及局计数，校验开关、幂等、并发、跨日与版本
- 选项记录候选曝光与选择，阶段记录主动退出，分析数据按地图隔离
- 主播和埋点支持增改查，游戏客户端可上报埋点
- 排行榜仅在请求时返回已发布的公开摘要，不暴露私有字段或受坏数据影响
- 排行榜四种采集策略支持升降序、同日重报、策略切换和快照隔离
- 排行榜批量移除校验权限和归属，原子删除且保留快照与采集事实
- 排行榜整榜清空会删除全部实时候选并保留快照与采集事实
- 排行榜大整数边界精确入库、排序和发布，越界拒绝整批
- 排行榜发布快照、风险事件幂等上报与玩家封禁形成闭环
- 同地图多 Key 共享数据，同 UID 在不同地图仍隔离
- 项目概览按功能授权，反馈已读只属于当前账号和地图
- 按分钟记录最后使用仍逐次校验密钥状态与授权
- 删除后磁盘失败可回收，绝不递归或删除仍被引用的文件
- 风控按等级与状态筛选并分页，摘要保持全图口径
- 同刻重复心跳不改写已有活跃记录，仍接收新 UID
- 容量采样按日去重，仅管理员能读取聚合监测信息
- 文件夹、文件上传、列表、下载和级联删除形成闭环
- 公开抽奖支持报名、防重复、开奖、状态受控永久删除与级联清理
- 报名与开奖并发时，等待活动锁后重新验证报名状态
- 个人资料、密码更新、退出登录和重新登录均有效
- 配置写入先等待地图锁，不占用清理所需的配置行
- 审计写入失败时，权限、投递、配置、清理与发布一起回滚
- 管理员运维、审计、清理、凭据停用和地图归档完整生效
- 永久删除地图经过双重服务端校验并清除数据库与上传目录

### `server/tests/unit/asset-sessions.test.js`

- 只对内容哈希使用长期缓存，未命中资源不回退 HTML，带 Cookie 仍不查库

### `server/tests/unit/company-layout.test.jsx`

- 并行打开只取一次静态模块，切换项目不复用上次的数据
- 分包读取失败后可重新尝试，失败结果不进入模块缓存
- 不同项目复用平台标识，不请求旧封面，入口按权限选择
- 根路径先检查会话，不显示中间介绍页
- 登录页保留公司标识和备案，不再链接到中间页

### `server/tests/unit/format.test.js`

- 排行榜整数不补小数，单位换算与非整数保留两位小数

### `server/tests/unit/logging.test.js`

- 请求凭据和响应 Set-Cookie 不写入日志
- 访问日志只保留操作类别，问卷地址与玩家字段不入日志
- 游戏校验失败只记录固定路由、协议字段和校验类别
- 动态存档键、未知规则和嵌套玩家字段不得进入监测记录

### `server/tests/unit/map-deletion.test.js`

- 数据库流程失败时可以恢复暂存目录
- 成功删除时同时清理暂存目录和并发重建的原目录
- 启动清理仅删除地图已不存在的受控残留目录

### `server/tests/unit/preload-workspace.test.js`

- 一次编辑器检查与单独诊断、发布计量一致，包含未加载、动态引用和未完成输入
- 旧版单段代码转换为 main.lua，并只压缩打包结果
- 多文件按路径稳定打包，并从 main.lua 加载模块
- 注释引用和未引用文件不进入发布产物，原始工作区保持完整
- 递归打包入口可达文件并稳定排除无关文件
- 词法不完整时拒绝生成发布产物，编辑器容量预览仍可计算
- 纯注释、纯空白和空输入统一生成空字符串
- 按 Lua 词法删除行尾注释并保留字符串和长字符串正文
- 删除所有 Lua 长注释形式并避免相邻 token 拼接
- 删除多行长注释时保留换行数量和 UTF-8 token
- 边界容量按精简后的 UTF-8 字节计算且结果稳定
- 拒绝路径穿越、缺失父目录和删除入口文件
- 检查全部 Lua 文件并接受能解析到真实文件的 require
- 忽略被局部变量遮蔽的 require
- 报告 require 缺失、大小写不一致和动态引用
- 兼容可达的动态和间接 require，并跳过未加载文件的检查
- 报告生效文件的循环依赖和语法错误，忽略未加载文件错误
- 动态引用保守检查全部文件，可达语法失败不牵连未加载文件

### `server/tests/unit/security.test.js`

- 密码哈希可以验证正确密码并拒绝错误密码
- Token 使用随机值并只保存固定长度哈希
- API Key 密文可用正确密钥恢复且拒绝错误密钥
- 文件名和相对目录不能保留路径穿越字符

### `server/tests/unit/validation.test.js`

- PATCH 只保留客户端实际提交的字段，不注入 schema 默认值
- POST 会保留 schema 默认值
- 内部异常不向客户端泄露原始错误
- 非法 JSON 返回稳定的 400 错误码
- 显式服务端错误保留约定的错误码并记录日志

### `server/tests/unit/workspace.test.js`

- 按角色选路，保留可用功能，过滤未启用分析
- 近七天按日期截取，缺报日不填零，不把上一次快照当成上周同期
- 留存只比较有分母的样本，变化按百分点计算
- 只对完整前一日和连续七天基准提示显著变化

## 审计动作

- `anchors.create`
- `anchors.delete`
- `anchors.update`
- `api_key.create`
- `api_key.disable`
- `api_key.view`
- `auth.login`
- `auth.logout`
- `auth.password_changed`
- `feedback.read`
- `file.delete`
- `file.upload`
- `folder.create`
- `gift.create`
- `gift.delete`
- `gift.entitlements.set`
- `gift.update`
- `leaderboard.create`
- `leaderboard.delete`
- `leaderboard.entries.clear`
- `leaderboard.entries.delete`
- `leaderboard.entry.delete`
- `leaderboard.player.ban`
- `leaderboard.publish`
- `leaderboard.update`
- `log.delete`
- `lottery.cancel`
- `lottery.create`
- `lottery.delete`
- `lottery.draw`
- `map.analytics.configure`
- `map.archive`
- `map.config.update`
- `map.create`
- `map.delete`
- `map.runtime.clear`
- `map.update`
- `player.create`
- `player.delete`
- `player.message.send`
- `player.update`
- `points.create`
- `points.delete`
- `points.update`
- `profile.update`
- `risk_event.resolve`
- `risk_rule.create`
- `risk_rule.delete`
- `risk_rule.update`
- `system.settings.update`
- `user.create`
- `user.map_permissions.update`
- `user.password_reset`
- `user.update`
