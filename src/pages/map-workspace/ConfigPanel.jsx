import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useDeferredValue,
} from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router";
import {
  Download,
  Search,
  Braces,
  ChevronRight,
  Code2,
  Database,
  Edit3,
  Gift,
  ListChecks,
  Save,
  Settings2,
  ShieldAlert,
  Shuffle,
  Trophy,
  Trash2,
} from "lucide-react";
import { api } from "../../api/client";
import { lazyView } from "../../components/lazyView";
import {
  Button,
  ErrorState,
  Field,
  InlineAlert,
  Modal,
  useConfirm,
  useToast,
} from "../../components/ui";
import {
  PRELOAD_CODE_LIMIT_BYTES,
  createPreloadWorkspace,
  normalizePreloadWorkspace,
} from "../../../shared/preload-files.js";
import AnalyticsFeatures from "./AnalyticsFeatures";
import { usePreloadInspection } from "./usePreloadInspection";
import { PROJECT_PLATFORMS } from "../../utils/projects";

const PreloadWorkspace = lazyView(
  () => import("./PreloadWorkspace"),
  <div className="loading-state" role="status">
    正在加载代码编辑器…
  </div>,
);
const configSections = [
  ["basic", "基础信息", Edit3, "项目设置"],
  ["features", "开放功能", Settings2],
  ["ranks", "榜单配置", Trophy, "运营配置"],
  ["gifts", "礼包配置", Gift],
  ["anchorGifts", "主播福利礼包", Gift],
  ["globals", "全局存档", Database, "数据与代码"],
  ["dayLimits", "存档每日上限", ListChecks],
  ["randomGroups", "随机数存档", Shuffle],
  ["preloadCode", "预加载代码", Code2],
];

export default function ConfigPanel({ map, mapId, isAdmin, can, refreshMap }) {
  const { setDirty } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [active, setActive] = useState(
    () =>
      configSections.find(([key]) => key === params.get("tab"))?.[0] || "basic",
  );
  const [sectionSearch, setSectionSearch] = useState("");
  const visibleSections = configSections.filter(([key, label]) =>
    (label + key).toLowerCase().includes(sectionSearch.toLowerCase().trim()),
  );

  const [featuresChanged, setFeaturesChanged] = useState(false);
  const [config, setConfig] = useState(null);
  const [mapForm, setMapForm] = useState({
    name: map.name,
    description: map.description || "",
    platform: map.platform,
  });
  const [editorDraft, setEditor] = useState(null);
  const [preloadDraft, setPreloadWorkspace] = useState(null);
  const [configLoading, setConfigLoading] = useState(false);
  const configRequest = useRef(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [deleteStep, setDeleteStep] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [clearSaving, setClearSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [mapSaving, setMapSaving] = useState(false);
  const [sectionSaving, setSectionSaving] = useState(false);
  const [configError, setConfigError] = useState("");
  const [mapSaveError, setMapSaveError] = useState("");
  const [sectionSaveError, setSectionSaveError] = useState("");
  const [sectionSaveConflict, setSectionSaveConflict] = useState(false);
  const [clearError, setClearError] = useState("");
  const [archiveError, setArchiveError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const navigate = useNavigate();
  const confirmAction = useConfirm();
  const toast = useToast();
  const editable = can("map.edit");
  const sectionEditable = editable && (active !== "preloadCode" || isAdmin);

  const needsConfig = active !== "basic" && active !== "features";
  const isPreload = active === "preloadCode";
  const load = useCallback(() => {
    if (configRequest.current) return configRequest.current.promise;
    const controller = new AbortController();
    const { signal } = controller;
    setConfigError("");
    setConfigLoading(true);
    const promise = api(`/api/maps/${mapId}/config`, { signal })
      .then((next) => {
        if (signal.aborted) return null;
        setConfig(next);
        setEditor(null);
        setPreloadWorkspace(null);
        setSectionSaveError("");
        setSectionSaveConflict(false);
        return next;
      })
      .catch((error) => {
        if (!signal.aborted) setConfigError(error.message);
        return null;
      })
      .finally(() => {
        if (!signal.aborted) {
          configRequest.current = null;
          setConfigLoading(false);
        }
      });
    configRequest.current = { controller, promise };
    return promise;
  }, [mapId]);
  useEffect(() => {
    return () => {
      configRequest.current?.controller.abort();
      configRequest.current = null;
    };
  }, [mapId]);
  useEffect(() => {
    if (needsConfig && !config) load();
    if (isPreload) PreloadWorkspace.preload();
  }, [config, isPreload, load, needsConfig]);

  const mapChanged =
    mapForm.name !== map.name ||
    mapForm.description !== (map.description || "") ||
    mapForm.platform !== map.platform;
  const savedEditor = useMemo(
    () =>
      !config || !needsConfig || isPreload
        ? ""
        : JSON.stringify(config[active] || [], null, 2),
    [config, active, needsConfig, isPreload],
  );
  const editor = editorDraft ?? savedEditor;
  const savedPreloadWorkspace = useMemo(
    () => (config && isPreload ? configPreloadWorkspace(config) : null),
    [config, isPreload],
  );
  const preloadWorkspace = isPreload
    ? (preloadDraft ?? savedPreloadWorkspace)
    : null;
  const checked = usePreloadInspection(preloadWorkspace);
  const inspection = checked?.inspection;
  const sectionChanged =
    needsConfig &&
    Boolean(config) &&
    (isPreload
      ? !samePreloadFiles(preloadWorkspace, savedPreloadWorkspace)
      : editor !== savedEditor);
  const preloadCodeOverLimit =
    isPreload && inspection?.compiledBytes > PRELOAD_CODE_LIMIT_BYTES;
  const canSaveSection =
    sectionEditable &&
    sectionChanged &&
    !sectionSaving &&
    !configError &&
    !configLoading &&
    (!isPreload || (Boolean(inspection) && !preloadCodeOverLimit));
  function saveLabel() {
    if (sectionSaving) return "正在保存…";
    if (configError) return "配置读取失败";
    if (!config || configLoading) return "等待读取配置";
    if (isPreload && !inspection)
      return checked?.error ? "检查失败" : "正在检查…";
    if (preloadCodeOverLimit) return "发布体积超限";
    if (sectionChanged) return isPreload ? "保存并发布" : "保存配置";
    return isPreload ? "代码已保存" : "配置已保存";
  }

  const dirty =
    active === "basic"
      ? mapChanged
      : active === "features"
        ? featuresChanged
        : sectionChanged;
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  const fieldsChanged = [
    ["name", "项目名称"],
    ["description", "项目说明"],
    ["platform", "所属平台"],
  ]
    .filter(([name]) => mapForm[name] !== (map[name] || ""))
    .map(([, label]) => label);
  const summaryEditor = useDeferredValue(editor);
  const sectionSummary = useMemo(() => {
    if (!sectionChanged || active === "features") return "";
    if (active === "preloadCode")
      return inspection
        ? "预加载工作区 · 发布体积 " +
            inspection.compiledBytes.toLocaleString("zh-CN") +
            " 字节"
        : "";
    try {
      const next = JSON.parse(summaryEditor);
      if (!Array.isArray(next)) return "请使用 JSON 数组";
      const saved = config[active] || [];
      const changed = next.filter(
        (item, index) =>
          index < saved.length &&
          JSON.stringify(item) !== JSON.stringify(saved[index]),
      ).length;
      const delta = next.length - saved.length;
      return (
        [
          changed ? "修改 " + changed + " 项" : "",
          delta > 0
            ? "新增 " + delta + " 项"
            : delta < 0
              ? "减少 " + -delta + " 项"
              : "",
        ]
          .filter(Boolean)
          .join(" · ") || "仅格式变化"
      );
    } catch {
      return "JSON 语法有误";
    }
  }, [active, config, summaryEditor, inspection, sectionChanged]);
  const selectSection = async (nextSection) => {
    if (nextSection === active || mapSaving || sectionSaving) return;
    if (
      dirty &&
      !(await confirmAction({
        title: "放弃未保存修改",
        description: "当前板块还有未保存修改，确认切换吗？",
        detail: "继续切换后，本板块尚未保存的内容会被还原。",
        confirmLabel: "放弃修改",
      }))
    )
      return;
    if (active === "basic") {
      setMapForm({
        name: map.name,
        description: map.description || "",
        platform: map.platform,
      });
    }
    setPreloadWorkspace(null);
    setEditor(null);
    setMapSaveError("");
    setSectionSaveError("");
    setSectionSaveConflict(false);
    setActive(nextSection);
    setSectionSearch("");
    setParams(nextSection === "basic" ? {} : { tab: nextSection }, {
      replace: true,
    });
  };

  const saveMap = async () => {
    setMapSaving(true);
    setMapSaveError("");
    try {
      await api(`/api/maps/${mapId}`, {
        method: "PATCH",
        body: mapForm,
      });
      await refreshMap();
      toast("项目基础信息已保存");
    } catch (error) {
      setMapSaveError(error.message);
    } finally {
      setMapSaving(false);
    }
  };
  const saveSection = async () => {
    if (!canSaveSection) return;
    setSectionSaving(true);
    setSectionSaveError("");
    setSectionSaveConflict(false);
    try {
      const body =
        active === "preloadCode"
          ? {
              preloadWorkspace,
              expectedUpdatedAt: config.updatedAt,
            }
          : { [active]: JSON.parse(editor) };
      const next = await api(`/api/maps/${mapId}/config`, {
        method: "PUT",
        body,
      });
      setConfig(next);
      setEditor((draft) => (draft === editorDraft ? null : draft));
      setPreloadWorkspace((draft) => (draft === preloadDraft ? null : draft));
      toast(active === "preloadCode" ? "预加载代码已打包保存" : "配置已保存");
    } catch (error) {
      setSectionSaveConflict(error.code === "CONFLICT");
      setSectionSaveError(
        error instanceof SyntaxError ? "JSON 格式不正确" : error.message,
      );
    } finally {
      setSectionSaving(false);
    }
  };
  const exportConfig = async () => {
    const current = config || (await load());
    if (!current) return;
    const blob = new Blob([JSON.stringify(current, null, 2)], {
        type: "application/json",
      }),
      url = URL.createObjectURL(blob),
      anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `map-${mapId}-config.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const clearRuntime = async () => {
    setClearSaving(true);
    setClearError("");
    try {
      const counts = await api(`/api/maps/${mapId}/runtime/clear`, {
        method: "POST",
        body: { confirmName },
      });
      setClearOpen(false);
      setConfirmName("");
      toast(
        `运行数据已清理：${Object.values(counts).reduce((sum, value) => sum + value, 0)} 条`,
      );
    } catch (error) {
      setClearError(error.message);
    } finally {
      setClearSaving(false);
    }
  };
  const archiveMap = async () => {
    if (
      !(await confirmAction({
        title: "归档地图",
        description: `确认归档地图“${map.name}”？`,
        detail: "归档后会退出普通地图列表，但关联业务数据仍会保留。",
        confirmLabel: "确认归档",
      }))
    )
      return;
    setArchiving(true);
    setArchiveError("");
    try {
      await api(`/api/maps/${mapId}`, { method: "DELETE" });
      toast("地图已归档");
      navigate("/maps");
    } catch (error) {
      setArchiveError(error.message);
    } finally {
      setArchiving(false);
    }
  };
  const deleteMapPermanently = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      await api(`/api/maps/${mapId}/permanent`, {
        method: "DELETE",
        body: { confirmMapId: map.id, confirmName: map.name },
      });
      setDeleteStep(0);
      toast("地图及服务器数据已永久删除");
      navigate("/maps");
    } catch (error) {
      setDeleteError(error.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="config-layout">
      <nav className="config-sidebar" aria-label="项目配置分类">
        <div className="config-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label="搜索配置板块"
            value={sectionSearch}
            onChange={(event) => setSectionSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSectionSearch("");
              if (event.key === "Enter" && visibleSections.length === 1)
                selectSection(visibleSections[0][0]);
            }}
            placeholder="搜索配置板块"
          />
        </div>
        {!visibleSections.length && (
          <p className="config-search-empty">未找到对应板块</p>
        )}
        {visibleSections.map(([key, label, Icon, group]) => (
          <div className="config-nav-item" key={key}>
            {!sectionSearch && group && (
              <span className="nav-label">{group}</span>
            )}
            <button
              type="button"
              className={active === key ? "active" : ""}
              aria-current={active === key ? "page" : undefined}
              onClick={() => selectSection(key)}
            >
              <Icon size={16} />
              <span>{label}</span>
              {active === key && dirty && (
                <i className="edit-dot" title="尚未保存" />
              )}
              {active === key && <ChevronRight size={13} />}
            </button>
          </div>
        ))}
      </nav>
      <section className="config-surface">
        {active === "features" ? (
          <AnalyticsFeatures
            map={map}
            mapId={mapId}
            isAdmin={isAdmin}
            refreshMap={refreshMap}
            onDirtyChange={setFeaturesChanged}
          />
        ) : active === "basic" ? (
          <>
            <div className="config-surface-head">
              <div>
                <h3>项目基础信息</h3>
                <p>管理项目名称、所属平台和展示信息。</p>
              </div>
              {editable && (
                <Button
                  variant="primary"
                  icon={Save}
                  onClick={saveMap}
                  disabled={!mapChanged || mapSaving}
                >
                  {mapSaving
                    ? "正在保存…"
                    : mapChanged
                      ? "保存项目"
                      : "项目已保存"}
                </Button>
              )}
            </div>
            {mapChanged && (
              <InlineAlert
                title="有未保存修改"
                description={
                  "已修改" + fieldsChanged.join("、") + "。请保存后再离开。"
                }
              />
            )}
            {configError && (
              <InlineAlert
                tone="danger"
                title="完整配置读取失败"
                description={configError}
                action={<Button onClick={load}>重新尝试</Button>}
              />
            )}
            {mapSaveError && (
              <InlineAlert
                tone="danger"
                title="项目基础信息保存失败"
                description={mapSaveError}
                action={<Button onClick={saveMap}>重新保存</Button>}
              />
            )}
            <div className="form-grid config-basic-form">
              <Field label="所属平台">
                <select
                  className="input"
                  value={mapForm.platform}
                  onChange={(event) =>
                    setMapForm({ ...mapForm, platform: event.target.value })
                  }
                  disabled={!editable}
                >
                  {PROJECT_PLATFORMS.map((platform) => (
                    <option key={platform.value} value={platform.value}>
                      {platform.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="项目名称">
                <input
                  className="input"
                  value={mapForm.name}
                  onChange={(event) =>
                    setMapForm({ ...mapForm, name: event.target.value })
                  }
                  readOnly={!editable}
                />
              </Field>
              <Field label="项目说明" className="config-full-width">
                <textarea
                  className="input"
                  rows="3"
                  value={mapForm.description}
                  onChange={(event) =>
                    setMapForm({ ...mapForm, description: event.target.value })
                  }
                  readOnly={!editable}
                />
              </Field>
            </div>
            <div className="form-actions">
              <Button
                icon={Download}
                onClick={exportConfig}
                disabled={configLoading}
              >
                {configLoading ? "正在读取完整配置…" : "导出完整配置"}
              </Button>
            </div>
            {archiveError && (
              <InlineAlert
                tone="danger"
                title="地图归档失败"
                description={archiveError}
                action={<Button onClick={archiveMap}>重新归档</Button>}
              />
            )}
            {isAdmin && (
              <section className="config-lifecycle" aria-label="项目生命周期">
                <div className="config-lifecycle-head">
                  <h4>项目生命周期</h4>
                  <span>操作前请确认影响范围</span>
                </div>
                <div className="config-lifecycle-row">
                  <div>
                    <strong>清理运行数据</strong>
                    <p>清理玩家与运行记录，保留项目配置、开放功能及文件。</p>
                  </div>
                  <Button
                    onClick={() => {
                      setClearError("");
                      setClearOpen(true);
                    }}
                  >
                    清理数据
                  </Button>
                </div>
                <div className="config-lifecycle-row">
                  <div>
                    <strong>归档地图</strong>
                    <p>退出活跃列表，保留关联业务数据。</p>
                  </div>
                  <Button onClick={archiveMap} disabled={archiving}>
                    {archiving ? "正在归档…" : "归档地图"}
                  </Button>
                </div>
                <div className="danger-zone map-delete-zone">
                  <div>
                    <ShieldAlert size={19} />
                    <span>
                      <strong>永久删除地图</strong>
                      <small>
                        清除玩家、存档、配置、榜单、礼包、日志、API Key
                        和上传文件， 不可撤销。
                      </small>
                    </span>
                  </div>
                  <Button
                    variant="danger"
                    icon={Trash2}
                    onClick={() => {
                      setDeleteError("");
                      setDeleteStep(1);
                    }}
                  >
                    永久删除
                  </Button>
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            <div className="config-surface-head">
              <div>
                <h3>{configSections.find(([key]) => key === active)?.[1]}</h3>
                <p>
                  {active === "preloadCode"
                    ? "将 Lua 文件直接放在根目录，保存后由服务端统一打包下发。"
                    : "使用 JSON 数组维护结构化配置，保存前会进行语法校验。"}
                </p>
              </div>
              {sectionEditable && (
                <Button
                  variant="primary"
                  icon={Save}
                  onClick={saveSection}
                  disabled={!canSaveSection}
                >
                  {saveLabel()}
                </Button>
              )}
            </div>
            {sectionSummary && (
              <div className="edit-summary" role="status">
                未保存 · {sectionSummary}
              </div>
            )}
            {configError ? (
              <ErrorState description={configError} onRetry={load} />
            ) : !config || configLoading ? (
              <div className="loading-state" role="status">
                正在读取完整配置…
              </div>
            ) : (
              <>
                {sectionChanged && (
                  <InlineAlert
                    title="有未保存修改"
                    description={
                      active === "preloadCode"
                        ? "保存后会从 main.lua 开始打包，并更新游戏启动接口下发的代码。"
                        : "保存前会校验当前配置格式。"
                    }
                  />
                )}
                {sectionSaveError && (
                  <InlineAlert
                    tone="danger"
                    title="配置保存失败"
                    description={sectionSaveError}
                    action={
                      <Button
                        onClick={sectionSaveConflict ? load : saveSection}
                        disabled={
                          sectionSaveConflict ? configLoading : !canSaveSection
                        }
                      >
                        {sectionSaveConflict ? "重新读取" : "重新保存"}
                      </Button>
                    }
                  />
                )}
                {checked?.error && (
                  <InlineAlert
                    tone="danger"
                    title={checked.error}
                    action={
                      <Button
                        onClick={() =>
                          setPreloadWorkspace({ ...preloadWorkspace })
                        }
                      >
                        重新检查
                      </Button>
                    }
                  />
                )}
                {isPreload ? (
                  <PreloadWorkspace
                    workspace={preloadWorkspace}
                    onChange={setPreloadWorkspace}
                    editable={sectionEditable}
                    inspection={inspection}
                    checkFailed={Boolean(checked?.error)}
                    overLimit={preloadCodeOverLimit}
                  />
                ) : (
                  <div className="config-editor-stack">
                    <div className="config-editor-label">
                      <span>
                        <Braces size={15} />
                        {active}.json
                      </span>
                      <span>
                        JSON 数组{sectionEditable ? " · 可编辑" : " · 只读"}
                      </span>
                    </div>
                    <textarea
                      aria-label={`${configSections.find(([key]) => key === active)?.[1]} JSON`}
                      className="code-editor config-editor"
                      spellCheck="false"
                      value={editor}
                      onChange={(event) => setEditor(event.target.value)}
                      readOnly={!sectionEditable}
                    />
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
      <Modal
        open={clearOpen}
        onClose={() => {
          if (!clearSaving) setClearOpen(false);
        }}
        danger
        title="清理运行数据"
        eyebrow="DANGEROUS OPERATION"
        footer={
          <>
            <Button onClick={() => setClearOpen(false)} disabled={clearSaving}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={clearRuntime}
              disabled={confirmName !== map.name || clearSaving}
            >
              {clearSaving ? "正在清理…" : "确认清理"}
            </Button>
          </>
        }
      >
        {clearError && (
          <InlineAlert
            tone="danger"
            title="运行数据清理失败"
            description={clearError}
            action={<Button onClick={clearRuntime}>重新清理</Button>}
          />
        )}
        <p className="warning-note">
          将删除当前地图的玩家、礼包资格、消息、日志、指标、玩法分析记录、排行榜实时数据与快照、风控事件，并把埋点次数归零。排行榜定义、风控规则、地图配置、开放功能和文件不会删除，操作会写入审计日志。
        </p>
        <Field label={`输入地图名称“${map.name}”确认`}>
          <input
            className="input"
            value={confirmName}
            onChange={(event) => setConfirmName(event.target.value)}
          />
        </Field>
      </Modal>
      <Modal
        open={deleteStep === 1}
        onClose={() => setDeleteStep(0)}
        danger
        title="永久删除地图"
        eyebrow="PERMANENT DELETION · 第一次确认"
        footer={
          <>
            <Button onClick={() => setDeleteStep(0)}>取消</Button>
            <Button
              variant="danger"
              icon={ShieldAlert}
              onClick={() => setDeleteStep(2)}
            >
              确认风险，继续删除
            </Button>
          </>
        }
      >
        <p className="warning-note danger-warning">
          此操作不是归档，也不是清理运行数据。继续后将进入最终确认。
        </p>
        <ul className="danger-consequence-list">
          <li>删除当前地图的全部玩家与存档数据。</li>
          <li>删除地图配置、礼包、榜单及快照、风控、日志和 API Key。</li>
          <li>删除服务器上传卷中该地图的全部文件。</li>
          <li>后台不提供撤销或恢复按钮。</li>
        </ul>
      </Modal>
      <Modal
        open={deleteStep === 2}
        onClose={() => {
          if (!deleting) setDeleteStep(0);
        }}
        danger
        title={`最终确认：永久删除“${map.name}”`}
        eyebrow="PERMANENT DELETION · 第二次确认"
        footer={
          <>
            <Button onClick={() => setDeleteStep(0)} disabled={deleting}>
              取消
            </Button>
            <Button
              variant="danger"
              icon={Trash2}
              onClick={deleteMapPermanently}
              disabled={deleting}
            >
              {deleting ? "正在永久删除…" : "确认永久删除"}
            </Button>
          </>
        }
      >
        {deleteError && (
          <InlineAlert
            tone="danger"
            title="地图永久删除失败"
            description={deleteError}
          />
        )}
        <div className="permanent-delete-target">
          <span>即将永久删除</span>
          <strong>{map.name}</strong>
          <code>地图 ID：{map.id}</code>
        </div>
        <p className="warning-note danger-warning">
          确认后，当前在线数据库和上传卷中的地图数据将不可恢复。历史审计记录会保留，已有数据库与上传卷备份仍按原保留期管理。
        </p>
      </Modal>
    </div>
  );
}

function configPreloadWorkspace(config) {
  return config.preloadWorkspace
    ? normalizePreloadWorkspace(config.preloadWorkspace)
    : createPreloadWorkspace(config.preloadCode || "");
}

// 文件和目录已按路径排序。输入时只比较路径和内容，避免反复序列化整份源码。
function samePreloadFiles(left, right) {
  return (
    left === right ||
    (left.files.length === right.files.length &&
      left.folders.length === right.folders.length &&
      left.folders.every((path, i) => path === right.folders[i]) &&
      left.files.every(
        (file, i) =>
          file.path === right.files[i].path &&
          file.content === right.files[i].content,
      ))
  );
}
