import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import CompanyLayout from "../components/CompanyLayout";
import { Button, Field, InlineAlert, useToast } from "../components/ui";

export default function AuthPage() {
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [remember, setRemember] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const target = location.state?.from;
  const nextPath =
    typeof target === "string" &&
    /^\/(?:maps|profile|admin)(?:[/?#]|$)/.test(target)
      ? target
      : "/maps";

  useEffect(() => {
    if (user) navigate(nextPath, { replace: true });
  }, [user, navigate, nextPath]);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await login({ username, password, remember });
      toast("登录成功");
    } catch (error) {
      setError(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <CompanyLayout login>
      <form className="auth-form" onSubmit={submit}>
        <div className="auth-heading">
          <h1>登录工作台</h1>
          <p>请使用公司分配的账号登录。</p>
        </div>
        <Field label="用户名">
          <div className="input-with-icon">
            <UserRound size={16} />
            <input
              aria-label="用户名"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setError("");
              }}
              autoComplete="username"
              placeholder="请输入用户名"
              required
            />
          </div>
        </Field>
        <Field label="密码">
          <div className="input-with-icon">
            <LockKeyhole size={16} />
            <input
              aria-label="密码"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError("");
              }}
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              placeholder="请输入密码"
              required
            />
            <button
              type="button"
              onClick={() => setVisible((value) => !value)}
              aria-label={visible ? "隐藏密码" : "显示密码"}
              aria-pressed={visible}
            >
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </Field>
        <label className="remember-check">
          <button
            type="button"
            className={remember ? "checked" : ""}
            onClick={() => setRemember((value) => !value)}
            role="checkbox"
            aria-checked={remember}
            aria-label="在此设备保持登录"
          >
            {remember && <Check size={13} />}
          </button>
          在此设备保持登录
        </label>
        {error && (
          <InlineAlert tone="danger" title="无法登录" description={error} />
        )}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="auth-submit"
          disabled={loading}
        >
          {loading ? "正在验证…" : "进入后台"}{" "}
          {!loading && <ArrowRight size={16} />}
        </Button>
        <p className="auth-notice">账号或密码有问题，请联系系统管理员。</p>
      </form>
    </CompanyLayout>
  );
}
