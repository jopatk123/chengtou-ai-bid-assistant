import { BookMarked, ListChecks, Settings } from "lucide-react";
import { GalleryPage } from "../features/gallery/GalleryPage";
import { ProjectListPage } from "../features/projects/ProjectListPage";
import { ComingSoonPage } from "../features/shared/ComingSoonPage";
import { WorkbenchPage } from "../features/workbench/WorkbenchPage";
import { useNavigation } from "../stores/navigation";
import { galleryEnabled } from "./nav";

export function RouteView() {
  const route = useNavigation((state) => state.route);
  switch (route.name) {
    case "projects":
      return <ProjectListPage />;
    case "workbench":
      return (
        <WorkbenchPage
          key={route.projectId}
          projectId={route.projectId}
          step={route.step}
        />
      );
    case "library":
      return (
        <ComingSoonPage
          icon={BookMarked}
          title="资料库"
          description="维护企业资信（证书、员工、业绩、证件图片）、知识库和 Word 样式模板，供各项目引用。"
          milestone="M1-08"
        />
      );
    case "tasks":
      return (
        <ComingSoonPage
          icon={ListChecks}
          title="任务中心"
          description="查看全部后台任务的进度、日志和 AI 调用记录，可暂停、继续、取消和重试。"
          milestone="M1-09-05"
        />
      );
    case "settings":
      return (
        <ComingSoonPage
          icon={Settings}
          title="设置"
          description="配置文本与图像模型、连接测试、并发与超时、生成默认值和解析方式。"
          milestone="M1-09-09"
        />
      );
    case "gallery":
      return galleryEnabled ? <GalleryPage /> : <ProjectListPage />;
  }
}
