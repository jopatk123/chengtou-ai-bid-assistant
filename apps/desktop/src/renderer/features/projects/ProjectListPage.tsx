import { resolveStepForMode } from "@chengtou/contracts";
import { FolderOpen, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { SearchInput } from "../../components/Input";
import { Logo } from "../../components/Logo";
import { Segmented } from "../../components/Tabs";
import { isDemoMode } from "../../queries/dataSource";
import { queryClient, useProjects } from "../../queries/projects";
import type { ProjectSummary } from "../../queries/viewModels";
import { useNavigation } from "../../stores/navigation";
import { NOT_AVAILABLE } from "../shared/labels";
import { PageHeader } from "../shared/PageHeader";
import { CopyProjectDialog } from "./CopyProjectDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { OpenFolderConflictDialog } from "./OpenFolderConflictDialog";
import { RemoveProjectDialog } from "./RemoveProjectDialog";
import { RenameProjectDialog } from "./RenameProjectDialog";
import { ProjectStats } from "./ProjectStats";
import { ProjectTable } from "./ProjectTable";

type Filter = "active" | "archived" | "all";

const FILTERS = [
  { value: "active", label: "进行中" },
  { value: "archived", label: "已归档" },
  { value: "all", label: "全部" },
] as const;

function matches(project: ProjectSummary, filter: Filter, keyword: string) {
  if (filter === "active" && project.archived) return false;
  if (filter === "archived" && !project.archived) return false;
  if (!keyword) return true;
  return [project.name, project.tenderNo, project.purchaser].some((text) =>
    text.includes(keyword),
  );
}

export function ProjectListPage() {
  const { data: projects = [], isPending, isError, refetch } = useProjects();
  const [filter, setFilter] = useState<Filter>("active");
  const [keyword, setKeyword] = useState("");
  const [creating, setCreating] = useState(false);
  const [opening, setOpening] = useState(false);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [copying, setCopying] = useState<ProjectSummary | null>(null);
  const [removing, setRemoving] = useState<ProjectSummary | null>(null);
  const [conflict, setConflict] = useState<{
    folder: string;
    name: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const navigate = useNavigation((state) => state.navigate);

  const visible = useMemo(
    () =>
      projects.filter((project) => matches(project, filter, keyword.trim())),
    [projects, filter, keyword],
  );
  const activeCount = projects.filter((project) => !project.archived).length;

  async function openFolder() {
    setOpening(true);
    setMessage("");
    try {
      const result = await window.projects.openProjectFolder();
      if (!result) return;
      if (result.kind === "conflict") {
        setConflict({ folder: result.folder, name: result.name });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      navigate({
        name: "workbench",
        projectId: result.project.id,
        step: resolveStepForMode(
          result.project.mode,
          undefined,
          result.project.lastStep,
        ),
      });
    } catch {
      setMessage("无法打开所选文件夹，请确认其中有本程序创建的项目。");
    } finally {
      setOpening(false);
    }
  }

  async function archive(project: ProjectSummary) {
    setMessage("");
    try {
      await window.projects.archive(project.id, !project.archived);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch {
      setMessage("归档状态未保存，请确认项目文件夹仍在原处后重试。");
    }
  }

  const newProject = (
    <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
      新建项目
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        leading={
          <>
            <Logo variant="horizontal" className="h-10 w-auto" />
            <div className="h-9 w-px bg-line" />
          </>
        }
        title="投标项目"
        description={
          projects.length
            ? `共 ${projects.length} 个项目，${activeCount} 个进行中`
            : "在本机管理投标项目，每个项目对应一个独立文件夹"
        }
        actions={
          <>
            <Button
              icon={FolderOpen}
              disabled={opening}
              unavailable={isDemoMode ? NOT_AVAILABLE : undefined}
              onClick={() => void openFolder()}
            >
              打开项目文件夹
            </Button>
            {newProject}
          </>
        }
      />
      {message && (
        <p role="alert" className="px-6 pt-3 text-sm text-failed-fg">
          {message}
        </p>
      )}

      {isError ? (
        <EmptyState
          title="无法读取项目列表"
          actions={<Button onClick={() => void refetch()}>重试</Button>}
        />
      ) : !isPending && projects.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            illustration={
              <Logo
                variant="vertical"
                className="mb-6 h-28 w-auto opacity-90"
              />
            }
            title="还没有投标项目"
            description="新建项目并导入招标文件后，助手会按「导入 → 解析 → 目录 → 事实 → 写作 → 导出」逐步完成标书。"
            actions={newProject}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-6 py-5">
          <ProjectStats projects={projects} />
          <div className="mb-3 flex items-center gap-3">
            <Segmented
              label="项目筛选"
              value={filter}
              options={FILTERS}
              onChange={setFilter}
            />
            <SearchInput
              className="w-72"
              placeholder="搜索项目名称、招标编号或采购人"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </div>
          <ProjectTable
            projects={visible}
            onRename={setRenaming}
            onCopy={setCopying}
            onArchive={archive}
            onRemove={setRemoving}
          />
        </div>
      )}

      {creating && <NewProjectDialog open onOpenChange={setCreating} />}
      {renaming && (
        <RenameProjectDialog
          project={renaming}
          onOpenChange={(open) => {
            if (!open) setRenaming(null);
          }}
          onRenamed={async () => {
            await queryClient.invalidateQueries({ queryKey: ["projects"] });
            setRenaming(null);
          }}
        />
      )}
      {copying && (
        <CopyProjectDialog
          project={copying}
          onOpenChange={(open) => {
            if (!open) setCopying(null);
          }}
          onCopied={async () => {
            await queryClient.invalidateQueries({ queryKey: ["projects"] });
            setCopying(null);
          }}
        />
      )}
      {conflict && (
        <OpenFolderConflictDialog
          folder={conflict.folder}
          name={conflict.name}
          onOpenChange={(open) => {
            if (!open) setConflict(null);
          }}
          onOpened={async (project) => {
            await queryClient.invalidateQueries({ queryKey: ["projects"] });
            setConflict(null);
            navigate({
              name: "workbench",
              projectId: project.id,
              step: resolveStepForMode(
                project.mode,
                undefined,
                project.lastStep,
              ),
            });
          }}
        />
      )}
      {removing && (
        <RemoveProjectDialog
          project={removing}
          onOpenChange={(open) => {
            if (!open) setRemoving(null);
          }}
          onRemoved={async () => {
            await queryClient.invalidateQueries({ queryKey: ["projects"] });
            setRemoving(null);
          }}
        />
      )}
    </div>
  );
}
