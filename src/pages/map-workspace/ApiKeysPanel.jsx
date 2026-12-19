import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Clipboard,
  Eye,
  FileKey2,
  KeyRound,
  Trash2,
} from "lucide-react";
import { api } from "../../api/client";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Modal,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatDate } from "../../utils/format";

const apiPermissionLabels = {
  "game.players.write": "写入玩家",
  "game.archives.read": "读取存档",
  "game.archives.write": "写入存档",
  "game.logs.write": "上报日志",
  "game.metrics.write": "上报指标",
  "game.points.write": "写入埋点",
  "game.leaderboards.read": "读取排行榜",
  "game.leaderboards.write": "写入排行榜",
  "game.risk.write": "上报风险事件",
  "game.messages.read": "读取消息",
  "game.gifts.read": "领取礼包",
};

export default function ApiKeysPanel({ mapId }) {
  const [keys, setKeys] = useState([]),
    [open, setOpen] = useState(false),
    [detail, setDetail] = useState(null),
    [loadingKeyId, setLoadingKeyId] = useState(null),
    [copyingKeyId, setCopyingKeyId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const createInFlight = useRef(false);
  const [form, setForm] = useState({ name: "", permissions: [] }),
    confirmAction = useConfirm(),
    toast = useToast();
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setKeys(await api(`/api/maps/${mapId}/api-keys`));
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, [mapId]);
  useEffect(() => {
    load();
  }, [load]);
  const create = async () => {
    if (createInFlight.current) return;
    createInFlight.current = true;
    setCreating(true);
    setCreateError("");
    try {
      const key = await api(`/api/maps/${mapId}/api-keys`, {
        method: "POST",
        body: form,
      });
      setDetail(key);
      setOpen(false);
      setForm({ name: "", permissions: [] });
      load();
    } catch (error) {
      setCreateError(error.message);
    } finally {
      createInFlight.current = false;
      setCreating(false);
    }
  };
  const view = async (key) => {
    setLoadingKeyId(key.id);
    try {
      setDetail(await api(`/api/maps/${mapId}/api-keys/${key.id}`));
    } catch (error) {
      toast(error.message, "danger");
    } finally {
      setLoadingKeyId(null);
    }
  };
  const copy = async (key) => {
    if (!key.token_available) {
      toast("此 Key 创建于可查看功能上线前，无法复制完整 Token", "danger");
      return;
    }
    setCopyingKeyId(key.id);
    try {
      const current =
        detail?.id === key.id
          ? detail
          : await api(`/api/maps/${mapId}/api-keys/${key.id}`);
      if (!current.token) throw new Error("此 API Key 没有可复制的完整 Token");
      if (!navigator.clipboard) throw new Error("当前浏览器不支持剪切板复制");
      await navigator.clipboard.writeText(current.token);
      toast("API Key 已复制");
    } catch (error) {
      toast(error.message, "danger");
    } finally {
      setCopyingKeyId(null);
    }
  };
  const disable = async (key) => {
    if (
      !(await confirmAction({
        title: "停用 API Key",
        description: `确认停用 API Key“${key.name}”？`,
        detail: "使用该 Token 的游戏客户端会立即失去接口访问权限。",
        confirmLabel: "确认停用",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/api-keys/${key.id}`, { method: "DELETE" });
      toast("API Key 已停用");
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  if (loading && !keys.length) {
    return <div className="loading-state">正在读取 API Key…</div>;
  }
  if (loadError && !keys.length) {
    return (
      <ErrorState
        title="API Key 读取失败"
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
          title="API Key 刷新失败"
          description={`${loadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={load}>重新尝试</Button>}
        />
      )}
      <div className="module-toolbar">
        <div className="api-inline">
          <span>HEADER</span>
          <code>FQ-Map-Key: fqmap_...</code>
          <small>可随时查看详情或复制完整 Token</small>
        </div>
        <Button
          variant="primary"
          icon={KeyRound}
          onClick={() => {
            setCreateError("");
            setOpen(true);
          }}
        >
          创建 API Key
        </Button>
      </div>
      {keys.length ? (
        <div className="table-shell">
          <table className="data-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>Token</th>
                <th>接口权限</th>
                <th>最后使用</th>
                <th>状态</th>
                <th className="align-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id}>
                  <td>
                    <strong>{key.name}</strong>
                  </td>
                  <td>
                    <div className="token-cell">
                      <code>{key.token_prefix}…</code>
                      <button
                        className="icon-button token-copy-button"
                        type="button"
                        onClick={() => copy(key)}
                        disabled={
                          !key.token_available || copyingKeyId === key.id
                        }
                        title={
                          key.token_available
                            ? "复制完整 Token"
                            : "旧 Key 未保存可恢复密文"
                        }
                        aria-label={`复制 ${key.name} 的完整 Token`}
                      >
                        <Clipboard size={13} />
                      </button>
                    </div>
                  </td>
                  <td>
                    {key.permissions
                      .map((permission) => apiPermissionLabels[permission])
                      .join("、")}
                  </td>
                  <td>{formatDate(key.last_used_at)}</td>
                  <td>
                    <Badge
                      tone={key.status === "active" ? "positive" : "neutral"}
                    >
                      {key.status === "active" ? "有效" : "已停用"}
                    </Badge>
                  </td>
                  <td className="align-right">
                    <button
                      className="table-action"
                      type="button"
                      onClick={() => view(key)}
                      disabled={loadingKeyId === key.id}
                    >
                      <Eye size={14} />
                      {loadingKeyId === key.id ? "加载中" : "查看详情"}
                    </button>
                    {key.status === "active" && (
                      <button
                        className="table-action danger"
                        onClick={() => disable(key)}
                      >
                        <Trash2 size={14} />
                        停用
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
          icon={FileKey2}
          title="还没有游戏客户端 API Key"
          description="按最小权限原则为地图创建独立 Key。"
        />
      )}
      <Modal
        open={open}
        onClose={() => {
          if (!creating) setOpen(false);
        }}
        title="创建游戏客户端 API Key"
        eyebrow="CLIENT CREDENTIAL"
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={create}
              disabled={creating || !form.name || !form.permissions.length}
            >
              {creating ? "正在创建…" : "创建"}
            </Button>
          </>
        }
      >
        {createError && (
          <InlineAlert
            tone="danger"
            title="API Key 创建失败"
            description={createError}
          />
        )}
        <Field label="名称">
          <input
            className="input"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="例如 地图游戏服务器"
          />
        </Field>
        <div className="permission-grid">
          {Object.entries(apiPermissionLabels).map(([value, label]) => (
            <label key={value}>
              <input
                type="checkbox"
                checked={form.permissions.includes(value)}
                onChange={() =>
                  setForm({
                    ...form,
                    permissions: form.permissions.includes(value)
                      ? form.permissions.filter((item) => item !== value)
                      : [...form.permissions, value],
                  })
                }
              />
              <span>
                <Check size={14} />
                {label}
                <code>{value}</code>
              </span>
            </label>
          ))}
        </div>
      </Modal>
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title="API Key 详情"
        eyebrow="CLIENT TOKEN"
        footer={
          detail?.token_available ? (
            <Button
              variant="primary"
              icon={Clipboard}
              onClick={() => copy(detail)}
              disabled={copyingKeyId === detail?.id}
            >
              {copyingKeyId === detail?.id ? "复制中…" : "复制 Token"}
            </Button>
          ) : (
            <Button onClick={() => setDetail(null)}>关闭</Button>
          )
        }
      >
        <div className="token-detail-grid">
          <div>
            <span>名称</span>
            <strong>{detail?.name}</strong>
          </div>
          <div>
            <span>状态</span>
            <strong>{detail?.status === "active" ? "有效" : "已停用"}</strong>
          </div>
          <div>
            <span>最后使用</span>
            <strong>{formatDate(detail?.last_used_at)}</strong>
          </div>
        </div>
        <div className="token-detail-permissions">
          <span>接口权限</span>
          <p>
            {detail?.permissions
              ?.map(
                (permission) => apiPermissionLabels[permission] || permission,
              )
              .join("、")}
          </p>
        </div>
        {detail?.token_available ? (
          <>
            <p className="modal-intro">
              完整 Token 由服务端加密保存，仅在具备 API Key 管理权限时解密查看。
            </p>
            <div className="secret-token-row">
              <code className="secret-token">{detail?.token}</code>
              <button
                className="icon-button"
                type="button"
                onClick={() => copy(detail)}
                disabled={copyingKeyId === detail?.id}
                title="复制完整 Token"
                aria-label="复制完整 Token"
              >
                <Clipboard size={16} />
              </button>
            </div>
          </>
        ) : (
          <p className="warning-note">
            此 Key 创建于可查看功能上线前，当时数据库只保存哈希，无法恢复完整
            Token。请创建新 Key 并在客户端切换后停用旧 Key。
          </p>
        )}
      </Modal>
    </>
  );
}
