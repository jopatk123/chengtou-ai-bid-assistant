import {
  AlertOctagon,
  Check,
  ChevronDown,
  Code2,
  FilePenLine,
  FileText,
  GitCompare,
  History,
  RotateCcw,
  Sparkles,
  Trash2,
  UserPen,
} from "lucide-react";
import { useState } from "react";
import { cn } from "../../../../lib/cn";
import { Badge } from "../../../../components/Badge";
import { Button, IconButton } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Notice } from "../../../../components/Notice";
import {
  Tab,
  Tabs,
  TabsContent,
  TabsList,
  Segmented,
} from "../../../../components/Tabs";
import { formatDateTime, formatNumber } from "../../../../lib/format";
import type { OutlineNode } from "../../../../queries/viewModels";
import { useChapter, type Chapter } from "../../../../queries/writing";
import {
  CONTENT_MODE_LABEL,
  NODE_STATUS_META,
  notYet,
} from "../../../shared/labels";
import { AiMark } from "../../AiMark";
import { ChapterBody } from "./ChapterBody";
import { HistoryView, PlanView } from "./ChapterMeta";

type ChapterEditorProps = {
  projectId: string;
  node: OutlineNode;
  title: string;
};

export function ChapterEditor({ projectId, node, title }: ChapterEditorProps) {
  const { data: chapter, isPending } = useChapter(projectId, node.id);
  const status = NODE_STATUS_META[node.status];
  const hasBody = Boolean(chapter?.blocks.length);
  const words = chapter?.words ?? node.words ?? 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-start gap-3 border-b border-line bg-surface px-5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-md font-semibold text-fg">{title}</h3>
            <Badge tone={status.tone} dot>
              {status.label}
            </Badge>
            {node.mode !== "ai" && (
              <Badge outline>{CONTENT_MODE_LABEL[node.mode]}</Badge>
            )}
            {chapter?.provenance && <AiMark provenance={chapter.provenance} />}
          </div>
          <p className="mt-0.5 text-xs text-fg-subtle tabular-nums">
            {formatNumber(words)} 字
            {node.targetWords
              ? ` / 目标 ${formatNumber(node.targetWords)}`
              : ""}
            {chapter?.savedAt && ` · 已保存 ${formatDateTime(chapter.savedAt)}`}
          </p>
        </div>
        {node.mode === "ai" && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              icon={hasBody ? RotateCcw : Sparkles}
              unavailable={notYet("M1-05-04")}
            >
              {hasBody ? "重写本节" : "生成本节"}
            </Button>
            <Button size="sm" unavailable={notYet("M1-05-08")}>
              扩写 / 压缩
              <ChevronDown className="size-3.5" />
            </Button>
            <Button size="sm" icon={FileText} unavailable={notYet("M1-07-07")}>
              Word 预览
            </Button>
            <IconButton
              icon={Code2}
              label="编辑源码"
              unavailable={notYet("M1-05-06")}
            />
          </div>
        )}
      </div>
      {isPending ? null : (
        <Tabs defaultValue="body" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="bg-surface px-5">
            <Tab value="body">正文</Tab>
            <Tab value="plan">写作计划</Tab>
            <Tab value="history">依赖与版本</Tab>
          </TabsList>
          <TabsContent value="body" className="min-h-0 flex-1 overflow-auto">
            <BodyTab node={node} chapter={chapter ?? undefined} />
          </TabsContent>
          <TabsContent
            value="plan"
            className="min-h-0 flex-1 overflow-auto p-5"
          >
            <PlanView plan={chapter?.plan} />
          </TabsContent>
          <TabsContent
            value="history"
            className="min-h-0 flex-1 overflow-auto p-5"
          >
            <HistoryView
              dependencies={chapter?.dependencies ?? []}
              versions={chapter?.versions ?? []}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function BodyTab({ node, chapter }: { node: OutlineNode; chapter?: Chapter }) {
  const [showing, setShowing] = useState<"current" | "candidate">("current");
  const candidate = chapter?.candidate;
  const blocks =
    showing === "candidate" && candidate ? candidate.blocks : chapter?.blocks;

  return (
    <div className="space-y-3 p-5">
      {node.mode === "manual" && (
        <Notice tone="neutral" icon={UserPen} title="人工填写章节">
          本节由你直接填写，不参与 AI 写作；导出时按目录顺序原样并入。
        </Notice>
      )}
      {chapter?.error && (
        <Notice tone="failed" icon={AlertOctagon} title="上次生成失败">
          {chapter.error}
          <span className="mt-2 block">
            <Button size="sm" icon={RotateCcw} unavailable={notYet("M1-05-05")}>
              重试本节
            </Button>
          </span>
        </Notice>
      )}
      {chapter?.staleReasons?.length ? (
        <Notice tone="stale" icon={History} title="本节待复核">
          <ul className="space-y-0.5">
            {chapter.staleReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <span className="mt-2 flex gap-1.5">
            <Button size="sm" icon={Check} unavailable={notYet("M1-03-08")}>
              确认保留
            </Button>
          </span>
        </Notice>
      ) : null}
      {candidate && (
        <div className="rounded-md border border-running-fg/25 bg-running-soft px-3 py-2.5 text-sm text-running-fg">
          <div className="flex flex-wrap items-center gap-2">
            <FilePenLine className="size-4 shrink-0" />
            <span className="font-semibold">有一份 AI 候选正文</span>
            <AiMark provenance={candidate.provenance} />
            <span className="ml-auto">
              <Segmented
                label="查看正文版本"
                value={showing}
                onChange={setShowing}
                options={[
                  { value: "current", label: "当前正文" },
                  {
                    value: "candidate",
                    label: `候选 · ${formatNumber(candidate.words)} 字`,
                  },
                ]}
              />
            </span>
          </div>
          <p className="mt-1 pl-6">{candidate.reason}</p>
          <div className="mt-2 flex gap-1.5 pl-6">
            <Button
              size="sm"
              icon={GitCompare}
              unavailable={notYet("M1-05-07")}
            >
              对比
            </Button>
            <Button size="sm" icon={Check} unavailable={notYet("M1-05-07")}>
              采用候选
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={Trash2}
              unavailable={notYet("M1-05-07")}
            >
              丢弃
            </Button>
          </div>
        </div>
      )}
      {blocks?.length ? (
        <article
          className={cn(
            "relative mx-auto max-w-[46rem] rounded-md border bg-surface px-12 py-10 shadow-[0_1px_3px_rgb(0_0_0/0.06)]",
            showing === "candidate"
              ? "border-dashed border-running-fg/50"
              : "border-line",
          )}
        >
          {showing === "candidate" && (
            <span className="absolute top-3 right-4 rounded-sm bg-running-soft px-1.5 py-0.5 text-2xs font-medium text-running-fg">
              候选正文 · 未采用
            </span>
          )}
          <ChapterBody blocks={blocks} />
        </article>
      ) : (
        !chapter?.error &&
        node.mode === "ai" && (
          <EmptyState
            icon={Sparkles}
            title="本节尚未生成"
            description="生成时按写作计划装配评分项、原文片段、相关事实和知识库条目。"
            actions={
              <Button
                variant="primary"
                icon={Sparkles}
                unavailable={notYet("M1-05-04")}
              >
                生成本节
              </Button>
            }
            className="py-16"
          />
        )
      )}
    </div>
  );
}
