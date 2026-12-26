import { useEffect, useRef, useState } from "react";

export function usePreloadInspection(workspace) {
  const workerRef = useRef(null);
  const revisionRef = useRef(0);
  const [result, setResult] = useState(null);
  const active = Boolean(workspace);

  useEffect(() => {
    if (!active) {
      setResult(null);
      return;
    }
    revisionRef.current = 0;
    try {
      workerRef.current = new Worker(
        new URL("./preload.worker.js", import.meta.url),
        {
          type: "module",
        },
      );
    } catch {
      // 浏览器禁用 Worker 时，仍可在停止输入后执行同一套检查。
      workerRef.current = null;
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [active]);

  useEffect(() => {
    if (!workspace) return;
    const revision = ++revisionRef.current;
    const worker = workerRef.current;
    let cancelled = false;
    let timer;
    async function checkLocally() {
      try {
        const { inspectPreloadWorkspace } =
          await import("../../../shared/preload-workspace.js");
        if (!cancelled)
          setResult({
            workspace,
            inspection: inspectPreloadWorkspace(workspace),
          });
      } catch {
        if (!cancelled)
          setResult({ workspace, error: "代码检查失败，请重试。" });
      }
    }
    if (worker) {
      worker.onmessage = ({ data }) => {
        if (!cancelled && data.revision === revision)
          setResult({ workspace, inspection: data.inspection });
      };
      worker.onerror = (event) => {
        event.preventDefault();
        worker.terminate();
        workerRef.current = null;
        if (!cancelled) {
          clearTimeout(timer);
          checkLocally();
        }
      };
    }
    function check() {
      if (workerRef.current)
        workerRef.current.postMessage({ revision, workspace });
      else checkLocally();
    }
    if (revision === 1) check();
    else timer = setTimeout(check, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspace]);

  // 输入后立即让旧结果失效，旧版体积不能用于开放新版本的保存按钮。
  return result?.workspace === workspace ? result : null;
}
