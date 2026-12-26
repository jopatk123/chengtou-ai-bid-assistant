import { useIsMutating, useQuery } from "@tanstack/react-query";
import { applicabilityEvidence } from "./applicability";
import type { SourceFile } from "../../../../queries/viewModels";
import type {
  StepStatus,
  TemplateSummary,
  TemplateSourceChoice,
  ImportTemplateResult,
  TenderKind,
} from "@chengtou/contracts";
import { FileUp, RefreshCw, Scissors } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Menu, MenuItem } from "../../../../components/Menu";
import { isDemoMode } from "../../../../queries/dataSource";
import { templateClassifyOptions } from "../../../../queries/templateClassify";
import { queryClient } from "../../../../queries/projects";
import { Metric, StepFrame } from "../StepFrame";
import { TemplateClassifyPanel } from "./TemplateClassifyPanel";
import { TemplateFieldEditor } from "./TemplateFieldEditor";

type Props = {
  sources: SourceFile[];
  projectId: string;
  status: StepStatus;
  template?: TemplateSummary | null;
  tenderKind?: TenderKind;
  onNext: () => void;
  onWriting: () => void;
};
export function TemplateStep({
  sources,
  projectId,
  status,
  template,
  tenderKind = "service",
  onNext,
  onWriting,
}: Props) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<TemplateSourceChoice[]>([]);
  const [canLocate, setCanLocate] = useState(false);
  const attempted = useRef(false);
  const confirmed = template?.status === "confirmed";
  const classification = templateClassifyOptions(projectId);
  const pending = useIsMutating({ mutationKey: classification.queryKey });
  const latest = useQuery({ ...classification, enabled: false }).data?.latest;
  const classifying = pending > 0 || latest?.status === "running";
  async function refreshWorkbench() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["workbench", projectId] }),
      queryClient.invalidateQueries({
        queryKey: templateClassifyOptions(projectId).queryKey,
      }),
    ]);
  }
  async function prepare(
    call: () => Promise<ImportTemplateResult | TemplateSummary>,
  ) {
    setBusy(true);
    setError("");
    try {
      const result = await call();
      if (result.status === "invalid") {
        setError(result.message);
        setNotice("");
        setCanLocate(Boolean(result.canLocate));
      } else if (result.status === "choose") setChoices(result.choices);
      else if (result.status !== "cancelled") {
        setChoices([]);
        setNotice(result.status === "imported" ? (result.notice ?? "") : "");
        await refreshWorkbench();
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "准备模板失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  function extract(sourceId?: string, startBlock?: number) {
    return prepare(() =>
      window.projects.extractTemplateFromTender(projectId, {
        automatic: !template,
        sourceId,
        startBlock,
      }),
    );
  }
  useEffect(() => {
    if (template || attempted.current || isDemoMode) return;
    attempted.current = true;
    void extract();
  }, [projectId, template]);
  const locate = () =>
    prepare(async () => {
      const settings = await window.settings.readTextModel();
      if (settings.status !== "ready")
        return {
          status: "invalid",
          message: "请先在设置中配置文本模型，或直接导入独立底稿。",
        };
      return window.projects.extractTemplateFromTender(projectId, {
        automatic: true,
        locateRevision: settings.revision,
      });
    });
  const load = () =>
    prepare(() => window.projects.importTemplateDraft(projectId));
  const actions = template ? (
    <Menu
      trigger={
        <Button disabled={busy || classifying || isDemoMode}>更多操作</Button>
      }
    >
      {!confirmed && (
        <MenuItem
          icon={RefreshCw}
          onSelect={() =>
            void prepare(() => window.projects.scanTemplateFields(projectId))
          }
        >
          重新扫描字段
        </MenuItem>
      )}
      <MenuItem icon={Scissors} onSelect={() => void extract()}>
        从招标原件抽章
      </MenuItem>
      <MenuItem icon={FileUp} onSelect={() => void load()}>
        重新导入底稿
      </MenuItem>
    </Menu>
  ) : (
    <Button icon={FileUp} disabled={busy || isDemoMode} onClick={load}>
      导入商务底稿
    </Button>
  );
  const active = template?.fields.filter((f) => f.status !== "na") ?? [];
  return (
    <StepFrame
      step="template"
      status={status}
      actions={actions}
      description={
        !template
          ? tenderKind === "construction"
            ? "施工招标优先从 Word 格式章抽取；只有 PDF 时按福建省 2022 年版第八章生成可回填底稿，也可导入电子标平台正式 DOCX。"
            : "优先从招标 Word 原件提取格式章，也可以单独导入 DOCX。"
          : confirmed
            ? "模板已确认。下一步核对项目事实，随后在写作与回填中填写商务内容。"
            : (template.sourceKind === "tender"
                ? "已从招标原件提取格式章"
                : "已导入独立底稿") +
              "。请核对填写位置和适用范围，具体内容稍后回填。"
      }
      summary={
        template && (
          <>
            <Metric label="章节" value={template.chapters.length} />
            <Metric label="填写位置" value={active.length} />
            <Metric
              label="签章"
              value={active.filter((f) => f.signature).length}
            />
            <Metric
              label="附件"
              value={active.filter((f) => f.kind === "attachment").length}
            />
          </>
        )
      }
    >
      <div className="space-y-4 p-5">
        {notice && (
          <p role="status" className="text-sm text-fg-muted">
            {notice}
          </p>
        )}
        {busy && (
          <p role="status" className="text-sm text-fg-muted">
            正在准备模板并识别填写位置…
          </p>
        )}
        {error && (template || choices.length > 0) && (
          <div role="alert">{error}</div>
        )}
        {choices.length > 0 && (
          <section className="space-y-2 rounded-md border border-line bg-surface p-4">
            <h3 className="text-sm font-medium">
              请选择要采用的格式章，核对开头和结尾
            </h3>
            {choices.map((item) => (
              <div
                key={item.id + ":" + item.startBlock}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <div>
                  <p>
                    {item.name} · {item.title}
                  </p>
                  <p className="text-xs text-fg-subtle">
                    {item.preview} … {item.lastLine}
                  </p>
                </div>
                <Button
                  disabled={busy}
                  onClick={() => extract(item.id, item.startBlock)}
                >
                  采用此版本
                </Button>
              </div>
            ))}
            <Button size="sm" onClick={() => setChoices([])}>
              取消选择
            </Button>
          </section>
        )}
        {!template && !busy && !choices.length && (
          <EmptyState
            icon={FileUp}
            title="还没有投标模板"
            description={error || "请导入商务底稿。"}
            actions={
              <div className="flex flex-wrap justify-center gap-2">
                <Button disabled={isDemoMode} onClick={() => extract()}>
                  重新查找格式章
                </Button>
                {canLocate && (
                  <Button disabled={isDemoMode} onClick={locate}>
                    发送候选标题给 AI 定位
                  </Button>
                )}
              </div>
            }
          />
        )}
        {template && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-surface px-4 py-3">
              {confirmed ? (
                <>
                  <Button onClick={onWriting}>前往商务回填</Button>
                  <Button variant="primary" onClick={onNext}>
                    继续下一步
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-fg-muted">
                    已完成本地扫描。AI 可识别句中空位、必填项和填写条件。
                  </p>
                  <TemplateClassifyPanel
                    projectId={projectId}
                    demo={isDemoMode}
                    onApplied={refreshWorkbench}
                  />
                </>
              )}
            </div>
            <TemplateFieldEditor
              locked={classifying || busy}
              evidence={applicabilityEvidence(sources)}
              key={template.id}
              projectId={projectId}
              template={template}
              demo={isDemoMode}
              onChanged={refreshWorkbench}
            />
          </>
        )}
      </div>
    </StepFrame>
  );
}
