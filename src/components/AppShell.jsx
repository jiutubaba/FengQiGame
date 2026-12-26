import ProjectMark from "./ProjectMark";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import {
  Activity,
  Boxes,
  ChevronDown,
  ChevronRight,
  FileArchive,
  FileKey2,
  Gift,
  LayoutGrid,
  ListChecks,
  LogOut,
  Map,
  Menu,
  MessageSquareText,
  RadioTower,
  ScrollText,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  UserCog,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useConfirm } from "./ui";
import { api } from "../api/client";
import { ANALYTICS_FEATURES } from "../../shared/analytics.js";
import { useAuth } from "../auth/AuthContext";
import { mapLandingPath } from "../utils/workspace";
import { projectPlatform } from "../utils/projects";

const workspaceNavigation = [
  ...ANALYTICS_FEATURES.map(({ key, name }) => ({
    id: `analysis-${key}`,
    label: name,
    icon: Activity,
    permission: "metrics.view",
    feature: key,
  })),
  {
    id: "metrics",
    label: "项目数据",
    icon: Activity,
    permission: "metrics.view",
  },
  { id: "config", label: "项目配置", icon: Settings2, permission: "map.view" },
  { id: "players", label: "玩家管理", icon: Users, permission: "players.view" },
  {
    id: "leaderboards",
    label: "排行榜中心",
    icon: Trophy,
    permission: "leaderboards.view",
  },
  {
    id: "risk",
    label: "风控中心",
    icon: ShieldAlert,
    permission: "risk.view",
  },
  { id: "gifts", label: "礼包与群抽", icon: Gift, permission: "gifts.manage" },
  {
    id: "feedback",
    label: "反馈问卷",
    icon: MessageSquareText,
    permission: "feedback.view",
  },
  {
    id: "anchors",
    label: "主播管理",
    icon: RadioTower,
    permission: "anchors.manage",
  },
  { id: "points", label: "埋点管理", icon: Boxes, permission: "points.manage" },
  { id: "logs", label: "日志管理", icon: ScrollText, permission: "logs.view" },
  {
    id: "files",
    label: "文件管理",
    icon: FileArchive,
    permission: "files.manage",
  },
  {
    id: "api-keys",
    label: "客户端接入",
    icon: FileKey2,
    permission: "api_keys.manage",
  },
];

const workspaceGroups = [
  {
    id: "insights",
    label: "数据监控",
    items: [
      "metrics",
      ...ANALYTICS_FEATURES.map(({ key }) => `analysis-${key}`),
      "leaderboards",
      "risk",
      "logs",
    ],
  },
  {
    id: "operations",
    label: "玩家运营",
    items: ["players", "feedback", "gifts", "anchors", "points"],
  },
  {
    id: "delivery",
    label: "项目管理",
    items: ["config", "files", "api-keys"],
  },
];

function SideLink({ to, icon: Icon, label, end = false, onClick }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) => `side-link ${isActive ? "active" : ""}`}
    >
      <Icon size={17} strokeWidth={1.8} />
      <span>{label}</span>
    </NavLink>
  );
}

export default function AppShell() {
  const { mapId } = useParams();
  const confirmAction = useConfirm();
  const [dirty, setDirty] = useState(false);
  const canLeave = async () =>
    !dirty ||
    (await confirmAction({
      title: "放弃未保存修改",
      description: "还有项目配置未保存，离开后这些修改将丢失。",
      confirmLabel: "放弃修改并离开",
    }));
  const guardLink = (event) => {
    if (
      !dirty ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.target.closest("a[href]");
    if (
      !link ||
      link.target ||
      link.download ||
      link.origin !== window.location.origin ||
      link.pathname === location.pathname
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const path = link.pathname + link.search + link.hash;
    canLeave().then((ok) => {
      if (ok) navigate(path);
    });
  };
  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAdmin, logout } = useAuth();
  const [list, setList] = useState({ maps: [] });
  const { maps } = list;
  const mapsRequestRef = useRef(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [healthy, setHealthy] = useState(null);
  const sidebarRef = useRef(null);
  const profileMenuRef = useRef(null);
  const profileTriggerRef = useRef(null);

  const directory = /^\/maps\/?$/.test(location.pathname);
  // 同一项目内切换面板无需重读权限。换项目或返回项目中心时使用新一轮请求。
  const target = useMemo(() => ({ directory, mapId }), [directory, mapId]);
  const ready = list.target === target;
  const refreshMaps = useCallback(() => {
    const request = mapsRequestRef.current;
    if (!request) return Promise.resolve(null);
    if (request.promise) return request.promise;
    const { target, signal } = request;
    const url = target.directory ? "/api/maps" : "/api/maps?view=navigation";
    setList((prev) => ({ ...prev, loading: true, error: "" }));
    request.promise = api(url, { signal })
      .then((items) => {
        if (signal.aborted) return null;
        setList({
          target,
          maps: items,
          updatedAt: target.directory ? new Date() : null,
        });
        return items;
      })
      .catch((error) => {
        if (!signal.aborted)
          setList((prev) => ({
            ...(prev.target === target ? prev : { maps: [] }),
            target,
            loading: false,
            error: error.message,
          }));
        return null;
      })
      .finally(() => {
        request.promise = null;
      });
    return request.promise;
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    mapsRequestRef.current = { target, signal: controller.signal };
    refreshMaps();
    return () => {
      controller.abort();
      mapsRequestRef.current = null;
    };
  }, [target, refreshMaps]);
  useEffect(() => {
    let stopped = false,
      timer,
      pending = false;
    const check = async () => {
      clearTimeout(timer);
      if (document.hidden || pending || stopped) return;
      pending = true;
      try {
        await api("/api/system/health", { signal: AbortSignal.timeout(8000) });
        if (!stopped) setHealthy(true);
      } catch {
        if (!stopped) setHealthy(false);
      } finally {
        pending = false;
        if (!stopped && !document.hidden) timer = setTimeout(check, 60000);
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  const selectedMap = useMemo(
    () => maps.find((item) => item.id === Number(mapId)),
    [maps, mapId],
  );
  const permissions = selectedMap?.permissions || [];
  const visibleWorkspaceNavigation = workspaceNavigation.filter(
    (item) =>
      (isAdmin || permissions.includes(item.permission)) &&
      (!item.feature || selectedMap?.analyticsFeatures?.includes(item.feature)),
  );
  const visibleWorkspaceGroups = workspaceGroups
    .map((group) => ({
      ...group,
      items: group.items
        .map((id) => visibleWorkspaceNavigation.find((item) => item.id === id))
        .filter(Boolean),
    }))
    .filter((group) => group.items.length);
  const inWorkspace = Boolean(mapId);
  const currentWorkspaceItem = visibleWorkspaceNavigation.find((item) =>
    location.pathname.endsWith(`/${item.id}`),
  );
  const closeMobile = () => setMobileOpen(false);

  useEffect(() => {
    setMobileOpen(false);
    setProfileOpen(false);
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location.pathname]);
  useEffect(() => {
    const align = () => {
      const current = document.querySelector(
        '.mobile-workspace-nav a[aria-current="page"]',
      );
      const nav = current?.closest("nav");
      if (!nav || !nav.clientWidth) return;
      const title =
        nav.querySelector(".mobile-workspace-label")?.offsetWidth || 0;
      const center = (nav.clientWidth + title - current.offsetWidth) / 2;
      nav.scrollLeft +=
        current.getBoundingClientRect().left -
        nav.getBoundingClientRect().left -
        center;
    };
    const frame = requestAnimationFrame(align);
    window.addEventListener("resize", align);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", align);
    };
  }, [selectedMap?.id, currentWorkspaceItem?.id]);
  useEffect(() => {
    const viewport = window.matchMedia("(max-width: 900px)");
    const closeDesktopDrawer = () => {
      if (!viewport.matches) setMobileOpen(false);
    };
    viewport.addEventListener("change", closeDesktopDrawer);
    return () => viewport.removeEventListener("change", closeDesktopDrawer);
  }, []);
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab" || !sidebarRef.current) return;
      const controls = [
        ...sidebarRef.current.querySelectorAll(
          "button:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])",
        ),
      ].filter((element) => element.offsetParent !== null);
      if (!controls.length) return;
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    const focusFrame = window.requestAnimationFrame(() =>
      sidebarRef.current?.querySelector(".mobile-close")?.focus(),
    );
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const closeOnOutside = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) {
        setProfileOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setProfileOpen(false);
      profileTriggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileOpen]);

  const signOut = async () => {
    if (!(await canLeave())) return;
    await logout();
    navigate("/login", { replace: true });
  };

  const navigateProfileMenu = (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = [
      ...(profileMenuRef.current?.querySelectorAll("[role='menuitem']") || []),
    ];
    if (!items.length) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : event.key === "ArrowUp"
            ? (currentIndex - 1 + items.length) % items.length
            : (currentIndex + 1) % items.length;
    items[nextIndex].focus();
  };

  const pageTitle =
    selectedMap?.name ||
    (location.pathname.startsWith("/admin/users")
      ? "账号与权限"
      : location.pathname.startsWith("/admin/audit")
        ? "审计日志"
        : location.pathname.startsWith("/admin/settings")
          ? "系统设置"
          : location.pathname.startsWith("/profile")
            ? "个人中心"
            : "项目中心");

  useEffect(() => {
    const currentTitle = currentWorkspaceItem?.label || pageTitle;
    document.title = selectedMap
      ? `${currentTitle} · ${selectedMap.name} · 风起游戏`
      : `${currentTitle} · 风起游戏`;
  }, [currentWorkspaceItem?.label, pageTitle, selectedMap]);

  return (
    <div className="app-frame" onClickCapture={guardLink}>
      <aside
        id="workspace-sidebar"
        ref={sidebarRef}
        className={`sidebar ${mobileOpen ? "is-open" : ""}`}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label="主导航"
      >
        <div className="sidebar-brand">
          <div className="brand-mark">
            <img src="/assets/fengqi-mark.svg" alt="风起游戏" />
          </div>
          <div>
            <strong>风起游戏</strong>
            <span>FENGQI GAMES</span>
          </div>
          <button
            type="button"
            className="mobile-close"
            onClick={closeMobile}
            aria-label="关闭导航"
          >
            <X size={18} />
          </button>
        </div>
        <nav className="sidebar-nav">
          <span className="nav-label">工作区</span>
          <SideLink
            to="/maps"
            icon={LayoutGrid}
            label="项目中心"
            end
            onClick={closeMobile}
          />
          {inWorkspace && selectedMap && (
            <>
              <div className="map-context">
                <ProjectMark platform={selectedMap.platform} />
                <div>
                  <strong>{selectedMap.name}</strong>
                  <span>
                    {projectPlatform(selectedMap.platform)?.label} · ID{" "}
                    {selectedMap.id}
                  </span>
                </div>
                {maps.length > 1 && (
                  <>
                    <ChevronDown size={15} aria-hidden="true" />
                    <select
                      aria-label="切换项目"
                      value={selectedMap.id}
                      onChange={async (event) => {
                        const target = maps.find(
                          (item) => item.id === Number(event.target.value),
                        );
                        if (target && (await canLeave()))
                          navigate(
                            mapLandingPath(
                              target,
                              isAdmin,
                              currentWorkspaceItem?.id,
                            ),
                          );
                      }}
                    >
                      {maps.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
              {visibleWorkspaceGroups.map((group) => (
                <div className="workspace-nav-group" key={group.id}>
                  <span className="workspace-group-label">{group.label}</span>
                  {group.items.map((item) => (
                    <SideLink
                      key={item.id}
                      to={`/maps/${selectedMap.id}/${item.id}`}
                      icon={item.icon}
                      label={item.label}
                      onClick={closeMobile}
                    />
                  ))}
                </div>
              ))}
            </>
          )}
          {isAdmin && (
            <>
              <span className="nav-label nav-label-spaced">系统管理</span>
              <SideLink
                to="/admin/users"
                icon={UserCog}
                label="账号与权限"
                onClick={closeMobile}
              />
              <SideLink
                to="/admin/audit"
                icon={ListChecks}
                label="审计日志"
                onClick={closeMobile}
              />
              <SideLink
                to="/admin/settings"
                icon={ShieldCheck}
                label="系统设置"
                onClick={closeMobile}
              />
            </>
          )}
          <span className="nav-label nav-label-spaced">账户</span>
          <SideLink
            to="/profile"
            icon={UserRound}
            label="个人中心"
            onClick={closeMobile}
          />
        </nav>
        <div className="sidebar-foot">
          <div className="system-health">
            <span
              className={`pulse-dot ${healthy === false ? "is-danger" : ""}`}
            />
            <div>
              <strong>
                {healthy === false
                  ? "系统连接异常"
                  : healthy
                    ? "系统运行正常"
                    : "正在检测系统"}
              </strong>
              <small>数据库与 API 健康检查</small>
            </div>
          </div>
          <span className="build-number">湖北风起文化有限公司</span>
        </div>
      </aside>

      <div className="app-main" inert={mobileOpen ? true : undefined}>
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu"
              onClick={() => setMobileOpen(true)}
              aria-label="打开导航"
              aria-expanded={mobileOpen}
              aria-controls="workspace-sidebar"
            >
              <Menu size={19} />
            </button>
            <nav className="breadcrumb" aria-label="当前位置">
              <Map size={15} />
              {inWorkspace && selectedMap ? (
                <>
                  <Link className="breadcrumb-home" to="/maps">
                    项目中心
                  </Link>
                  <ChevronRight className="breadcrumb-separator" size={14} />
                  <Link
                    className="breadcrumb-map"
                    to={`/maps/${selectedMap.id}`}
                  >
                    {selectedMap.name}
                  </Link>
                  {currentWorkspaceItem && (
                    <>
                      <ChevronRight
                        className="breadcrumb-separator"
                        size={14}
                      />
                      <strong aria-current="page">
                        {currentWorkspaceItem.label}
                      </strong>
                    </>
                  )}
                </>
              ) : (
                <strong aria-current="page">{pageTitle}</strong>
              )}
            </nav>
          </div>
          <div className="topbar-right">
            <div className="profile-menu-wrap" ref={profileMenuRef}>
              <button
                ref={profileTriggerRef}
                type="button"
                className="profile-trigger"
                onClick={() => setProfileOpen((value) => !value)}
                onKeyDown={(event) => {
                  if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
                  event.preventDefault();
                  setProfileOpen(true);
                  window.requestAnimationFrame(() => {
                    const items =
                      profileMenuRef.current?.querySelectorAll(
                        "[role='menuitem']",
                      );
                    items?.[
                      event.key === "ArrowUp" ? items.length - 1 : 0
                    ]?.focus();
                  });
                }}
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                aria-controls="profile-menu"
              >
                <span className="avatar">{user?.displayName?.[0] || "用"}</span>
                <span className="profile-copy">
                  <strong>{user?.displayName}</strong>
                  <small>{isAdmin ? "系统管理员" : "授权用户"}</small>
                </span>
                <ChevronDown size={14} />
              </button>
              {profileOpen && (
                <div
                  className="profile-popover"
                  id="profile-menu"
                  role="menu"
                  onKeyDown={navigateProfileMenu}
                >
                  <button
                    role="menuitem"
                    onClick={async () => {
                      if (!(await canLeave())) return;
                      navigate("/profile");
                      setProfileOpen(false);
                    }}
                  >
                    <UserRound size={16} />
                    个人中心
                  </button>
                  <button role="menuitem" onClick={signOut}>
                    <LogOut size={16} />
                    退出登录
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        {inWorkspace && selectedMap && (
          <nav className="mobile-workspace-nav" aria-label="当前项目功能">
            <span className="mobile-workspace-label">{selectedMap.name}</span>
            {visibleWorkspaceGroups.map((group) => (
              <div className="mobile-workspace-group" key={group.id}>
                <span>{group.label}</span>
                {group.items.map(({ id, label, icon: Icon }) => (
                  <NavLink
                    key={id}
                    to={`/maps/${selectedMap.id}/${id}`}
                    className={({ isActive }) => (isActive ? "active" : "")}
                  >
                    <Icon size={15} />
                    {label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        )}
        <main className="page-content">
          {ready && list.error && !directory && (
            <div className="directory-retry" role="alert">
              项目导航读取失败{" "}
              <button type="button" onClick={refreshMaps}>
                重新加载
              </button>
            </div>
          )}
          <Outlet
            context={{
              maps,
              mapsLoading: !ready || Boolean(list.loading),
              mapsError: ready ? list.error : "",
              selectedMap: ready ? selectedMap : null,
              navigationReady: ready,
              refreshMaps,
              mapsUpdatedAt: ready ? list.updatedAt : null,
              setDirty,
            }}
          />
        </main>
      </div>
      {mobileOpen && (
        <button
          type="button"
          className="mobile-scrim"
          onClick={closeMobile}
          aria-label="关闭导航"
        />
      )}
    </div>
  );
}
