import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../api/client";
import { formatBytes, formatNumber } from "../utils/format";
import { Button, InlineAlert } from "./ui";

export default function DatabaseStatus({ initial }) {
  const [storage, setStorage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!storage) return null;
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      setStorage((await api("/api/system/status")).storage);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const { samples, queries } = storage;
  const min = Math.min(...samples.map((sample) => sample.bytes), storage.bytes);
  const max = Math.max(
    ...samples.map((sample) => sample.bytes),
    storage.bytes,
    1,
  );
  const delta = storage.bytes - (samples[0]?.bytes || storage.bytes);
  const scaleMin = Math.max(0, min - 0.15 * (max - min || max));
  return (
    <section className="storage-panel">
      <div className="subsection-head">
        <div>
          <h3>数据库运行情况</h3>
          <p>
            容量按北京时间每日采样。查询统计为当前应用进程近 15
            分钟的记录，包含连接等待。
          </p>
        </div>
        <Button size="sm" icon={RefreshCw} onClick={refresh} disabled={busy}>
          {busy ? "正在刷新…" : "刷新监测"}
        </Button>
      </div>
      {error && (
        <InlineAlert tone="danger" title="监测刷新失败" description={error} />
      )}
      <div className="storage-grid">
        <div className="storage-usage">
          <span>当前容量</span>
          <strong>{formatBytes(storage.bytes)}</strong>
          {samples.length > 1 ? (
            <>
              <div
                className="storage-graph"
                role="img"
                aria-label={
                  "容量变化，" + samples[0].date + "至" + samples.at(-1).date
                }
              >
                {samples.map((item) => (
                  <i
                    key={item.date}
                    title={item.date + " · " + formatBytes(item.bytes)}
                    style={{
                      height:
                        Math.max(
                          4,
                          (100 * (item.bytes - scaleMin)) / (max - scaleMin),
                        ) + "%",
                    }}
                  />
                ))}
              </div>
              <small>
                较 {samples[0].date}{" "}
                {delta > 0 ? "增加" : delta < 0 ? "减少" : "持平"}
                {delta !== 0 && " " + formatBytes(Math.abs(delta))}
              </small>
            </>
          ) : (
            <small>积累两天采样后显示容量趋势。</small>
          )}
        </div>
        <dl className="storage-details">
          {[
            ["当前连接", storage.connections],
            ["等待连接", storage.waiting],
            ["数据库锁等待", storage.blocked],
            ["待清理文件", storage.pendingFiles],
            ["应用查询", formatNumber(queries.total)],
            ["查询失败", queries.failed],
            ["慢查询 ≥ " + queries.slowMs + " ms", queries.slow],
            ["最长耗时", queries.maxMs + " ms"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
