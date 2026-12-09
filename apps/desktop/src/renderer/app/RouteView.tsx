import { GalleryPage } from "../features/gallery/GalleryPage";
import { LibraryPage } from "../features/library/LibraryPage";
import { ProjectListPage } from "../features/projects/ProjectListPage";
import { SettingsPage } from "../features/settings/SettingsPage";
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
      return <SettingsPage />;
    case "gallery":
      return galleryEnabled ? <GalleryPage /> : <ProjectListPage />;
  }
}
