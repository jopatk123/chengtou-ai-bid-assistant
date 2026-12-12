import type { StepStatus, TemplateSummary } from "@chengtou/contracts";
import { FileUp } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Notice } from "../../../../components/Notice";
import { isDemoMode } from "../../../../queries/dataSource";
import { queryClient } from "../../../../queries/projects";
import { Metric, StepFrame } from "../StepFrame";
import { Info } from "lucide-react";

type TemplateStepProps = {
  projectId: string;
  status: StepStatus;
  template: TemplateSummary | null | undefined;
};

/**
 * 投标模版步骤（功能需求 §4.3 第 4 步）。
 *
 * 当前开放：导入 DOCX 底稿、按标题切出章节范围、查看章节与目录的对应关系。
 * 字段扫描与分类随后续工作包开放，界面这里只说明，不放走不通的按钮。
 */
export function TemplateStep({
  projectId,
  status,
  template,
}: TemplateStepProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function importDraft() {
    setBusy(true);
    setError("");
    try {
      const result = await window.projects.importTemplateDraft(projectId);
      if (result.status === "invalid") setError(result.message);
      if (result.status === "imported")
        await queryClient.invalidateQueries({
          queryKey: ["workbench", projectId],
        });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "导入底稿失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  const action = (
    <Button
      icon={FileUp}
      disabled={busy}
      unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
      onClick={importDraft}
    >
      {template ? "重新导入底稿" : "导入商务底稿"}
    </Button>
  );

  if (!template) {
    return (
      <StepFrame
        step="template"
        status={status}
        description="导入招标方给的商务底稿，建立章节范围，再扫描并分类字段。"
        actions={action}
      >
        <div className="p-5">
          {error && (
            <div role="alert" className="mb-4">
              {error}
            </div>
          )}
          <EmptyState
            icon={FileUp}
            title="还没有投标模版"
            description="完整投标需要一份商务底稿（招标文件里的投标文件格式，或已填好的 Word 底稿）。导入后按标题切出章节范围，字段清单随后生成。"
            className="py-16"
          />
        </div>
      </StepFrame>
    );
  }

  const covered = template.chapters.filter((chapter) => chapter.inOutline);
  return (
    <StepFrame
      step="template"
      status={status}
      description={`底稿第 ${template.version} 版，共 ${template.blockCount} 个块、${template.chapters.length} 个章节。`}
      summary={
        <>
          <Metric label="版本" value={`v${template.version}`} />
          <Metric label="章节" value={template.chapters.length} />
          <Metric
            label="已归入目录"
            value={`${covered.length}/${template.chapters.length}`}
            tone={
              covered.length === template.chapters.length
                ? "normal"
                : "attention"
            }
          />
          <Metric label="字段" value={template.fields.length} />
        </>
      }
      actions={action}
    >
      <div className="space-y-4 p-5">
        {error && (
          <div role="alert" className="mb-4">
            {error}
          </div>
        )}
        <Notice tone="info" icon={Info}>
          字段扫描与分类尚未开放：这里先确认底稿能被切成章节，并与目录对上。
        </Notice>
        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-subtle text-xs text-fg-muted">
              <tr className="h-8 border-b border-line text-left">
                <th className="px-4 font-medium">章节</th>
                <th className="w-28 px-2 font-medium">目录归属</th>
                <th className="w-32 px-2 font-medium">块范围</th>
                <th className="w-20 px-4 text-right font-medium">字段</th>
              </tr>
            </thead>
            <tbody>
              {template.chapters.map((chapter) => (
                <tr
                  key={chapter.id}
                  className="h-9 border-b border-line last:border-b-0"
                >
                  <td className="px-4">
                    <span className="block truncate text-fg">
                      {chapter.title}
                    </span>
                  </td>
                  <td className="px-2">
                    {chapter.inOutline ? (
                      <Badge outline>已对上目录</Badge>
                    ) : (
                      <span className="text-xs text-fg-subtle">目录里没有</span>
                    )}
                  </td>
                  <td className="px-2 text-xs text-fg-subtle tabular-nums">
                    {chapter.startBlock}–{chapter.endBlock}
                  </td>
                  <td className="px-4 text-right text-xs text-fg-subtle tabular-nums">
                    {chapter.fieldCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </StepFrame>
  );
}
