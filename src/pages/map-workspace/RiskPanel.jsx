import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Plus, RefreshCw, Search, ShieldAlert } from "lucide-react";
import PaginationControls from "./PaginationControls";
import { api, apiPage } from "../../api/client";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  FilterSummary,
  InlineAlert,
  Modal,
  Switch,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatDate, formatNumber } from "../../utils/format";

const severityLabels = {
  low: "低",
  medium: "中",
  high: "高",
  critical: "紧急",
};
const riskStatusLabels = {
  open: "待处置",
  reviewed: "已复核",
  blocked: "已封禁",
  ignored: "已忽略",
};
const severityTone = (severity) =>
  severity === "critical" || severity === "high"
    ? "danger"
    : severity === "medium"
      ? "warning"
      : "neutral";
const riskStatusTone = (status) =>
  status === "blocked"
    ? "danger"
    : status === "reviewed"
      ? "positive"
      : status === "open"
        ? "warning"
        : "neutral";

export default function RiskPanel({ mapId, can }) {
  const [viewParams, setViewParams] = useSearchParams();
  const manageable = can("risk.manage");
  const [rules, setRules] = useState([]);
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({
    open: 0,
    critical: 0,
    blocked: 0,
    total: 0,
  });
  const [query, setQuery] = useState(() => viewParams.get("q") || "");
  const [status, setStatus] = useState(() => {
    const value = viewParams.get("status");
    if (value === "all") return "";
    return Object.hasOwn(riskStatusLabels, value) ? value : "open";
  });
  const [severity, setSeverity] = useState(() =>
    Object.hasOwn(severityLabels, viewParams.get("severity"))
      ? viewParams.get("severity")
      : "",
  );
  const [page, setPage] = useState(() =>
    Math.max(1, Number.parseInt(viewParams.get("page"), 10) || 1),
  );
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
  });
  const [editingRule, setEditingRule] = useState(null);
  const [resolving, setResolving] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const resolutionPending = useRef(false);
  const [resolutionError, setResolutionError] = useState("");
  const [loading, setLoading] = useState(true);
  const [ruleLoading, setRuleLoading] = useState(true);
  const [eventLoadError, setEventLoadError] = useState("");
  const [ruleLoadError, setRuleLoadError] = useState("");
  const [savingRule, setSavingRule] = useState(false);
  const [ruleSaveError, setRuleSaveError] = useState("");
  const ruleSaveInFlight = useRef(false);
  const previousRiskMapId = useRef(mapId);
  const eventRequestId = useRef(0);
  const confirmAction = useConfirm();
  const toast = useToast();

  const loadRules = useCallback(async () => {
    setRuleLoading(true);
    setRuleLoadError("");
    try {
      setRules(await api(`/api/maps/${mapId}/risk/rules`));
    } catch (error) {
      setRuleLoadError(error.message);
    } finally {
      setRuleLoading(false);
    }
  }, [mapId]);

  const loadEvents = useCallback(async () => {
    const requestId = ++eventRequestId.current;
    setLoading(true);
    setEventLoadError("");
    try {
      const params = new URLSearchParams({ limit: "20", page: String(page) });
      if (severity) params.set("severity", severity);
      if (query.trim()) params.set("q", query.trim());
      if (status) params.set("status", status);
      const result = await apiPage(`/api/maps/${mapId}/risk/events?${params}`);
      if (requestId !== eventRequestId.current) return;
      const last = Math.max(
        1,
        Math.ceil(result.pagination.total / result.pagination.limit),
      );
      if (page > last) {
        setPage(last);
        return;
      }
      setPagination(result.pagination);
      setEvents(result.data.items);
      setSummary(result.data.summary);
    } catch (error) {
      if (requestId === eventRequestId.current)
        setEventLoadError(error.message);
    } finally {
      if (requestId === eventRequestId.current) setLoading(false);
    }
  }, [mapId, query, status, severity, page]);

  useEffect(() => {
    loadRules();
  }, [loadRules]);
  useEffect(() => {
    if (previousRiskMapId.current === mapId) return;
    previousRiskMapId.current = mapId;
    setQuery("");
    setStatus("open");
  }, [mapId]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query.trim());
    next.set("status", status || "all");
    if (severity) next.set("severity", severity);
    if (page > 1) next.set("page", String(page));
    setViewParams(next, { replace: true });
  }, [query, setViewParams, status, severity, page]);
  useEffect(() => {
    const timer = setTimeout(loadEvents, 180);
    return () => {
      clearTimeout(timer);
      eventRequestId.current += 1;
    };
  }, [loadEvents]);

  const saveRule = async () => {
    if (ruleSaveInFlight.current) return;
    ruleSaveInFlight.current = true;
    setSavingRule(true);
    setRuleSaveError("");
    try {
      const id = editingRule.id;
      await api(`/api/maps/${mapId}/risk/rules${id ? `/${id}` : ""}`, {
        method: id ? "PATCH" : "POST",
        body: {
          ruleKey: editingRule.ruleKey,
          name: editingRule.name,
          severity: editingRule.severity,
          enabled: editingRule.enabled,
        },
      });
      setEditingRule(null);
      toast("风控规则已保存");
      loadRules();
    } catch (error) {
      setRuleSaveError(error.message);
    } finally {
      ruleSaveInFlight.current = false;
      setSavingRule(false);
    }
  };

  const removeRule = async (rule) => {
    if (
      !(await confirmAction({
        title: "删除风控规则",
        description: `确认删除规则“${rule.name}”？`,
        detail: "规则会被删除，历史事件仍会保留当时的规则快照。",
        confirmLabel: "确认删除",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/risk/rules/${rule.id}`, {
        method: "DELETE",
      });
      toast("风控规则已删除");
      loadRules();
    } catch (error) {
      toast(error.message, "danger");
    }
  };

  const startResolve = (event) => {
    setResolutionError("");
    setResolving({
      ...event,
      nextStatus: event.status,
      nextItemBan: event.itemBan,
      nextDataBan: event.dataBan,
      nextRankBan: event.rankBan,
      note: event.details?.resolutionNote || "",
    });
  };

  const resolve = async () => {
    if (!resolving || resolutionPending.current) return;
    resolutionPending.current = true;
    setSubmitting(true);
    setResolutionError("");
    try {
      await api(`/api/maps/${mapId}/risk/events/${resolving.id}`, {
        method: "PATCH",
        body: {
          status: resolving.nextStatus,
          itemBan: resolving.nextItemBan,
          dataBan: resolving.nextDataBan,
          rankBan: resolving.nextRankBan,
          note: resolving.note,
        },
      });
      setResolving(null);
      toast("风险事件已完成处置");
      loadEvents();
    } catch (error) {
      setResolutionError(error.message);
    } finally {
      setSubmitting(false);
      resolutionPending.current = false;
    }
  };

  return (
    <>
      <div className="risk-overview" aria-label="风险事件快速筛选">
        {[
          ["open", "待处置", "open", ""],
          ["critical", "紧急待处置", "open", "critical"],
          ["blocked", "已封禁", "blocked", ""],
          ["total", "全部事件", "", ""],
        ].map(([key, label, filter, level]) => (
          <button
            key={key}
            type="button"
            aria-pressed={
              status === filter && severity === level && !query.trim()
            }
            onClick={() => {
              setPage(1);
              setQuery("");
              setStatus(filter);
              setSeverity(level);
            }}
          >
            <span>{label}</span>
            <strong
              className={
                key === "critical" && summary.critical ? "danger-text" : ""
              }
            >
              {formatNumber(summary[key])}
            </strong>
          </button>
        ))}
      </div>

      <div className="module-toolbar operations-toolbar">
        <div className="section-actions filter-actions">
          <div className="search-box">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => {
                setPage(1);
                setQuery(event.target.value);
              }}
              placeholder="玩家、UID 或规则"
              aria-label="搜索风险事件中的玩家、UID 或规则"
            />
          </div>
          <select
            className="input status-filter"
            aria-label="风险事件状态"
            value={status}
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value);
            }}
          >
            <option value="">全部状态</option>
            {Object.entries(riskStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            className="input status-filter"
            aria-label="风险等级"
            value={severity}
            onChange={(e) => {
              setPage(1);
              setSeverity(e.target.value);
            }}
          >
            <option value="">全部等级</option>
            {Object.entries(severityLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Button icon={RefreshCw} onClick={loadEvents} disabled={loading}>
          {loading ? "刷新中…" : "刷新事件"}
        </Button>
      </div>

      <FilterSummary
        items={[
          ...(query.trim() ? [`搜索：${query.trim()}`] : []),
          ...(severity ? ["等级：" + severityLabels[severity]] : []),
          `状态：${status ? riskStatusLabels[status] : "全部状态"}`,
        ]}
        resultText={loading ? "正在更新…" : `共 ${pagination.total} 条事件`}
        onClear={() => {
          setQuery("");
          setStatus("");
          setPage(1);
          setSeverity("");
        }}
      />

      {eventLoadError && events.length > 0 && (
        <InlineAlert
          tone="danger"
          title="风险事件刷新失败"
          description={`${eventLoadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={loadEvents}>重新尝试</Button>}
        />
      )}
      {ruleLoadError && rules.length > 0 && (
        <InlineAlert
          tone="danger"
          title="风控规则刷新失败"
          description={`${ruleLoadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={loadRules}>重新尝试</Button>}
        />
      )}

      <div className="operations-workspace risk-workspace">
        <section className="operations-main risk-events-main">
          {loading && !events.length ? (
            <div className="loading-state">正在读取风险事件…</div>
          ) : eventLoadError && !events.length ? (
            <ErrorState
              title="风险事件读取失败"
              description={eventLoadError}
              onRetry={loadEvents}
            />
          ) : events.length ? (
            <div className="table-shell risk-results compact-rows">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>等级</th>
                    <th>玩家</th>
                    <th>触发规则</th>
                    <th>次数</th>
                    <th>状态</th>
                    <th>发生时间</th>
                    {manageable && <th className="align-right">操作</th>}
                  </tr>
                </thead>
                <tbody>
                  {events.map((event) => (
                    <tr key={event.id} className={"risk-" + event.severity}>
                      <td>
                        <Badge tone={severityTone(event.severity)}>
                          {severityLabels[event.severity]}
                        </Badge>
                      </td>
                      <td>
                        <div className="event-player">
                          <strong>{event.playerName}</strong>
                          <code>{event.uid}</code>
                        </div>
                      </td>
                      <td>
                        <strong>{event.ruleName}</strong>
                        <small className="cell-subline">{event.ruleKey}</small>
                      </td>
                      <td>
                        {formatNumber(event.count)}
                        <span className="mobile-cell-label"> 次</span>
                      </td>
                      <td>
                        <Badge tone={riskStatusTone(event.status)}>
                          {riskStatusLabels[event.status]}
                        </Badge>
                      </td>
                      <td className="muted-cell">
                        {formatDate(event.occurredAt)}
                      </td>
                      {manageable && (
                        <td className="align-right">
                          <button
                            className="table-action"
                            onClick={() => startResolve(event)}
                          >
                            <ShieldAlert size={14} />
                            处置
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {pagination.total > pagination.limit && (
                <PaginationControls
                  pagination={pagination}
                  onPageChange={setPage}
                  noun="条事件"
                />
              )}
            </div>
          ) : (
            <EmptyState
              icon={ShieldAlert}
              title="当前筛选下没有风险事件"
              description="客户端按已启用规则上报后，事件会进入这里等待处置。"
            />
          )}
        </section>

        <aside className="operations-rail risk-rule-rail">
          <div className="operations-rail-head">
            <div>
              <span className="eyebrow">RISK RULES</span>
              <strong>{rules.length} 条规则</strong>
            </div>
            {manageable && (
              <button
                className="icon-button"
                aria-label="新建风控规则"
                onClick={() =>
                  setEditingRule({
                    ruleKey: "",
                    name: "",
                    severity: "medium",
                    enabled: true,
                  })
                }
              >
                <Plus size={17} />
              </button>
            )}
          </div>
          <div className="risk-rule-list">
            {rules.map((rule) => (
              <div key={rule.id}>
                <span>
                  <Badge tone={severityTone(rule.severity)}>
                    {severityLabels[rule.severity]}
                  </Badge>
                </span>
                <div>
                  <strong>{rule.name}</strong>
                  <code>{rule.ruleKey}</code>
                </div>
                <i className={rule.enabled ? "is-online" : ""} />
                {manageable && (
                  <div className="rail-row-actions">
                    <button onClick={() => setEditingRule({ ...rule })}>
                      编辑
                    </button>
                    <button className="danger" onClick={() => removeRule(rule)}>
                      删除
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {ruleLoading && !rules.length ? (
            <p className="rail-empty">正在读取风控规则…</p>
          ) : ruleLoadError && !rules.length ? (
            <div className="rail-error" role="alert">
              <span>规则读取失败</span>
              <button type="button" onClick={loadRules}>
                重试
              </button>
            </div>
          ) : (
            !rules.length && (
              <p className="rail-empty">创建规则后，客户端才可上报对应事件。</p>
            )
          )}
        </aside>
      </div>

      <Modal
        open={Boolean(editingRule)}
        onClose={() => {
          if (ruleSaveInFlight.current) return;
          setEditingRule(null);
          setRuleSaveError("");
        }}
        title={`${editingRule?.id ? "编辑" : "新建"}风控规则`}
        eyebrow="RISK RULE"
        footer={
          <>
            <Button
              disabled={savingRule}
              onClick={() => {
                setEditingRule(null);
                setRuleSaveError("");
              }}
            >
              取消
            </Button>
            <Button
              variant="primary"
              onClick={saveRule}
              disabled={
                savingRule || !editingRule?.ruleKey || !editingRule?.name
              }
            >
              {savingRule ? "正在保存…" : "保存"}
            </Button>
          </>
        }
      >
        {ruleSaveError && (
          <InlineAlert
            tone="danger"
            title="风控规则保存失败"
            description={ruleSaveError}
          />
        )}
        {editingRule && (
          <>
            <Field label="规则名称">
              <input
                className="input"
                value={editingRule.name}
                onChange={(event) =>
                  setEditingRule({ ...editingRule, name: event.target.value })
                }
                placeholder="例如 异常资源增长"
              />
            </Field>
            <Field label="规则 Key" hint="需要与游戏客户端上报的 ruleKey 一致">
              <input
                className="input"
                value={editingRule.ruleKey}
                onChange={(event) =>
                  setEditingRule({
                    ...editingRule,
                    ruleKey: event.target.value,
                  })
                }
                placeholder="abnormal_resource_growth"
              />
            </Field>
            <Field label="风险等级">
              <select
                className="input"
                value={editingRule.severity}
                onChange={(event) =>
                  setEditingRule({
                    ...editingRule,
                    severity: event.target.value,
                  })
                }
              >
                {Object.entries(severityLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="接收上报">
              <Switch
                checked={editingRule.enabled}
                onChange={(value) =>
                  setEditingRule({ ...editingRule, enabled: value })
                }
                label={editingRule.enabled ? "已启用" : "已停用"}
              />
            </Field>
          </>
        )}
      </Modal>

      <Modal
        open={Boolean(resolving)}
        onClose={() => {
          if (!resolutionPending.current) setResolving(null);
        }}
        closeOnBackdrop={!submitting}
        closeOnEscape={!submitting}
        title={`处置风险事件 · ${resolving?.playerName || ""}`}
        eyebrow="RISK RESOLUTION"
        wide
        danger={resolving?.severity === "critical"}
        footer={
          <>
            <Button disabled={submitting} onClick={() => setResolving(null)}>
              取消
            </Button>
            <Button variant="primary" disabled={submitting} onClick={resolve}>
              {submitting ? "保存中…" : "保存处置结果"}
            </Button>
          </>
        }
      >
        {resolutionError && (
          <InlineAlert
            tone="danger"
            title="保存处置结果失败"
            description={resolutionError}
          />
        )}
        {resolving && (
          <div
            className="resolution-layout"
            inert={submitting ? true : undefined}
          >
            <div>
              <Field label="事件状态">
                <select
                  className="input"
                  value={resolving.nextStatus}
                  onChange={(event) =>
                    setResolving({
                      ...resolving,
                      nextStatus: event.target.value,
                    })
                  }
                >
                  {Object.entries(riskStatusLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="ban-switches">
                <Switch
                  checked={resolving.nextItemBan}
                  onChange={(value) =>
                    setResolving({ ...resolving, nextItemBan: value })
                  }
                  label="物品封禁"
                />
                <Switch
                  checked={resolving.nextDataBan}
                  onChange={(value) =>
                    setResolving({ ...resolving, nextDataBan: value })
                  }
                  label="存档封禁"
                />
                <Switch
                  checked={resolving.nextRankBan}
                  onChange={(value) =>
                    setResolving({ ...resolving, nextRankBan: value })
                  }
                  label="榜单封禁"
                />
              </div>
              <Field label="处置说明">
                <textarea
                  className="input"
                  rows="5"
                  value={resolving.note}
                  onChange={(event) =>
                    setResolving({ ...resolving, note: event.target.value })
                  }
                  placeholder="记录复核依据或处理原因"
                />
              </Field>
            </div>
            <div className="event-evidence">
              <span className="eyebrow">EVENT EVIDENCE</span>
              <strong>{resolving.ruleName}</strong>
              <small>{formatDate(resolving.occurredAt)}</small>
              <pre>{JSON.stringify(resolving.details || {}, null, 2)}</pre>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
