import {
  ArrowLeft,
  CheckCircle2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Repeat,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button, IconButton } from "../../components/Button";
import { isDemoMode } from "../../queries/dataSource";
import { formatTime } from "../../lib/format";
import type { ProjectSummary } from "../../queries/viewModels";
import { useNavigation } from "../../stores/navigation";
import { MODE_LABEL } from "../shared/labels";
import { ModeSwitchDialog } from "./ModeSwitchDialog";

export type PaneToggles = {
  left: boolean;
  right: boolean;
  bottom: boolean;
  toggle: (pane: "left" | "right" | "bottom") => void;
};

type ProjectHeaderProps = {
  project: ProjectSummary;
  savedAt: string;
  panes: PaneToggles;
};

export function ProjectHeader({ project, savedAt, panes }: ProjectHeaderProps) {
  const navigate = useNavigation((state) => state.navigate);
  const [switching, setSwitching] = useState(false);
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-subtle px-3">
      <IconButton
        icon={ArrowLeft}
        label="返回项目列表"
        onClick={() => navigate({ name: "projects" })}
      />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="truncate text-md font-semibold text-fg">
            {project.name}
          </h1>
          <Badge tone="accent">{MODE_LABEL[project.mode]}</Badge>
        </div>
        <div className="truncate text-2xs text-fg-subtle">
          <span className="font-mono">{project.tenderNo}</span>
          {project.tenderNo && project.purchaser && (
            <span className="mx-1.5">·</span>
          )}
          {project.purchaser}
        </div>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <span className="flex items-center gap-1 text-xs text-fg-subtle">
          <CheckCircle2 className="size-3.5 text-done-fg" />
          已保存 {formatTime(savedAt)}
        </span>
        <Button
          size="sm"
          icon={Repeat}
          unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
          onClick={() => setSwitching(true)}
        >
          切换模式
        </Button>
        <ModeSwitchDialog
          projectId={project.id}
          current={project.mode}
          open={switching}
          onOpenChange={setSwitching}
        />
        <div className="h-5 w-px bg-line" />
        <div className="flex items-center">
          <IconButton
            icon={PanelLeft}
            label={panes.left ? "收起目录" : "展开目录"}
            active={panes.left}
            onClick={() => panes.toggle("left")}
          />
          <IconButton
            icon={PanelBottom}
            label={panes.bottom ? "收起底部面板" : "展开底部面板"}
            active={panes.bottom}
            onClick={() => panes.toggle("bottom")}
          />
          <IconButton
            icon={PanelRight}
            label={panes.right ? "收起参考区" : "展开参考区"}
            active={panes.right}
            onClick={() => panes.toggle("right")}
          />
        </div>
      </div>
    </div>
  );
}
