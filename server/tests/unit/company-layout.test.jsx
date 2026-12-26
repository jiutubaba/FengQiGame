import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { ProjectCard } from "../../../src/components/ProjectCard";
import { lazyView } from "../../../src/components/lazyView";
import App from "../../../src/App";
import { AuthProvider } from "../../../src/auth/AuthContext";
import { ToastProvider } from "../../../src/components/ui";
import AuthPage from "../../../src/pages/AuthPage";

function render(node) {
  return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe("通用公司界面", () => {
  it("并行打开只取一次静态模块，切换项目不复用上次的数据", async () => {
    const load = vi.fn(async () => ({
      default: ({ mapId }) => <strong>{mapId}</strong>,
    }));
    const Page = lazyView(load);
    expect(render(<Page mapId={1} />)).toContain("正在加载");
    await Promise.all([Page.preload(), Page.preload()]);
    expect(render(<Page mapId={1} />)).toBe("<strong>1</strong>");
    expect(render(<Page mapId={2} />)).toBe("<strong>2</strong>");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("分包读取失败后可重新尝试，失败结果不进入模块缓存", async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ default: () => <strong>已恢复</strong> });
    const Page = lazyView(load);
    await expect(Page.preload()).resolves.toBeNull();
    await Page.preload();
    expect(render(<Page />)).toContain("已恢复");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("不同项目复用平台标识，不请求旧封面，入口按权限选择", () => {
    const project = {
      id: 42,
      platform: "kk",
      name: "示例甲",
      permissions: ["map.view", "players.view"],
      coverPath: "/api/maps/42/files/1/download?inline=1",
      playerCount: 7,
    };
    const first = render(<ProjectCard map={project} isAdmin={false} />);
    const next = render(
      <ProjectCard
        map={{ ...project, id: 43, name: "示例乙" }}
        isAdmin={false}
      />,
    );
    const icon = (html) =>
      html.match(/<span class="project-mark".*?<\/span>/)?.[0];
    expect(icon(first)).toBeTruthy();
    expect(icon(first)).toBe(icon(next));
    expect(first).not.toContain("<img");
    expect(first).not.toContain("download");
    expect(first).toContain("/maps/42/players");
    expect(first).not.toContain("/metrics");
  });
  it("根路径先检查会话，不显示中间介绍页", () => {
    const html = render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );
    expect(html).toContain("正在验证安全会话");
    expect(html).not.toContain("进入工作台");
  });
  it("登录页保留公司标识和备案，不再链接到中间页", () => {
    const html = render(
      <AuthProvider>
        <ToastProvider>
          <AuthPage />
        </ToastProvider>
      </AuthProvider>,
    );
    expect(html).toContain("登录工作台");
    expect(html).not.toContain('href="/"');
    expect(html).not.toContain("返回首页");
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain("fengqi-mark.svg");
    expect(html).toContain("beian.miit.gov.cn");
    expect(html).toContain("湖北风起文化有限公司");
    expect(html).not.toContain("<canvas");
  });
});
