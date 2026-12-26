import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  RefreshCw,
  Grid2X2,
  List,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Modal,
  SectionHead,
  useToast,
} from "../components/ui";
import { ProjectCard, ProjectSummary } from "../components/ProjectCard";
import "../styles/projects.css";
import { PROJECT_PLATFORMS } from "../utils/projects";

export default function MapCenter() {
  const [viewParams, setViewParams] = useSearchParams();
  const [view, setView] = useState(() =>
    viewParams.get("view") === "list" ? "list" : "grid",
  );
  const [search, setSearch] = useState(() => viewParams.get("q") || "");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [form, setForm] = useState({
    name: "",
    description: "",
    platform: "kk",
  });
  const navigate = useNavigate();
  const toast = useToast();
  const { isAdmin } = useAuth();
  const {
    maps,
    mapsLoading: loading,
    mapsError: loadError,
    refreshMaps,
    mapsUpdatedAt,
  } = useOutletContext();
  const deferredSearch = useDeferredValue(search);

  const [platform, setPlatform] = useState(() =>
    PROJECT_PLATFORMS.some((p) => p.value === viewParams.get("platform"))
      ? viewParams.get("platform")
      : "",
  );
  useEffect(() => {
    const update = () => {
      if (!document.hidden) refreshMaps();
    };
    const timer = setInterval(update, 60000);
    const resume = () => {
      if (!document.hidden) update();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refreshMaps]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (search.trim()) next.set("q", search.trim());
    if (platform) next.set("platform", platform);
    if (view !== "grid") next.set("view", view);
    if (next.toString() !== viewParams.toString())
      setViewParams(next, { replace: true });
  }, [platform, search, setViewParams, view, viewParams]);

  const matches = useMemo(() => {
    const term = deferredSearch.trim().toLowerCase();
    if (!term) return maps;
    return maps.filter(
      (item) =>
        item.name.toLowerCase().includes(term) ||
        String(item.id).includes(term),
    );
  }, [deferredSearch, maps]);
  const filtered = useMemo(
    () =>
      PROJECT_PLATFORMS.flatMap((item) =>
        platform && platform !== item.value
          ? []
          : matches.filter((map) => map.platform === item.value),
      ),
    [matches, platform],
  );
  const busy = loading && !mapsUpdatedAt;

  const createMap = async () => {
    setCreating(true);
    setCreateError("");
    try {
      const created = await api("/api/maps", { method: "POST", body: form });
      setCreateOpen(false);
      setForm({ name: "", description: "", platform: "kk" });
      toast("项目已创建");
      navigate(`/maps/${created.id}/metrics`);
    } catch (error) {
      setCreateError(error.message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page-stack page-enter map-center-page">
      <SectionHead
        title="项目中心"
        description={
          mapsUpdatedAt
            ? "数据更新于 " +
              mapsUpdatedAt.toLocaleTimeString("zh-CN", { hour12: false }) +
              " · 每分钟刷新"
            : "按平台查看已授权的项目"
        }
        actions={
          <>
            <Button icon={RefreshCw} onClick={refreshMaps} disabled={loading}>
              {loading ? "刷新中…" : "刷新"}
            </Button>
            {isAdmin && (
              <Button
                variant="primary"
                icon={Plus}
                onClick={() => {
                  setCreateError("");
                  setCreateOpen(true);
                }}
              >
                新建项目
              </Button>
            )}
          </>
        }
      />
      {!busy && <ProjectSummary projects={filtered} />}
      <div className="directory-tools">
        <nav aria-label="选择项目平台" className="platform-filter">
          {[{ label: "全部项目", value: "" }, ...PROJECT_PLATFORMS].map(
            (item) => (
              <button
                type="button"
                key={item.value}
                aria-pressed={platform === item.value}
                onClick={() => setPlatform(item.value)}
              >
                {item.label}{" "}
                <span>
                  {
                    matches.filter(
                      (m) => !item.value || m.platform === item.value,
                    ).length
                  }
                </span>
              </button>
            ),
          )}
        </nav>
        <div className="search-box">
          <Search size={16} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索项目名称或 ID"
            aria-label="搜索项目名称或 ID"
          />
        </div>
        <div className="view-toggle">
          <button
            type="button"
            className={view === "list" ? "active" : ""}
            onClick={() => setView("list")}
            aria-label="列表视图"
            aria-pressed={view === "list"}
          >
            <List size={16} />
            <span>列表</span>
          </button>
          <button
            type="button"
            className={view === "grid" ? "active" : ""}
            onClick={() => setView("grid")}
            aria-label="卡片视图"
            aria-pressed={view === "grid"}
          >
            <Grid2X2 size={16} />
            <span>卡片</span>
          </button>
        </div>
      </div>

      {loadError && maps.length > 0 && (
        <InlineAlert
          tone="danger"
          title="项目列表刷新失败"
          description={loadError}
          action={<Button onClick={refreshMaps}>重新尝试</Button>}
        />
      )}

      {busy ? (
        <div className="loading-state">正在读取项目数据…</div>
      ) : loadError && !maps.length ? (
        <ErrorState description={loadError} onRetry={refreshMaps} />
      ) : filtered.length ? (
        <div className={"directory-projects view-" + view}>
          {filtered.map((map) => (
            <ProjectCard key={map.id} map={map} isAdmin={isAdmin} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={ShieldCheck}
          title={
            search.trim() || platform
              ? "没有匹配的项目"
              : "当前没有可访问的项目"
          }
          description={
            search.trim() || platform
              ? "请切换平台或尝试其他项目名称、ID。"
              : isAdmin
                ? "创建第一个项目后即可开始接入游戏客户端。"
                : "请联系管理员为账号分配地图与功能权限。"
          }
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="新建项目"
        eyebrow="CREATE PROJECT"
        closeOnBackdrop={!creating}
        closeOnEscape={!creating}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={createMap}
              disabled={!form.name.trim() || creating}
            >
              {creating ? "正在创建…" : "创建项目"}
            </Button>
          </>
        }
      >
        {createError && (
          <InlineAlert
            tone="danger"
            title="项目创建失败"
            description={createError}
          />
        )}
        <div
          className="field"
          role="radiogroup"
          aria-labelledby="project-platform-label"
        >
          <span className="field-label" id="project-platform-label">
            所属平台
          </span>
          <div className="platform-choice-grid">
            {PROJECT_PLATFORMS.map((platform) => (
              <label
                className={form.platform === platform.value ? "active" : ""}
                key={platform.value}
              >
                <input
                  type="radio"
                  name="project-platform"
                  value={platform.value}
                  checked={form.platform === platform.value}
                  onChange={() =>
                    setForm({ ...form, platform: platform.value })
                  }
                />
                <span>
                  <strong>{platform.label}</strong>
                  <small>{platform.description}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
        <Field label="项目名称">
          <input
            className="input"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="请输入唯一的项目名称"
          />
        </Field>
        <Field label="说明">
          <textarea
            className="input"
            rows="4"
            value={form.description}
            onChange={(event) =>
              setForm({ ...form, description: event.target.value })
            }
            placeholder="用途、负责人或接入说明"
          />
        </Field>
      </Modal>
    </div>
  );
}
