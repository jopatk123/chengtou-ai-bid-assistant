import { isDemoMode } from "../../queries/dataSource";
import { queryClient } from "../../queries/projects";
import { useNavigation } from "../../stores/navigation";
import { WORK_MODES, type WorkMode } from "@chengtou/contracts";
import { Info } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Field, Input } from "../../components/Input";
import { Notice } from "../../components/Notice";
import { cn } from "../../lib/cn";
import { MODE_LABEL } from "../shared/labels";

const MODE_DESCRIPTION: Record<WorkMode, string> = {
  full: "按招标文件规定格式整本编制，合并技术与商务章节导出",
  technical: "只编制技术方案，导出时套用样式模板",
  business: "只处理报价、资信和商务响应",
};

const MODE_MILESTONE: Partial<Record<WorkMode, string>> = {
  full: "M2 开放",
  business: "M2 开放",
};

type NewProjectDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function NewProjectDialog({
  open,
  onOpenChange,
}: NewProjectDialogProps) {
  const [mode, setMode] = useState<WorkMode>("technical");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigation((state) => state.navigate);
  async function chooseLocation() {
    setError("");
    try {
      const chosen = await window.projects.chooseProjectLocation();
      if (chosen) setLocation(chosen);
    } catch {
      setError("无法选择保存位置，请重试。");
    }
  }
  async function create() {
    setSaving(true);
    setError("");
    try {
      const project = await window.projects.create(
        name.trim(),
        location || undefined,
      );
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      onOpenChange(false);
      navigate({
        name: "workbench",
        projectId: project.id,
        step: project.lastStep,
      });
    } catch {
      setError("创建失败，请检查本机存储空间和项目目录的写入权限，再试一次。");
      setSaving(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!saving) onOpenChange(value);
      }}
      title="新建投标项目"
      description="程序会在保存位置创建项目文件夹和项目数据库。"
      footer={
        <>
          <Button disabled={saving} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
            disabled={saving || !name.trim()}
            onClick={create}
          >
            创建项目
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {isDemoMode && (
          <Notice tone="info" icon={Info}>
            当前为界面预览，可以填写表单，但还不能创建项目。
          </Notice>
        )}
        {error && <div role="alert">{error}</div>}
        <Field label="项目名称">
          <Input
            aria-label="项目名称"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={saving}
            placeholder="例如：福州市城区智慧路灯运维服务项目（第一标段）"
          />
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-fg">
            工作模式
          </span>
          <div role="radiogroup" aria-label="工作模式" className="grid gap-2">
            {WORK_MODES.map((value) => {
              const milestone = MODE_MILESTONE[value];
              const selected = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={Boolean(milestone)}
                  onClick={() => setMode(value)}
                  className={cn(
                    "flex items-start gap-3 rounded-md border px-3 py-2.5 text-left transition-colors",
                    selected
                      ? "border-accent bg-accent-soft"
                      : "border-line-strong hover:bg-subtle",
                    "disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                      selected ? "border-accent" : "border-line-strong",
                    )}
                  >
                    {selected && (
                      <span className="size-2 rounded-full bg-accent" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium text-fg">
                      {MODE_LABEL[value]}
                    </span>
                    <span className="block text-xs text-fg-subtle">
                      {MODE_DESCRIPTION[value]}
                    </span>
                  </span>
                  {milestone && <Badge outline>{milestone}</Badge>}
                </button>
              );
            })}
          </div>
        </div>
        <Field label="保存位置" hint="每个项目使用独立文件夹保存。">
          <div className="flex gap-2">
            <Input
              readOnly
              aria-label="保存位置"
              value={location || "应用数据目录 / projects"}
              className="text-fg-muted"
            />
            <Button
              disabled={saving}
              unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
              onClick={chooseLocation}
            >
              选择…
            </Button>
            {location && (
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => setLocation("")}
              >
                恢复默认
              </Button>
            )}
          </div>
        </Field>
      </div>
    </Dialog>
  );
}
