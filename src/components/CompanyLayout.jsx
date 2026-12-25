export default function CompanyLayout({ children }) {
  return (
    <div className="company-page">
      <header className="company-header">
        <div className="company-logo">
          <img
            src="/assets/fengqi-mark.svg?v=attio"
            alt=""
            width={33}
            height={33}
          />
          风起游戏
        </div>
        <span>湖北风起文化有限公司</span>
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
