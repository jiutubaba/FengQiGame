import { Boxes, Layers3, Folder } from "lucide-react";

// 标识只取决于平台，所有项目共用，避免加载项目封面。
const symbols = { kk: Layers3, oasis_qiyuan: Boxes };
export default function ProjectMark({ platform }) {
  const Icon = symbols[platform] || Folder;
  return (
    <span className="project-mark" aria-hidden="true">
      <Icon size={21} strokeWidth={1.8} />
    </span>
  );
}
