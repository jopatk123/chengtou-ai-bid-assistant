import type {
  StepStatus,
  TemplateField,
  TemplateSummary,
} from "@chengtou/contracts";
import { FileUp, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { isDemoMode } from "../../../../queries/dataSource";
import { queryClient } from "../../../../queries/projects";
import { Metric, StepFrame } from "../StepFrame";
import { TemplateClassifyPanel } from "./TemplateClassifyPanel";

type TemplateStepProps = {
  projectId: string;
  status: StepStatus;
  template: TemplateSummary | null | undefined;
};

/**
 * 投标模版步骤（功能需求 §4.3 第 4 步）。
 *
 * 当前开放：导入 DOCX 底稿、按标题切出章节范围、查看章节与目录的对应关系、
 * 本地规则扫出字段候选、AI 判定字段填法。字段编辑与回填随后续工作包开放。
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
      await queryClient.invalidateQueries({
        queryKey: ["workbench", projectId],
      });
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

  async function refreshWorkbench() {
    await queryClient.invalidateQueries({ queryKey: ["workbench", projectId] });
  }

  const action = (
    <>
      {template && (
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
        <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-subtle px-4 py-2">
          <p className="text-xs text-fg-subtle">
            字段候选按本地规则生成（标签冒号后留空、表格空单元格、勾选项）；AI
            分类只判定填法与必填，人来核对。字段合并拆分与回填尚未开放。
          </p>
          <TemplateClassifyPanel
            projectId={projectId}
            demo={isDemoMode}
            onApplied={refreshWorkbench}
          />
        </div>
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

        <div className="overflow-hidden rounded-md border border-line bg-surface">
          <div className="flex h-9 items-center justify-between border-b border-line bg-subtle px-4">
            <span className="text-xs font-medium text-fg-muted">
              字段候选 {template.fields.length}
            </span>
            <span className="text-2xs text-fg-subtle">
              由 AI 分类，人工核对
            </span>
          </div>
          {template.fields.length === 0 ? (
            <p className="px-4 py-6 text-sm text-fg-subtle">
              底稿里没有认出待填字段。换一份含「标签：」空位或表格空单元格的底稿，或稍后由
              AI 分类补充。
            </p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead className="text-xs text-fg-muted">
                <tr className="h-8 border-b border-line text-left">
                  <th className="px-4 font-medium">字段</th>
                  <th className="w-20 px-2 font-medium">类型</th>
                  <th className="w-20 px-2 font-medium">谁填</th>
                  <th className="w-16 px-2 font-medium">必填</th>
                  <th className="px-2 font-medium">原句 / 填写说明</th>
                </tr>
              </thead>
              <tbody>
                {template.fields.map((field) => (
                  <FieldRow key={field.id} field={field} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </StepFrame>
  );
}

const KIND_LABEL: Record<TemplateField["kind"], string> = {
  text: "文本",
  checkbox: "勾选",
  select: "选择",
  attachment: "附件",
  table: "表格",
};

const FILL_LABEL: Record<TemplateField["fillBy"], string> = {
  ai: "AI 候选",
  manual: "人工",
  rule: "规则",
};

function FieldRow({ field }: { field: TemplateField }) {
  return (
    <tr className="h-9 border-b border-line last:border-b-0">
      <td className="px-4">
        <span className="flex items-center gap-2">
          <span className="truncate text-fg">{field.name}</span>
          {field.signature && <Badge outline>签章位</Badge>}
        </span>
      </td>
      <td className="px-2 text-xs text-fg-subtle">{KIND_LABEL[field.kind]}</td>
      <td className="px-2 text-xs text-fg-subtle">
        {FILL_LABEL[field.fillBy]}
      </td>
      <td className="px-2 text-xs text-fg-subtle">
        {field.required ? "是" : "否"}
      </td>
      <td className="max-w-0 truncate px-2 text-xs text-fg-subtle">
        {field.instruction ?? field.context}
      </td>
    </tr>
  );
}
