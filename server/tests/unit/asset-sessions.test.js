import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { afterAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app.js";
import { config } from "../../config.js";
import { pool } from "../../db/index.js";

vi.mock("../../config.js", async (original) => {
  const { config } = await original();
  const fs = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const distDir = await fs.mkdtemp(path.join(tmpdir(), "fq-assets-"));
  await fs.mkdir(path.join(distDir, "assets"));
  for (const name of [
    "index-1234Ab_C.js",
    "font-1234Ab_C.woff2",
    "fengqi-mark.svg",
  ]) {
    await fs.writeFile(path.join(distDir, "assets", name), "sample");
  }
  await fs.writeFile(path.join(distDir, "index.html"), "demo");
  return {
    config: { ...config, distDir, LOG_LEVEL: "silent", isProduction: true },
  };
});

describe("构建资源与会话", () => {
  afterAll(async () => {
    vi.restoreAllMocks();
    expect(config.distDir).toMatch(/fq-assets-[a-zA-Z0-9_-]+$/);
    await rm(config.distDir, { recursive: true, force: true });
  });
  it("只对内容哈希使用长期缓存，未命中资源不回退 HTML，带 Cookie 仍不查库", async () => {
    const query = vi.spyOn(pool, "query").mockResolvedValue({ rows: [] });
    const get = (path) =>
      request(app)
        .get(path)
        .set("Cookie", config.SESSION_COOKIE_NAME + "=" + randomUUID());
    for (const name of ["index-1234Ab_C.js", "font-1234Ab_C.woff2"]) {
      const resource = await get("/assets/" + name).expect(200);
      expect(resource.headers["cache-control"]).toContain("immutable");
    }
    expect(
      (await get("/assets/fengqi-mark.svg").expect(200)).headers[
        "cache-control"
      ],
    ).not.toContain("immutable");
    await get("/assets/unknown.js").expect(404);
    await get("/maps").expect(200);
    expect(query).not.toHaveBeenCalled();
    await get("/api/maps/1/files/1/download").expect(401);
    await get("/api/system/status").expect(401);
    expect(query).toHaveBeenCalledTimes(2);
  });
});
