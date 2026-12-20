import path from "node:path";
import { existsSync } from "node:fs";
import compression from "compression";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";
import pino from "pino";
import { config } from "./config.js";
import { requestId } from "./lib/security.js";
import { loadSession } from "./middleware/auth.js";
import { responseLog } from "./middleware/diagnostics.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import authRouter from "./routes/auth.js";
import adminRouter from "./routes/admin.js";
import gameRouter from "./routes/game.js";
import mapsRouter from "./routes/maps.js";
import publicRouter from "./routes/public.js";
import systemRouter from "./routes/system.js";

export const LOG_REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  "req.headers.fq-map-key",
  'res.headers["set-cookie"]',
  "password",
  "*.password",
];
export function operationPath(url) {
  const pathname = String(url || "").split("?")[0];
  if (/^\/api\/fq\/metrics\/sessions\/(start|heartbeat|end)$/.test(pathname))
    return pathname;
  if (pathname === "/api/system/health") return pathname;
  const group = pathname.match(
    /^\/api\/(fq|auth|maps|public|admin|system)(?:\/|$)/,
  );
  if (group) return "/api/" + group[1] + "/_";
  return pathname.startsWith("/assets/") ? "/assets/_" : "/_";
}

const logger = pino({
  level: config.LOG_LEVEL,
  redact: LOG_REDACT_PATHS,
});
export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", config.TRUST_PROXY);
app.use(
  pinoHttp({
    logger,
    serializers: {
      req: ({ id, method, url }) => ({
        id: /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
          ? id
          : undefined,
        method,
        url: operationPath(url),
      }),
      res: responseLog,
    },
    genReqId: (req, res) =>
      req.headers["x-request-id"] ||
      (res.setHeader("x-request-id", requestId()),
      res.getHeader("x-request-id")),
  }),
);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.cookieSecure ? [] : null,
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    ...(config.cookieSecure ? {} : { strictTransportSecurity: false }),
  }),
);
app.use(compression());
if (existsSync(config.distDir)) {
  // 只有构建时公开的资源可以绕过会话，上传下载仍经过地图权限。
  const assets = [path.join(config.distDir, "assets")];
  // 仅保留上一版公开分包，避免已打开页面在发布后切换模块时报错。
  const previous = path.join(config.rootDir, "previous-assets");
  if (config.isProduction && existsSync(previous)) assets.push(previous);
  for (const directory of assets) {
    app.use(
      "/assets",
      express.static(directory, {
        index: false,
        redirect: false,
        setHeaders(res, file) {
          if (!config.isProduction) return;
          const hashed = /-[\w-]{8}\.(?:js|css|woff2|png|webp|svg)$/.test(file);
          res.setHeader(
            "Cache-Control",
            hashed
              ? "public, max-age=31536000, immutable"
              : "public, max-age=3600",
          );
        },
      }),
    );
  }
  app.use("/assets", notFoundHandler);
}
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "256kb" }));
app.use(cookieParser());

app.use((req, _res, next) => {
  if (
    ["GET", "HEAD", "OPTIONS"].includes(req.method) ||
    req.path.startsWith("/api/fq/")
  )
    return next();
  const origin = req.get("origin");
  if (!origin) return next();
  const expected = `${req.protocol}://${req.get("host")}`;
  if (origin !== expected)
    return next(
      Object.assign(new Error("跨站请求已拒绝"), {
        status: 403,
        code: "CSRF_REJECTED",
      }),
    );
  return next();
});

app.use(
  [
    "/api/auth",
    "/api/admin",
    "/api/maps",
    "/api/system/status",
    "/api/system/audit",
  ],
  loadSession,
);
app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/fq", gameRouter);
app.use("/api/maps", mapsRouter);
app.use("/api/public", publicRouter);
app.use("/api/system", systemRouter);

if (existsSync(config.distDir)) {
  app.use(
    express.static(config.distDir, {
      index: false,
      maxAge: 0,
    }),
  );
  app.get("*path", (req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/"))
      return next();
    return res.sendFile(path.join(config.distDir, "index.html"));
  });
}

app.use(notFoundHandler);
app.use(errorHandler);
