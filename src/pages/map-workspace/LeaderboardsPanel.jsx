import LeaderboardEditor from "./LeaderboardEditor";
import LeaderboardEntries from "./LeaderboardEntries";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Edit3, Plus, Save, Search, Trash2, Trophy } from "lucide-react";
import { api } from "../../api/client";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FilterSummary,
  InlineAlert,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatDate, formatNumber } from "../../utils/format";

export default function LeaderboardsPanel({ mapId, can }) {
  const [viewParams, setViewParams] = useSearchParams();
  const manageable = can("leaderboards.manage");
  const [leaderboards, setLeaderboards] = useState([]);
  const [selectedId, setSelectedId] = useState(() => {
    const value = Number.parseInt(viewParams.get("leaderboard") || "", 10);
    return Number.isFinite(value) && value > 0 ? value : null;
  });
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [query, setQuery] = useState(() => viewParams.get("q") || "");
  const [snapshotId, setSnapshotId] = useState(
    () => viewParams.get("snapshot") || "",
  );
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(true);
  const [listLoadError, setListLoadError] = useState("");
  const [detailLoadError, setDetailLoadError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const publishPending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const saveInFlight = useRef(false);
  const [blockingEntryId, setBlockingEntryId] = useState(null);
  const [selectedEntryIds, setSelectedEntryIds] = useState([]);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [clearingEntries, setClearingEntries] = useState(false);
  const [batchError, setBatchError] = useState("");
  useEffect(() => {
    setBatchOpen(false);
    setOverviewOpen(false);
  }, [selectedId, snapshotId]);
  const entriesDeleting = batchDeleting || clearingEntries || publishing;
  const leaderboardRequestId = useRef(0);
  const entriesRequestId = useRef(0);
  const confirmAction = useConfirm();
  const toast = useToast();

  const loadLeaderboards = useCallback(async () => {
    const requestId = ++leaderboardRequestId.current;
    setListLoading(true);
    setListLoadError("");
    try {
      const rows = await api(`/api/maps/${mapId}/leaderboards`);
      if (requestId !== leaderboardRequestId.current) return;
      setLeaderboards(rows);
    } catch (error) {
      if (requestId === leaderboardRequestId.current)
        setListLoadError(error.message);
    } finally {
      if (requestId === leaderboardRequestId.current) setListLoading(false);
    }
  }, [mapId]);

  useEffect(() => {
    leaderboardRequestId.current += 1;
    entriesRequestId.current += 1;
    setLeaderboards([]);
    setDetail(null);
    setListLoadError("");
    setDetailLoadError("");
    loadLeaderboards();
  }, [loadLeaderboards]);

  useEffect(() => {
    if (listLoading) return;
    if (!leaderboards.length) {
      setSelectedId(null);
      return;
    }
    if (!leaderboards.some((item) => item.id === selectedId))
      setSelectedId(leaderboards[0].id);
  }, [leaderboards, listLoading, selectedId]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (selectedId) next.set("leaderboard", String(selectedId));
    if (query.trim()) next.set("q", query.trim());
    if (snapshotId) next.set("snapshot", snapshotId);
    setViewParams(next, { replace: true });
  }, [query, selectedId, setViewParams, snapshotId]);

  const loadEntries = useCallback(async () => {
    if (!selectedId) {
      setLoading(false);
      return;
    }
    const requestId = ++entriesRequestId.current;
    setLoading(true);
    setDetailLoadError("");
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (query.trim()) params.set("q", query.trim());
      if (snapshotId) params.set("snapshotId", snapshotId);
      const nextDetail = await api(
        `/api/maps/${mapId}/leaderboards/${selectedId}/entries?${params}`,
      );
      if (requestId !== entriesRequestId.current) return;
      setDetail(nextDetail);
      setSelectedEntryIds([]);
    } catch (error) {
      if (requestId === entriesRequestId.current)
        setDetailLoadError(error.message);
    } finally {
      if (requestId === entriesRequestId.current) setLoading(false);
    }
  }, [mapId, selectedId, snapshotId, query]);

  useEffect(() => {
    setSelectedEntryIds([]);
    setBatchError("");
    setDetail(null);
    setLoading(true);
    const timer = setTimeout(loadEntries, 180);
    return () => {
      clearTimeout(timer);
      entriesRequestId.current += 1;
    };
  }, [loadEntries]);

  const selectLeaderboard = (id) => {
    setSelectedId(id);
    setSnapshotId("");
    setDetail(null);
  };

  const openCreateLeaderboard = () => {
    setEditing({
      leaderboardKey: "",
      name: "",
      valueLabel: "积分",
      sortDirection: "desc",
      scoreUpdateMode: "latest",
      enabled: true,
    });
  };

  const save = async () => {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const id = editing.id;
      const saved = await api(
        `/api/maps/${mapId}/leaderboards${id ? `/${id}` : ""}`,
        {
          method: id ? "PATCH" : "POST",
          body: {
            leaderboardKey: editing.leaderboardKey,
            name: editing.name,
            valueLabel: editing.valueLabel,
            sortDirection: editing.sortDirection,
            scoreUpdateMode: editing.scoreUpdateMode,
            enabled: editing.enabled,
          },
        },
      );
      setEditing(null);
      setSelectedId(saved.id);
      setSnapshotId("");
      toast("排行榜已保存");
      await loadLeaderboards();
    } catch (error) {
      setSaveError(error.message);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  const publish = async () => {
    if (publishPending.current || entriesDeleting || loading || detailLoadError)
      return;
    const current = leaderboards.find((item) => item.id === selectedId);
    if (
      !current ||
      !(await confirmAction({
        title: "发布排行榜快照",
        description: `确认发布“${current.name}”当前前 100 名？`,
        detail: "发布后会生成可追溯快照，游戏客户端将读取新的已发布榜单。",
        confirmLabel: "确认发布",
        tone: "primary",
      }))
    )
      return;
    if (publishPending.current) return;
    publishPending.current = true;
    setPublishing(true);
    setBatchError("");
    try {
      const snapshot = await api(
        `/api/maps/${mapId}/leaderboards/${selectedId}/publish`,
        { method: "POST", body: { limit: 100 } },
      );
      setSnapshotId(String(snapshot.id));
      toast(`已发布 ${snapshot.entryCount} 条榜单记录`);
      await loadLeaderboards();
    } catch (error) {
      setBatchError(error.message);
    } finally {
      publishPending.current = false;
      setPublishing(false);
    }
  };

  const removeLeaderboard = async () => {
    const current = leaderboards.find((item) => item.id === editing?.id);
    if (
      !current ||
      saving ||
      !(await confirmAction({
        title: "删除排行榜",
        description: `确认删除排行榜“${current.name}”及全部快照？`,
        detail: "排行榜定义、实时条目和历史发布快照将一并删除，无法撤销。",
        confirmLabel: "确认删除",
      }))
    )
      return;
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await api(`/api/maps/${mapId}/leaderboards/${current.id}`, {
        method: "DELETE",
      });
      setEditing(null);
      setSnapshotId("");
      setSelectedId(null);
      setDetail(null);
      toast("排行榜已删除");
      await loadLeaderboards();
    } catch (error) {
      setSaveError(error.message);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  const removeEntry = async (entry) => {
    if (
      !(await confirmAction({
        title: "移除实时榜条目",
        description: `确认从实时榜移除“${entry.name}”？`,
        detail: "只影响当前实时候选，已经发布的历史快照不会被回写。",
        confirmLabel: "确认移除",
      }))
    )
      return;
    try {
      await api(
        `/api/maps/${mapId}/leaderboards/${selectedId}/entries/${entry.id}`,
        { method: "DELETE" },
      );
      toast("实时榜记录已移除");
      loadEntries();
      loadLeaderboards();
    } catch (error) {
      toast(error.message, "danger");
    }
  };

  const blockEntryPlayer = async (entry) => {
    if (
      !(await confirmAction({
        title: "拉黑排行榜玩家",
        description: `确认将“${entry.name}”（${entry.uid}）设为排行榜封禁？`,
        detail:
          "该玩家将从当前地图的所有实时榜及后续发布中排除；已发布历史快照不会被回写，可在玩家管理中取消封禁。",
        confirmLabel: "确认拉黑",
      }))
    )
      return;
    setBlockingEntryId(entry.id);
    try {
      await api(
        `/api/maps/${mapId}/leaderboards/${selectedId}/entries/${entry.id}/rank-ban`,
        { method: "POST" },
      );
      toast(`“${entry.name}”已设为排行榜封禁`);
      await Promise.all([loadEntries(), loadLeaderboards()]);
    } catch (error) {
      toast(error.message, "danger");
    } finally {
      setBlockingEntryId(null);
    }
  };

  const removeSelectedEntries = async () => {
    if (
      !manageable ||
      snapshotId ||
      loading ||
      entriesDeleting ||
      !selectedEntryIds.length
    )
      return;
    const entryIds = [...selectedEntryIds];
    if (
      !(await confirmAction({
        title: "批量移除实时榜条目",
        description: `确认从“${current.name}”移除选中的 ${entryIds.length} 条记录？`,
        detail:
          "此操作无法撤销，已发布快照保持不变。每日采集记录仍保留；实时策略下，玩家再次上报后可能重新入榜。",
        confirmLabel: `移除 ${entryIds.length} 条`,
      }))
    )
      return;
    setBatchDeleting(true);
    setBatchError("");
    try {
      const result = await api(
        `/api/maps/${mapId}/leaderboards/${selectedId}/entries/batch-delete`,
        {
          method: "POST",
          body: { entryIds, confirm: true },
        },
      );
      setSelectedEntryIds([]);
      toast(`已移除 ${result.count} 条实时榜记录`);
      await Promise.all([loadEntries(), loadLeaderboards()]);
    } catch (error) {
      setBatchError(error.message);
    } finally {
      setBatchDeleting(false);
    }
  };

  const clearEntries = async () => {
    const target = leaderboards.find((item) => item.id === selectedId);
    if (
      !target ||
      !manageable ||
      snapshotId ||
      loading ||
      entriesDeleting ||
      blockingEntryId !== null
    )
      return;
    if (
      !(await confirmAction({
        title: "清空实时榜",
        description: `确认清空“${target.name}”的全部实时候选记录？`,
        detail:
          "将删除所有实时候选记录，包括当前未显示和因榜单封禁隐藏的记录。已发布历史快照和每日采集记录保持不变；实时策略下，玩家再次上报后可能重新入榜。",
        confirmLabel: "确认清空",
      }))
    )
      return;
    setClearingEntries(true);
    setBatchError("");
    try {
      const result = await api(
        `/api/maps/${mapId}/leaderboards/${selectedId}/entries/clear`,
        { method: "POST", body: { confirm: true } },
      );
      setSelectedEntryIds([]);
      toast(`已清空 ${result.count} 条实时榜记录`);
      await Promise.all([loadEntries(), loadLeaderboards()]);
    } catch (error) {
      setBatchError(error.message);
    } finally {
      setClearingEntries(false);
    }
  };

  const current = leaderboards.find((item) => item.id === selectedId);
  const snapshots = detail?.snapshots || [];
  const entries = detail?.entries || [];

  return (
    <>
      {listLoadError && leaderboards.length > 0 && (
        <InlineAlert
          tone="danger"
          title="排行榜配置刷新失败"
          description={`${listLoadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={loadLeaderboards}>重新尝试</Button>}
        />
      )}
      <div className="operations-workspace leaderboard-workspace">
        <aside className="operations-rail">
          <div className="operations-rail-head">
            <div>
              <span className="eyebrow">LEADERBOARDS</span>
              <strong>{leaderboards.length} 个榜单</strong>
            </div>
            {manageable && (
              <button
                className="icon-button"
                aria-label="新建排行榜"
                onClick={openCreateLeaderboard}
              >
                <Plus size={17} />
              </button>
            )}
          </div>
          <div className="operations-rail-list">
            {leaderboards.map((item) => (
              <button
                key={item.id}
                className={item.id === selectedId ? "active" : ""}
                disabled={entriesDeleting}
                onClick={() => selectLeaderboard(item.id)}
              >
                <span className="rail-rank-mark">
                  <Trophy size={16} />
                </span>
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    {item.entryCount} 条 · {item.valueLabel}
                  </small>
                </span>
                <i className={item.enabled ? "is-online" : ""} />
              </button>
            ))}
          </div>
          {!leaderboards.length && (
            <p className="rail-empty">创建榜单后，游戏客户端才能写入排名。</p>
          )}
        </aside>

        <section className="operations-main">
          {current ? (
            <>
              <div className="module-toolbar operations-toolbar">
                <div className="search-box">
                  <Search size={16} />
                  <input
                    value={query}
                    disabled={entriesDeleting}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="玩家 UID 或名称"
                    aria-label="搜索排行榜玩家 UID 或名称"
                  />
                </div>
                <div className="section-actions">
                  {manageable && (
                    <Button
                      icon={Edit3}
                      disabled={entriesDeleting}
                      onClick={() => setEditing({ ...current })}
                    >
                      编辑配置
                    </Button>
                  )}
                  {manageable && (
                    <span className="publish-action">
                      <Button
                        variant="primary"
                        icon={Save}
                        onClick={publish}
                        disabled={
                          !current.entryCount ||
                          entriesDeleting ||
                          loading ||
                          !!detailLoadError ||
                          !!blockingEntryId
                        }
                        title="将当前实时候选池的前 100 名发布为不可变快照"
                      >
                        {publishing ? "正在发布…" : "发布前 100 名"}
                      </Button>
                      {!current.entryCount && <small>暂无候选，不能发布</small>}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="leaderboard-overview-toggle"
                onClick={() => setOverviewOpen(!overviewOpen)}
                aria-expanded={overviewOpen}
              >
                <span>
                  {current.latestPublishedAt
                    ? "最近发布 " + formatDate(current.latestPublishedAt)
                    : "尚未发布"}
                </span>
                <span>{overviewOpen ? "收起详情" : "榜单详情"}</span>
              </button>
              <div
                className={
                  "operations-context-line leaderboard-overview" +
                  (overviewOpen ? " is-open" : "")
                }
              >
                <div>
                  <span>榜单 Key</span>
                  <code>{current.leaderboardKey}</code>
                </div>
                <div>
                  <span>排序</span>
                  <strong>
                    {current.sortDirection === "desc"
                      ? "数值由高到低"
                      : "数值由低到高"}
                  </strong>
                </div>
                <div>
                  <span>更新策略</span>
                  <strong>
                    {
                      {
                        latest: "每日首份 · 覆盖当前成绩",
                        best: "每日首份 · 仅更优时更新",
                        realtime_latest: "实时更新样本",
                        realtime_best: "实时更新更优样本",
                      }[current.scoreUpdateMode]
                    }
                  </strong>
                </div>
                <div>
                  <span>实时候选</span>
                  <strong>{formatNumber(current.entryCount)} 条</strong>
                </div>
                <div>
                  <span>最近发布</span>
                  <strong>
                    {current.latestPublishedAt
                      ? `${formatDate(current.latestPublishedAt)} · ${formatNumber(current.latestSnapshotCount)} 条`
                      : "尚未发布"}
                  </strong>
                </div>
                <Badge tone={current.enabled ? "positive" : "neutral"}>
                  {current.enabled ? "接收上报" : "已停用"}
                </Badge>
              </div>

              <div className="view-switch-row">
                <div className="segmented-switch compact-switch">
                  <button
                    type="button"
                    disabled={entriesDeleting}
                    className={!snapshotId ? "active" : ""}
                    onClick={() => setSnapshotId("")}
                    aria-pressed={!snapshotId}
                  >
                    实时榜
                  </button>
                  <button
                    type="button"
                    className={snapshotId ? "active" : ""}
                    disabled={!snapshots.length || entriesDeleting}
                    onClick={() =>
                      setSnapshotId(String(snapshots[0]?.id || ""))
                    }
                    aria-pressed={Boolean(snapshotId)}
                  >
                    发布快照
                  </button>
                </div>
                {manageable && !snapshotId && (
                  <Button
                    size="sm"
                    aria-pressed={batchOpen}
                    onClick={() => setBatchOpen((value) => !value)}
                  >
                    {batchOpen ? "收起管理" : "榜单管理"}
                  </Button>
                )}
                {snapshotId && (
                  <select
                    className="input snapshot-select"
                    aria-label="排行榜发布快照"
                    value={snapshotId}
                    onChange={(event) => setSnapshotId(event.target.value)}
                  >
                    {snapshots.map((snapshot) => (
                      <option key={snapshot.id} value={snapshot.id}>
                        {formatDate(snapshot.publishedAt)} ·{" "}
                        {snapshot.entryCount} 条
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <FilterSummary
                items={[
                  ...(query.trim() ? [`搜索：${query.trim()}`] : []),
                  snapshotId ? "数据源：已发布快照" : "数据源：实时候选榜",
                ]}
                resultText={
                  loading ? "正在更新…" : `当前显示 ${entries.length} 条排名`
                }
                onClear={
                  query.trim() || snapshotId
                    ? () => {
                        setQuery("");
                        setSnapshotId("");
                      }
                    : undefined
                }
              />

              {detailLoadError && detail && (
                <InlineAlert
                  tone="danger"
                  title="排行榜刷新失败"
                  description={`${detailLoadError}；当前仍显示上一次成功读取的数据。`}
                  action={<Button onClick={loadEntries}>重新尝试</Button>}
                />
              )}

              {manageable &&
                !snapshotId &&
                (batchOpen || selectedEntryIds.length > 0) && (
                  <div className="module-toolbar">
                    <span>
                      已选 {selectedEntryIds.length} 条 ·
                      全选仅包含当前显示的记录
                    </span>
                    <div className="section-actions">
                      {batchOpen && (
                        <Button
                          icon={Trash2}
                          variant="danger"
                          disabled={
                            loading ||
                            Boolean(detailLoadError) ||
                            entriesDeleting ||
                            blockingEntryId !== null
                          }
                          onClick={clearEntries}
                        >
                          {clearingEntries ? "正在清空…" : "清空实时榜"}
                        </Button>
                      )}
                      <Button
                        icon={Trash2}
                        variant="danger"
                        disabled={
                          !selectedEntryIds.length ||
                          loading ||
                          Boolean(detailLoadError) ||
                          entriesDeleting ||
                          blockingEntryId !== null
                        }
                        onClick={removeSelectedEntries}
                      >
                        {batchDeleting ? "正在移除…" : "批量移除"}
                      </Button>
                    </div>
                  </div>
                )}
              {batchError && (
                <InlineAlert
                  tone="danger"
                  title="榜单操作失败"
                  description={batchError}
                />
              )}

              {loading && !detail ? (
                <div className="loading-state">正在计算排名…</div>
              ) : detailLoadError && !detail ? (
                <ErrorState
                  title="排行榜数据读取失败"
                  description={detailLoadError}
                  onRetry={loadEntries}
                />
              ) : entries.length ? (
                <LeaderboardEntries
                  valueLabel={current.valueLabel}
                  entries={entries}
                  snapshotId={snapshotId}
                  manageable={manageable}
                  selectedEntryIds={selectedEntryIds}
                  setSelectedEntryIds={setSelectedEntryIds}
                  loading={loading}
                  entriesDeleting={entriesDeleting}
                  detailLoadError={detailLoadError}
                  blockingEntryId={blockingEntryId}
                  removeEntry={removeEntry}
                  blockEntryPlayer={blockEntryPlayer}
                />
              ) : (
                <EmptyState
                  icon={Trophy}
                  title={snapshotId ? "该快照没有记录" : "实时榜暂无玩家"}
                  description={
                    snapshotId
                      ? "该次发布没有包含候选条目。"
                      : "榜单定义已经就绪；还需地图客户端使用 game.leaderboards.write 权限上报候选条目，随后由后台发布前 100 名快照。"
                  }
                />
              )}
            </>
          ) : listLoading ? (
            <div className="loading-state">正在读取排行榜配置…</div>
          ) : listLoadError ? (
            <ErrorState
              title="排行榜配置读取失败"
              description={listLoadError}
              onRetry={loadLeaderboards}
            />
          ) : (
            <EmptyState
              icon={Trophy}
              title="尚未配置排行榜"
              description="排行榜按地图隔离，先创建榜单再接入游戏客户端。"
              action={
                manageable ? (
                  <Button
                    variant="primary"
                    icon={Plus}
                    onClick={openCreateLeaderboard}
                  >
                    创建第一个榜单
                  </Button>
                ) : null
              }
            />
          )}
        </section>
      </div>

      <LeaderboardEditor
        editing={editing}
        setEditing={setEditing}
        close={() => {
          if (saveInFlight.current) return;
          setEditing(null);
          setSaveError("");
        }}
        saving={saving}
        save={save}
        saveError={saveError}
        removeLeaderboard={removeLeaderboard}
      />
    </>
  );
}
