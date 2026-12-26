import { useEffect, useState } from "react";
import { ErrorState } from "./ui";

// 只复用静态模块。同一页面的壳层、路由和面板可并行下载，
// 各自就绪即挂载，避免多层 Suspense 依次等待后才开始请求数据。
export function lazyView(
  load,
  fallback = (
    <div className="loading-state" role="status">
      正在加载当前页面…
    </div>
  ),
) {
  let pending;
  let loaded;
  function preload() {
    pending ??= load().then(
      (module) => {
        loaded = module;
        return module;
      },
      () => {
        pending = undefined;
        return null;
      },
    );
    return pending;
  }

  function View(props) {
    const [module, setModule] = useState(loaded);
    useEffect(() => {
      if (module !== undefined) return;
      let active = true;
      preload().then((result) => {
        if (active) setModule(result);
      });
      return () => {
        active = false;
      };
    }, [module]);
    if (module === null)
      return (
        <ErrorState
          title="页面资源加载失败"
          description="请检查网络后重试。如站点已更新，请刷新页面。"
          onRetry={() => setModule(undefined)}
        />
      );
    if (!module) return fallback;
    const Component = module.default;
    return <Component {...props} />;
  }
  View.preload = preload;
  return View;
}
