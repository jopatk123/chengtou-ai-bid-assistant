import { GalleryPage } from "../features/gallery/GalleryPage";
import { LibraryPage } from "../features/library/LibraryPage";
import { ProjectListPage } from "../features/projects/ProjectListPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { TaskCenterPage } from "../features/tasks/TaskCenterPage";
import { WorkbenchPage } from "../features/workbench/WorkbenchPage";
import { useNavigation } from "../stores/navigation";
import { galleryEnabled } from "./nav";
import { RouteErrorBoundary } from "./RouteErrorBoundary";
import type { Route } from "./routes";

export function RouteView() {
  const route = useNavigation((state) => state.route);
  const key =
    route.name === "workbench" ? `workbench/${route.projectId}` : route.name;
  return (
    <RouteErrorBoundary key={key}>
      <RoutePage route={route} />
    </RouteErrorBoundary>
  );
}

function RoutePage({ route }: { route: Route }) {
  switch (route.name) {
    case "projects":
      return <ProjectListPage />;
    case "workbench":
      return <WorkbenchPage projectId={route.projectId} step={route.step} />;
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
