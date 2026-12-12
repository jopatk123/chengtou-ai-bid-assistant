import {
  STEP_LABELS,
  WORK_MODES,
  type ModeSwitchImpact,
  type WorkMode,
} from "@chengtou/contracts";
import { MODE_LABEL } from "../shared/labels";
import { useEffect, useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Notice } from "../../components/Notice";
import { queryClient } from "../../queries/projects";
import { cn } from "../../lib/cn";
import { AlertTriangle } from "lucide-react";

const MODE_DESCRIPTION: Record<WorkMode, string> = {
  full: "按招标文件规定格式整本编制，合并技术与商务章节导出",
  technical: "只编制技术方案，导出时套用样式模板",
  business: "只处理报价、资信和商务响应",
};

type ModeSwitchDialogProps = {
  projectId: string;
  current: WorkMode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * 模式切换（功能需求 §4.2）：先展示影响，再由用户确认。
 * 影响说明来自主进程的只读预览；有未结束任务时主进程会拒绝切换。
 */
export function ModeSwitchDialog({
  projectId,
  current,
  open,
  onOpenChange,
}: ModeSwitchDialogProps) {
  const [target, setTarget] = useState<WorkMode | null>(null);
  const [impact, setImpact] = useState<ModeSwitchImpact | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) return;
    setTarget(null);
    setImpact(null);
    setError("");
    setSaving(false);
  }, [open]);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setImpact(null);
    setError("");
    window.projects
      .previewModeSwitch(projectId, target)
      .then((value) => {
        if (!cancelled) setImpact(value);
      })
      .catch(() => {
        if (!cancelled) setError("无法读取切换影响，请重试。");
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, target]);

  async function confirm() {
    if (!target) return;
    setSaving(true);
    setError("");
    try {
      await window.projects.switchMode(projectId, target);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await queryClient.invalidateQueries({
        queryKey: ["workbench", projectId],
      });
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "切换失败，请重试。");
      setSaving(false);
    }
  }

  const blocked = (impact?.activeTasks ?? 0) > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!saving) onOpenChange(value);
      }}
      title="切换工作模式"
      description="切换不删除已有数据；离开模式的步骤状态保留，切回后恢复。"
      footer={
        <>
          <Button disabled={saving} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={saving || !target || blocked || !!error}
            onClick={confirm}
          >
            确认切换
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <div role="alert">{error}</div>}
        <div role="radiogroup" aria-label="目标模式" className="grid gap-2">
          {WORK_MODES.filter((mode) => mode !== current).map((mode) => {
            const selected = target === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTarget(mode)}
                className={cn(
                  "flex items-start gap-3 rounded-md border px-3 py-2.5 text-left transition-colors",
                  selected
                    ? "border-accent bg-accent-soft"
                    : "border-line-strong hover:bg-subtle",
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
                    {MODE_LABEL[mode]}
                  </span>
                  <span className="block text-xs text-fg-subtle">
                    {MODE_DESCRIPTION[mode]}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {impact && (
          <div className="space-y-2 rounded-md border border-line bg-subtle px-3 py-2.5 text-sm text-fg">
            {impact.addedSteps.length > 0 && (
              <p>
                新增步骤：
                {impact.addedSteps.map((step) => STEP_LABELS[step]).join("、")}
                （从「未开始」开始）
              </p>
            )}
            {impact.hiddenSteps.length > 0 && (
              <p>
                隐藏步骤：
                {impact.hiddenSteps.map((step) => STEP_LABELS[step]).join("、")}
                （状态保留，切回后恢复）
              </p>
            )}
            {impact.disablesExpansion && (
              <p>该模式不写技术正文，扩写开关停用；原方案切片保留。</p>
            )}
            {blocked && (
              <Notice tone="stale" icon={AlertTriangle}>
                还有 {impact.activeTasks}{" "}
                个任务未结束，请先在任务中心暂停或等待完成后再切换。
              </Notice>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
