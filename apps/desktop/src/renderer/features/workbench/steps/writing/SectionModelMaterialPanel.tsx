import {
  periodNoun,
  type KnowledgeSkipReason,
  type SectionModelMaterialReview,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSearch } from "lucide-react";
import { useId, useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { sectionModelMaterialKey } from "../../../../queries/sectionModelMaterial";
import { useWorkbench } from "../../../../queries/projects";
import { sectionBlockerMessage } from "../../../../queries/sectionBlockers";
import { SourceRef } from "../../SourceRef";
import { GENERATION_META } from "../../../shared/labels";
import { SectionModelRunPanel } from "./SectionModelRunPanel";

type Ready = Extract<SectionModelMaterialReview, { status: "ready" }>;

export function SectionModelMaterialPanel({
  projectId,
  chapterId,
  outlineConfirmationId,
  refreshingOutline,
  onNext,
}: {
  projectId: string;
  chapterId: string;
  outlineConfirmationId?: string;
  refreshingOutline: boolean;
  onNext?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const tenderKind = useWorkbench(projectId).data?.tenderKind ?? "service";
  const noun = periodNoun(tenderKind);
  const region = useId();
  const query = useQuery({
    queryKey: [
      ...sectionModelMaterialKey(projectId, chapterId),
      outlineConfirmationId,
    ],
    queryFn: () =>
      window.projects.readSectionModelMaterial(projectId, chapterId),
    enabled: !refreshingOutline,
  });
  const result = query.data;
  const client = useQueryClient();
  const plan = useMutation({
    mutationFn: async () => {
      const { review, saved } = await window.projects.readSectionPlan(
        projectId,
        chapterId,
      );
      if (!saved && review.status === "ready")
        await window.projects.saveSectionPlan(projectId, chapterId, {
          expectedPlanId: null,
          basisKey: review.basisKey,
          plan: review.suggestion,
        });
    },
    onSettled: () =>
      Promise.all(
        ["sectionDraft", "section-batch-preview", "workbench"].map((prefix) =>
          client.invalidateQueries({ queryKey: [prefix, projectId] }),
        ),
      ),
  });

  return (
    <Section
      title="AI 正文"
      description="核对候选和引用出处，采用后计入全文。"
      actions={
        <Button
          size="sm"
          icon={FileSearch}
          aria-expanded={open}
          aria-controls={region}
          onClick={() => {
            if (!open)
              void client.invalidateQueries({
                queryKey: ["text-model-settings"],
              });
            setOpen(!open);
          }}
        >
          {open ? "收起材料" : "查看材料"}
        </Button>
      }
    >
      <div id={region} hidden={!open}>
        {open &&
          (refreshingOutline || query.isFetching || query.isPending ? (
            <p role="status" className="text-sm text-fg-muted">
              正在核对最新材料…
            </p>
          ) : query.isError ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-stale-fg">
                暂时无法读取本章材料。
              </p>
              <Button size="sm" onClick={() => void query.refetch()}>
                重试读取
              </Button>
            </div>
          ) : result?.status === "blocked" ? (
            <p role="status" className="text-sm text-fg-muted">
              {sectionBlockerMessage(result.reason, tenderKind)}
            </p>
          ) : result ? (
            <MaterialDetails result={result} noun={noun} />
          ) : null)}
      </div>
      {!open &&
        result?.status === "blocked" &&
        result.reason !== "plan_required" && (
          <p className="text-xs text-stale-fg">
            {sectionBlockerMessage(result.reason, tenderKind)}
          </p>
        )}
      {query.isError && !open && (
        <Button onClick={() => void query.refetch()}>重试读取材料</Button>
      )}
      {result?.status === "blocked" && result.reason === "plan_required" && (
        <Button
          size="sm"
          disabled={plan.isPending}
          onClick={() => plan.mutate()}
        >
          使用目录建议准备本节
        </Button>
      )}
      {plan.isError && <p role="alert">无法应用默认计划，请核对写作依据。</p>}
      <SectionModelRunPanel
        onNext={onNext}
        expanded={open}
        key={projectId + ":" + chapterId}
        projectId={projectId}
        chapterId={chapterId}
        reviewKey={
          !refreshingOutline &&
          !query.isFetching &&
          !query.isError &&
          result?.status === "ready"
            ? result.reviewKey
            : undefined
        }
        reloadMaterial={() => void query.refetch()}
      />
    </Section>
  );
}

const skippedReason: Record<KnowledgeSkipReason, string> = {
  removed: "已移出项目",
  changed: "版本已变，请复核计划",
  missing: "文档不存在",
  not_ready: "索引不可用",
  budget: "超出本章材料限额",
};

function MaterialDetails({ result, noun }: { result: Ready; noun: string }) {
  const { chapterTitle, plan, servicePeriod, criteria, excerpts, knowledge } =
    result.data;
  const neighbors = result.data.neighbors ?? [];
  const openKnowledge = useMutation({
    mutationFn: (id: string) => window.library.openKnowledge(id),
  });
  const knowledgeSources = new Map(
    result.knowledgeSources?.map((item) => [item.id, item]),
  );
  const locators = new Map(
    result.sources.map(({ id, source }) => [id, source]),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">本机材料预览</Badge>
        <p className="min-w-0 break-words text-sm font-medium text-fg">
          {chapterTitle}
        </p>
      </div>
      {result.data.responseColumns && (
        <p className="rounded-md bg-subtle p-3 text-sm" role="status">
          已识别{" "}
          {
            excerpts.filter((item) => item.kind === "technical_requirement")
              .length
          }{" "}
          项技术要求。按原文顺序制表，AI
          匹配已确认的人工或资信事实并建议核对事项，草稿保留事实原文。缺少依据的内容留待填写，偏离结论逐项复核。此表不按目标字数删行，不配图。
        </p>
      )}
      <dl className="grid gap-3 rounded-lg border border-line bg-subtle p-3 sm:grid-cols-2">
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-xs text-fg-muted">写作重点</dt>
          <dd className="selectable mt-1 whitespace-pre-wrap break-words text-sm text-fg">
            {plan.focus}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">目标字数</dt>
          <dd className="mt-1 text-sm tabular-nums text-fg">
            {plan.targetWords} 字
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">数据表格</dt>
          <dd className="mt-1 text-sm text-fg">
            {plan.wantsTable ? "需要" : "无需"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">配图</dt>
          <dd className="mt-1 text-sm text-fg">
            {plan.wantsImage
              ? `最多 ${plan.figureQuota} 张 · ${plan.figureMethods
                  .map((method) => GENERATION_META[method].label)
                  .join("、")}`
              : "无需"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-fg-muted">{`已确认${noun}`}</dt>
          <dd className="selectable mt-1 whitespace-pre-wrap break-words text-sm text-fg">
            {servicePeriod.value}
          </dd>
        </div>
      </dl>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-fg">已确认技术评分</h4>
        {criteria.length ? (
          <ul
            aria-label="已确认技术评分"
            className="divide-y divide-line rounded-lg border border-line"
          >
            {criteria.map(({ name, points, criterion, sourceId }, index) => (
              <li key={sourceId + ":" + index} className="space-y-1 px-3 py-2">
                <p className="break-words text-sm font-medium text-fg">
                  {name} · {points} 分
                </p>
                <p className="selectable whitespace-pre-wrap break-words text-sm text-fg-muted">
                  {criterion}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">本章没有适用的技术评分项。</p>
        )}
      </div>
      {result.data.facts.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg">拟发送的项目事实</h4>
          {result.data.facts.map(({ id, groupTitle, label, value }) => (
            <p
              key={id}
              className="selectable whitespace-pre-wrap break-words text-sm text-fg"
            >
              {groupTitle} · {label} · {value}
            </p>
          ))}
        </div>
      )}
      {result.knowledgeSkipped?.length ? (
        <p role="status" className="text-sm text-stale-fg">
          本次跳过 {result.knowledgeSkipped.length} 篇知识文档（
          {[
            ...new Set(
              result.knowledgeSkipped.map((item) => skippedReason[item.reason]),
            ),
          ].join("、")}
          ）。
        </p>
      ) : null}
      {openKnowledge.isError && (
        <p role="alert" className="text-sm text-stale-fg">
          无法打开知识原件，请到资料库核对。
        </p>
      )}
      {knowledge?.length ? (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg">引用的知识片段</h4>
          <ul aria-label="拟发送知识片段" className="space-y-2">
            {knowledge.map(({ id, documentTitle, heading, text }) => {
              const source = knowledgeSources.get(id);
              return (
                <li
                  key={id}
                  className="space-y-1.5 rounded-md border border-line px-3 py-2"
                >
                  <p className="break-words text-xs font-medium text-fg-muted">
                    {documentTitle}
                    {heading ? " · " + heading : ""}
                    {source && (
                      <Button
                        className="ml-2"
                        size="sm"
                        variant="ghost"
                        onClick={() => openKnowledge.mutate(source.documentId)}
                      >
                        查看原件 · v{source.version} · {source.location}
                      </Button>
                    )}
                  </p>
                  <p className="selectable whitespace-pre-wrap break-words text-sm text-fg">
                    {text}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {neighbors.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-fg">相邻章节提要</h4>
          <ul aria-label="拟发送相邻章节提要" className="space-y-2">
            {neighbors.map(
              ({ position, number, title, excerpt, truncated }) => (
                <li
                  key={position}
                  className="space-y-1.5 rounded-md border border-line px-3 py-2"
                >
                  <p className="flex flex-wrap items-center gap-2 break-words text-xs font-medium text-fg-muted">
                    {position === "previous" ? "前一节" : "后一节"} · {number}{" "}
                    {title}
                    {truncated && <Badge tone="stale">首段已截断</Badge>}
                  </p>
                  {excerpt ? (
                    <p className="selectable whitespace-pre-wrap break-words text-sm text-fg">
                      {excerpt}
                    </p>
                  ) : (
                    <p className="text-sm text-fg-muted">
                      没有可发送的正文首段，仅发送编号和标题。
                    </p>
                  )}
                </li>
              ),
            )}
          </ul>
        </div>
      )}
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-fg">原文摘录</h4>
        <ul aria-label="拟发送原文摘录" className="space-y-2">
          {excerpts.map(({ id, kind, text, truncated }) => {
            const source = locators.get(id);
            return (
              <li
                key={id}
                className="space-y-1.5 rounded-md border border-line px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-fg-muted">
                  {kind === "technical_requirement"
                    ? "技术要求原文"
                    : kind === "service_period"
                      ? `${noun}原文`
                      : "评分标准原文"}
                  {source && <SourceRef target={source} />}
                  {truncated && <Badge tone="stale">摘录已截断</Badge>}
                </div>
                <p className="selectable whitespace-pre-wrap break-words text-sm text-fg">
                  {text}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
