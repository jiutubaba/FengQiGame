import {
  ArrowRight,
  ChartNoAxesCombined,
  Users,
  SlidersHorizontal,
} from "lucide-react";
import { Link } from "react-router";
import CompanyLayout from "../components/CompanyLayout";

const features = [
  [ChartNoAxesCombined, "项目数据", "查看在线人数、活跃趋势和留存情况"],
  [Users, "玩家运营", "处理反馈、发放礼包、维护排行榜"],
  [SlidersHorizontal, "项目管理", "调整项目配置，管理成员的操作权限"],
];

export default function PublicHome() {
  return (
    <CompanyLayout>
      <section className="company-intro">
        <div className="company-title">
          <h1>游戏运营工作台</h1>
          <p>使用公司账号访问已授权的项目。</p>
          <Link className="btn btn-primary" to="/maps">
            进入工作台 <ArrowRight size={16} />
          </Link>
        </div>
        <ul aria-label="工作台功能">
          {features.map(([Icon, title, copy]) => (
            <li key={title}>
              <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
              <div>
                <h2>{title}</h2>
                <p>{copy}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </CompanyLayout>
  );
}
