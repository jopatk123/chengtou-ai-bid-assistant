import type { SectionModelMaterialReview } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { FileSearch } from "lucide-react";
import { useId, useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { sectionModelMaterialKey } from "../../../../queries/sectionModelMaterial";
import { SourceRef } from "../../SourceRef";
import { SectionModelRunPanel } from "./SectionModelRunPanel";

type Ready = Extract<SectionModelMaterialReview, { status: "ready" }>;
type Reason = Extract<
  SectionModelMaterialReview,
  { status: "blocked" }
>["reason"];

const blockers: Record<Reason, string> = {
  outline_required: "请先确认一级目录。",
  outline_stale: "目录或评分映射已变化，旧材料已隐藏。",
  chapter_excluded: "此章不在当前确认的目录中。",
  fact_required: "请先确认服务期限。",
  fact_stale: "请先重新确认服务期限。",
  evidence_unavailable: "本章依据不可用，请核对评分和原文。",
  plan_required: "先保存本章写作计划，再查看拟发送材料。",
  plan_stale: "先按新依据复核并保存写作计划。",
  source_excerpt_unavailable: "无法唯一定位摘录，请核对评分与期限出处。",
  source_excerpt_limit: "本章原文摘录超出上限，未准备材料。",
  material_limit: "本章拟发送材料超出上限，未准备不完整的材料。",
  sensitive_material:
    "本章材料含明确标注的敏感信息，未准备材料。请检查写作重点及所用依据中的证件号、联系方式或财务信息。",
};

export function SectionModelMaterialPanel({
  projectId,
  chapterId,
  outlineConfirmationId,
  refreshingOutline,
}: {
  projectId: string;
  chapterId: string;
  outlineConfirmationId?: string;
  refreshingOutline: boolean;
}) {
  const [open, setOpen] = useState(false);
  const region = useId();
  const query = useQuery({
    queryKey: [
      ...sectionModelMaterialKey(projectId, chapterId),
      outlineConfirmationId,
    ],
    queryFn: () =>
      window.projects.readSectionModelMaterial(projectId, chapterId),
    enabled: open && !refreshingOutline,
  });
  const result = query.data;
  return (
    <Section
      title="拟发送材料"
      description="仅在本机核对本章将使用的内容，不调用模型，也不发送材料。"
      actions={
        <Button
          size="sm"
          icon={FileSearch}
          aria-expanded={open}
          aria-controls={region}
          onClick={() => setOpen(!open)}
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
              {blockers[result.reason]}
            </p>
          ) : result ? (
            <MaterialDetails result={result} />
          ) : null)}
        {open && (
          <SectionModelRunPanel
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
        )}
      </div>
      {!open && (
        <p className="text-xs text-fg-muted">
          核对写作计划、确认值与将引用的原文摘录。
        </p>
      )}
    </Section>
  );
}

function MaterialDetails({ result }: { result: Ready }) {
  const { chapterTitle, plan, servicePeriod, criteria, excerpts } = result.data;
  const locators = new Map(
    result.sources.map(({ id, source }) => [id, source]),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">本机预览 · 未发送</Badge>
        <p className="min-w-0 break-words text-sm font-medium text-fg">
          {chapterTitle}
        </p>
      </div>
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
        <div className="min-w-0">
          <dt className="text-xs text-fg-muted">已确认服务期限</dt>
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
                  {kind === "service_period" ? "服务期限原文" : "评分标准原文"}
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
