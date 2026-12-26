import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readdir, realpath, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const workspaceShared = new Set(
  [
    "src/utils/format.js",
    "src/utils/projects.js",
    "src/utils/workspace.js",
    "src/components/ProjectMark.jsx",
    "src/api/useListRequest.js",
    "src/pages/map-workspace/PaginationControls.jsx",
    "shared/analytics.js",
  ].map((file) => path.resolve(root, file)),
);

export default defineConfig({
  envDir: false,
  build: {
    // 保持 unicode-range 按字形取用，避免罕用字的字体二进制进入每次首屏的 CSS。
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "framework",
              test: /node_modules[\\/](?:react|react-dom|react-router|scheduler)[\\/]/,
            },
            // 页面共用的图标合并请求，单页专用图标仍随页面加载。
            {
              name: "icons",
              test: /node_modules[\\/]lucide-react[\\/]/,
              minShareCount: 2,
            },
            {
              name: "workspace-shared",
              test: (id) => workspaceShared.has(path.normalize(id)),
              minShareCount: 2,
            },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: "remove-superseded-bundles",
      apply: "build",
      async writeBundle({ dir }, bundle) {
        // 部分本机增量构建会留下历史分包。只回收本项目默认目录内带哈希的旧产物。
        if (!dir || path.resolve(dir) !== path.resolve(root, "dist")) return;
        const folder = path.join(dir, "assets");
        if (
          (await realpath(folder)) !==
          path.join(await realpath(root), "dist", "assets")
        )
          throw new Error("构建资源目录指向项目外部");
        const keep = new Set(await readdir(path.join(root, "public/assets")));
        for (const file of Object.values(bundle))
          keep.add(path.basename(file.fileName));
        for (const item of await readdir(folder, { withFileTypes: true })) {
          if (
            item.isFile() &&
            !keep.has(item.name) &&
            /-[\w-]{8}\.(?:js|css|woff2|webp|png|svg)$/.test(item.name)
          )
            await unlink(path.join(folder, item.name));
        }
      },
    },
    {
      name: "exclude-local-file-helper",
      apply: "build",
      transformIndexHtml: {
        order: "pre",
        handler: (html) =>
          html.replace(
            /<!-- local-file-helper -->[\s\S]*?<!-- \/local-file-helper -->/,
            "",
          ),
      },
    },
  ],
  test: {
    exclude: ["**/node_modules/**", "**/.git/**", "**/.runtime/**"],
  },
  server: {
    host: "127.0.0.1",
    open: true,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/uploads": "http://127.0.0.1:3000",
    },
  },
});
