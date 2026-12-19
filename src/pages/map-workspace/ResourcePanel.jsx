import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Download,
  Edit3,
  Plus,
  RadioTower,
  Trash2,
} from "lucide-react";
import { api, download } from "../../api/client";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Modal,
  Switch,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatDate, formatNumber } from "../../utils/format";

export default function ResourcePanel({ mapId, resource }) {
  const isAnchor = resource === "anchors",
    label = isAnchor ? "主播" : "埋点";
  const [items, setItems] = useState([]),
    [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const saveInFlight = useRef(false);
  const confirmAction = useConfirm();
  const toast = useToast();
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setItems(await api(`/api/maps/${mapId}/${resource}`));
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, [mapId, resource]);
  useEffect(() => {
    load();
  }, [load]);
  const startCreate = () =>
    setEditing(
      isAnchor
        ? { name: "", enabled: true, giftConfigText: "{}" }
        : { pointKey: "", name: "", enabled: true },
    );
  const save = async () => {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const id = editing.id,
        path = `/api/maps/${mapId}/${resource}${id ? `/${id}` : ""}`,
        body = isAnchor
          ? {
              name: editing.name,
              enabled: editing.enabled,
              giftConfig: JSON.parse(editing.giftConfigText),
            }
          : {
              pointKey: editing.pointKey,
              name: editing.name,
              enabled: editing.enabled,
            };
      await api(path, {
        method: id ? "PATCH" : "POST",
        body,
      });
      setEditing(null);
      toast(`${label}已保存`);
      load();
    } catch (error) {
      setSaveError(
        error instanceof SyntaxError
          ? "礼包配置 JSON 格式不正确"
          : error.message,
      );
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };
  const remove = async (item) => {
    if (
      !(await confirmAction({
        title: `删除${label}`,
        description: `确认删除“${item.name}”？`,
        detail: isAnchor
          ? "主播名单及其专属配置将被删除。"
          : "埋点定义将被删除，既有累计数据按服务端规则处理。",
        confirmLabel: "确认删除",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/${resource}/${item.id}`, {
        method: "DELETE",
      });
      toast(`${label}已删除`);
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  const exportRows = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], {
        type: "application/json",
      }),
      url = URL.createObjectURL(blob),
      anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `map-${mapId}-${resource}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  if (loading && !items.length) {
    return <div className="loading-state">正在读取{label}配置…</div>;
  }
  if (loadError && !items.length) {
    return (
      <ErrorState
        title={`${label}配置读取失败`}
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
          title={`${label}配置刷新失败`}
          description={`${loadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={load}>重新尝试</Button>}
        />
      )}
      <div className="module-toolbar">
        <span className="result-count">
          {items.length} 条{label}配置
        </span>
        <div className="section-actions">
          <Button icon={Download} onClick={exportRows}>
            导出 JSON
          </Button>
          <Button variant="primary" icon={Plus} onClick={startCreate}>
            添加{label}
          </Button>
        </div>
      </div>
      {items.length ? (
        <div className="table-shell">
          <table className="data-table">
            <thead>
              <tr>
                {!isAnchor && <th>埋点 Key</th>}
                <th>{label}名称</th>
                <th>状态</th>
                {isAnchor ? <th>礼包配置</th> : <th>触发次数</th>}
                <th>更新时间</th>
                <th className="align-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  {!isAnchor && (
                    <td>
                      <code>{item.pointKey}</code>
                    </td>
                  )}
                  <td>
                    <strong>{item.name}</strong>
                  </td>
                  <td>
                    <Badge tone={item.enabled ? "positive" : "neutral"}>
                      {item.enabled ? "启用" : "禁用"}
                    </Badge>
                  </td>
                  <td>
                    {isAnchor
                      ? `${Object.keys(item.giftConfig || {}).length} 项`
                      : formatNumber(item.triggerCount)}
                  </td>
                  <td className="muted-cell">{formatDate(item.updatedAt)}</td>
                  <td className="align-right">
                    <button
                      className="table-action"
                      onClick={() =>
                        setEditing(
                          isAnchor
                            ? {
                                ...item,
                                giftConfigText: JSON.stringify(
                                  item.giftConfig || {},
                                  null,
                                  2,
                                ),
                              }
                            : { ...item },
                        )
                      }
                    >
                      <Edit3 size={14} />
                      编辑
                    </button>
                    <button
                      className="table-action danger"
                      onClick={() => remove(item)}
                    >
                      <Trash2 size={14} />
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={isAnchor ? RadioTower : Activity}
          title={`当前地图暂无${label}`}
          description={`点击“添加${label}”创建第一条配置。`}
        />
      )}
      <Modal
        open={Boolean(editing)}
        onClose={() => {
          if (saveInFlight.current) return;
          setEditing(null);
          setSaveError("");
        }}
        title={`${editing?.id ? "编辑" : "添加"}${label}`}
        eyebrow={isAnchor ? "ANCHOR" : "TRACKING POINT"}
        footer={
          <>
            <Button
              disabled={saving}
              onClick={() => {
                setEditing(null);
                setSaveError("");
              }}
            >
              取消
            </Button>
            <Button
              variant="primary"
              onClick={save}
              disabled={
                saving || !editing?.name || (!isAnchor && !editing?.pointKey)
              }
            >
              {saving ? "正在保存…" : "保存"}
            </Button>
          </>
        }
      >
        {saveError && (
          <InlineAlert
            tone="danger"
            title={`${label}保存失败`}
            description={saveError}
          />
        )}
        {editing && (
          <>
            {!isAnchor && (
              <Field label="埋点 Key">
                <input
                  className="input"
                  value={editing.pointKey}
                  onChange={(event) =>
                    setEditing({ ...editing, pointKey: event.target.value })
                  }
                />
              </Field>
            )}
            <Field label={`${label}名称`}>
              <input
                className="input"
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
              />
            </Field>
            <Field label="启用状态">
              <Switch
                checked={editing.enabled}
                onChange={(value) => setEditing({ ...editing, enabled: value })}
                label={editing.enabled ? "启用" : "禁用"}
              />
            </Field>
            {isAnchor && (
              <Field label="礼包配置 JSON">
                <textarea
                  className="input"
                  rows="5"
                  value={editing.giftConfigText}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      giftConfigText: event.target.value,
                    })
                  }
                />
              </Field>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
