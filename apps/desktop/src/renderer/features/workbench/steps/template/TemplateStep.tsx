import type { StepStatus, TemplateSummary } from "@chengtou/contracts";
import { FileUp, RefreshCw, Scissors } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { isDemoMode } from "../../../../queries/dataSource";
import { templateClassifyOptions } from "../../../../queries/templateClassify";
import { queryClient } from "../../../../queries/projects";
import { Metric, StepFrame } from "../StepFrame";
import { TemplateClassifyPanel } from "./TemplateClassifyPanel";
import { BusinessFillPanel } from "./BusinessFillPanel";
import { BusinessReviewPanel } from "./BusinessReviewPanel";
import { PricingPanel } from "./PricingPanel";
import { RuleTablesPanel } from "./RuleTablesPanel";
import { TemplateFieldEditor } from "./TemplateFieldEditor";

type TemplateStepProps = {
  projectId: string;
  status: StepStatus;
  template: TemplateSummary | null | undefined;
};

/**
 * 投标模版步骤（功能需求 §4.3 第 4 步）。
 *
 * 当前开放：导入 DOCX 底稿、按标题切出章节范围、查看章节与目录的对应关系、
 * 本地规则扫出字段候选、AI 判定字段填法、人工核对字段清单并确认。确认后开放商务回填与审核。
 */
export function TemplateStep({
  projectId,
  status,
  template,
}: TemplateStepProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function rescan() {
    setBusy(true);
    setError("");
    try {
      await window.projects.scanTemplateFields(projectId);
      await refreshWorkbench();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "扫描字段失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function importDraft() {
    setBusy(true);
    setError("");
    try {
      const result = await window.projects.importTemplateDraft(projectId);
      if (result.status === "invalid") setError(result.message);
      if (result.status === "imported") await refreshWorkbench();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "导入底稿失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function extractFromTender() {
    setBusy(true);
    setError("");
    try {
      const result = await window.projects.extractTemplateFromTender(projectId);
      if (result.status === "invalid") setError(result.message);
      if (result.status === "imported") await refreshWorkbench();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "从招标原件抽章失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function refreshWorkbench() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["workbench", projectId] }),
      queryClient.invalidateQueries({
        queryKey: templateClassifyOptions(projectId).queryKey,
      }),
    ]);
  }

  const action = (
    <>
      {template && template.status !== "confirmed" && (
        <Button
          icon={RefreshCw}
          disabled={busy}
          unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
          onClick={rescan}
        >
          重新扫描字段
        </Button>
      )}
      <Button
        icon={Scissors}
        disabled={busy}
        unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
        onClick={extractFromTender}
      >
        从招标原件抽章
      </Button>
      <Button
        icon={FileUp}
        disabled={busy}
        unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
        onClick={importDraft}
      >
        {template ? "重新导入底稿" : "导入商务底稿"}
      </Button>
    </>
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
            description="完整投标需要一份商务底稿。可从已导入的招标 Word 原件抽出「投标文件格式」章，也可直接导入独立底稿；随后按标题切章并生成字段清单。"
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
        <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-subtle px-4 py-2">
          <p className="text-xs text-fg-subtle">
            字段候选按本地规则生成（标签冒号后留空、表格空单元格、勾选项）；AI
            分类只判定填法与必填，人在清单里核对、合并拆分并确认；确认后由权威数据与
            AI 给出字段候选值，人工只在审核清单里兜底。
          </p>
          {template.status !== "confirmed" && (
            <TemplateClassifyPanel
              projectId={projectId}
              demo={isDemoMode}
              onApplied={refreshWorkbench}
            />
          )}
        </div>
        <TemplateFieldEditor
          key={template.id}
          projectId={projectId}
          template={template}
          demo={isDemoMode}
          onChanged={refreshWorkbench}
        />
        {template.status === "confirmed" && (
          <>
            <BusinessFillPanel
              projectId={projectId}
              demo={isDemoMode}
              onChanged={refreshWorkbench}
            />
            <BusinessReviewPanel
              projectId={projectId}
              demo={isDemoMode}
              onChanged={refreshWorkbench}
            />
            <PricingPanel
              projectId={projectId}
              demo={isDemoMode}
              onChanged={refreshWorkbench}
            />
            <RuleTablesPanel
              projectId={projectId}
              demo={isDemoMode}
              onChanged={refreshWorkbench}
            />
          </>
        )}
      </div>
    </StepFrame>
  );
}
