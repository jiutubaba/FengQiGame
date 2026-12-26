import { useCallback, useEffect, useRef } from "react";

// 只有连续输入需要合并。首屏（包括带搜索词的深链接）、清空、翻页与筛选立即读取。
export function useListRequest(load, { search = "", enabled = true } = {}) {
  const previousSearch = useRef(search);
  const refresh = useRef(null);
  useEffect(() => {
    const typing = search !== previousSearch.current && search.trim() !== "";
    previousSearch.current = search;
    if (!enabled) return;

    let timer;
    let controller;
    function run() {
      clearTimeout(timer);
      controller?.abort();
      controller = new AbortController();
      return load(controller.signal);
    }
    refresh.current = run;
    if (typing) timer = setTimeout(run, 180);
    else run();
    return () => {
      refresh.current = null;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [load, search, enabled]);

  // 保存完成时使用当前筛选条件，避免旧回调覆盖刚切换的列表。
  return useCallback(() => refresh.current?.(), []);
}
