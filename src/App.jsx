import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { useAuth } from "./auth/AuthContext";
import { lazyView } from "./components/lazyView";

const AppShell = lazyView(
  () => import("./components/AppShell"),
  <RouteFallback />,
);
const AdminAuditPage = lazyView(() => import("./pages/AdminAuditPage"));
const AdminSettingsPage = lazyView(() => import("./pages/AdminSettingsPage"));
const AdminUsersPage = lazyView(() => import("./pages/AdminUsersPage"));
const AuthPage = lazyView(() => import("./pages/AuthPage"), <RouteFallback />);
const FeedbackPage = lazyView(
  () => import("./pages/FeedbackPage"),
  <RouteFallback />,
);
const LotteryPage = lazyView(
  () => import("./pages/LotteryPage"),
  <RouteFallback />,
);
const MapCenter = lazyView(() => import("./pages/MapCenter"));
const MapWorkspace = lazyView(() => import("./pages/MapWorkspace"));
const ProfilePage = lazyView(() => import("./pages/ProfilePage"));

const routeTitles = [
  [/^\/login$/, "后台登录 · 风起游戏"],
  [/^\/maps$/, "项目中心 · 风起游戏"],
  [/^\/maps\/\d+/, "项目工作台 · 风起游戏"],
  [/^\/profile$/, "个人中心 · 风起游戏"],
  [/^\/admin\/users$/, "账号与权限 · 风起游戏"],
  [/^\/admin\/audit$/, "审计日志 · 风起游戏"],
  [/^\/admin\/settings$/, "系统设置 · 风起游戏"],
  [/^\/lottery\//, "群抽活动 · 风起游戏"],
  [/^\/feedback\//, "反馈问卷 · 风起游戏"],
];

function RouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title =
      routeTitles.find(([pattern]) => pattern.test(pathname))?.[1] ||
      "风起游戏";
  }, [pathname]);
  return null;
}

function RouteFallback() {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <img src="/assets/fengqi-mark.svg" alt="" />
      <span>正在打开工作区…</span>
    </div>
  );
}

function Protected({ children }) {
  const location = useLocation();
  const { mapId } = useParams();
  const { user, loading } = useAuth();
  const { pathname } = location;
  useEffect(() => {
    // 根地址先确定登录状态，公开页面不进入这里。
    if (!user && (!loading || pathname === "/")) return;
    AppShell.preload();
    if (mapId) MapWorkspace.preload();
    else if (pathname === "/" || /^\/maps\/?$/.test(pathname))
      MapCenter.preload();
  }, [loading, user, pathname, mapId]);
  if (loading)
    return (
      <div className="boot-screen">
        <img src="/assets/fengqi-mark.svg" alt="" />
        <span>正在验证安全会话…</span>
      </div>
    );
  return user ? (
    children
  ) : (
    <Navigate
      to="/login"
      replace
      state={{ from: location.pathname + location.search + location.hash }}
    />
  );
}

function AdminOnly({ children }) {
  const { isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to="/maps" replace />;
}

export default function App() {
  return (
    <>
      <RouteTitle />
      <Routes>
        <Route
          path="/"
          element={
            <Protected>
              <Navigate to="/maps" replace />
            </Protected>
          }
        />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/lottery/:token" element={<LotteryPage />} />
        <Route path="/feedback/:token" element={<FeedbackPage />} />
        <Route
          element={
            <Protected>
              <AppShell />
            </Protected>
          }
        >
          <Route path="/maps" element={<MapCenter />} />
          <Route path="/maps/:mapId" element={<MapWorkspace />} />
          <Route path="/maps/:mapId/:section" element={<MapWorkspace />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route
            path="/admin/users"
            element={
              <AdminOnly>
                <AdminUsersPage />
              </AdminOnly>
            }
          />
          <Route
            path="/admin/audit"
            element={
              <AdminOnly>
                <AdminAuditPage />
              </AdminOnly>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <AdminOnly>
                <AdminSettingsPage />
              </AdminOnly>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
