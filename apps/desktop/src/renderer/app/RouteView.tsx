import { Settings } from "lucide-react";
import { GalleryPage } from "../features/gallery/GalleryPage";
import { LibraryPage } from "../features/library/LibraryPage";
import { ProjectListPage } from "../features/projects/ProjectListPage";
import { ComingSoonPage } from "../features/shared/ComingSoonPage";
import { TaskCenterPage } from "../features/tasks/TaskCenterPage";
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
      return <LibraryPage />;
    case "tasks":
      return <TaskCenterPage />;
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
