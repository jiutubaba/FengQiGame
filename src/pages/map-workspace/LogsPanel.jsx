import { useCallback, useEffect, useState } from "react";
import { Eye, FileArchive, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../../api/client";
import {
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  Modal,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatDate, formatNumber } from "../../utils/format";

export default function LogsPanel({ mapId, can }) {
  const [logs, setLogs] = useState([]),
    [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const confirmAction = useConfirm(),
    toast = useToast(),
    canDelete = can("map.edit");
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setLogs(await api(`/api/maps/${mapId}/logs?limit=100`));
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, [mapId]);
  useEffect(() => {
    load();
  }, [load]);
  const remove = async (item) => {
    if (
      !(await confirmAction({
        title: "删除运行日志",
        description: "确认删除这条聚合日志？",
        detail: `该日志累计上传 ${formatNumber(item.uploadCount)} 次，删除后无法恢复。`,
        confirmLabel: "确认删除",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/logs/${item.id}`, {
        method: "DELETE",
      });
      toast("日志已删除");
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  if (loading && !logs.length) {
    return <div className="loading-state">正在读取运行日志…</div>;
  }
  if (loadError && !logs.length) {
    return (
      <ErrorState
        title="运行日志读取失败"
        description={loadError}
        onRetry={load}
      />
    );
  }
  return (
    <>
      {loadError && (
        <InlineAlert
          tone="danger"
          title="运行日志刷新失败"
          description={`${loadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={load}>重新尝试</Button>}
        />
      )}
      <div className="module-toolbar">
        <div className="api-inline">
          <span>GAME CLIENT API</span>
          <code>POST /api/fq/logs</code>
          <small>需要 game.logs.write 权限</small>
        </div>
        <Button icon={RefreshCw} onClick={load} disabled={loading}>
          {loading ? "刷新中…" : "刷新"}
        </Button>
      </div>
      {logs.length ? (
        <div className="table-shell">
          <table className="data-table">
            <thead>
              <tr>
                <th>日志内容</th>
                <th>上传人数</th>
                <th>上传次数</th>
                <th>更新时间</th>
                <th className="align-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((item) => (
                <tr key={item.id}>
                  <td>
                    <code className="log-code">{item.context}</code>
                  </td>
                  <td>{formatNumber(item.playerCount)}</td>
                  <td>{formatNumber(item.uploadCount)}</td>
                  <td>{formatDate(item.updatedAt)}</td>
                  <td className="align-right">
                    <button
                      className="table-action"
                      onClick={() => setDetail(item)}
                    >
                      <Eye size={14} />
                      查看
                    </button>
                    {canDelete && (
                      <button
                        className="table-action danger"
                        onClick={() => remove(item)}
                      >
                        <Trash2 size={14} />
                        删除
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={FileArchive}
          title="暂无运行日志"
          description="游戏客户端上报后会自动按相同内容聚合。"
        />
      )}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title="日志详情"
        eyebrow="LOG DETAIL"
        wide
      >
        <pre className="log-detail">{detail?.context}</pre>
      </Modal>
    </>
  );
}
