import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";

export default function CompanyLayout({ login = false, children }) {
  return (
    <div className="company-page">
      <header className="company-header">
        <Link to="/" className="company-logo" aria-label="风起游戏首页">
          <img
            src="/assets/fengqi-mark.svg?v=attio"
            alt=""
            width={33}
            height={33}
          />
          风起游戏
        </Link>
        {login ? (
          <Link to="/" className="auth-back">
            <ArrowLeft size={15} />
            返回首页
          </Link>
        ) : (
          <span>湖北风起文化有限公司</span>
        )}
      </header>
      <main className="company-body">{children}</main>
      <footer className="company-footer">
        <span>© {new Date().getFullYear()} 湖北风起文化有限公司</span>
        <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
          鄂ICP备2024058688号-2
        </a>
      </footer>
    </div>
  );
}
