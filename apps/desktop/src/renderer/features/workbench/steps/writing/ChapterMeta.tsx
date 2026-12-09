import { History, PencilLine, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, type Tone } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { cn } from "../../../../lib/cn";
import { formatDateTime, formatNumber } from "../../../../lib/format";
import type {
  ChapterDependency,
  ChapterVersion,
  WritingPlan,
} from "../../../../queries/writing";
import { notYet } from "../../../shared/labels";

const FIT_LABEL: Record<WritingPlan["figureFit"], string> = {
  high: "适合配图",
  medium: "可配图",
  low: "不建议配图",
};

export function PlanView({ plan }: { plan?: WritingPlan }) {
  if (!plan) {
    return <p className="text-sm text-fg-subtle">本节尚未生成写作计划。</p>;
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-xs text-fg-subtle">
          写作前生成，可编辑；重新生成计划不会改动已有正文。
        </span>
        <span className="ml-auto flex gap-1.5">
          <Button size="sm" icon={PencilLine} unavailable={notYet("M1-05-01")}>
            编辑计划
          </Button>
          <Button size="sm" icon={RotateCcw} unavailable={notYet("M1-05-01")}>
            重新生成
          </Button>
        </span>
      </div>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-3 text-sm">
        <Term label="写作重点">
          <ol className="list-decimal space-y-1 pl-4">
            {plan.focus.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        </Term>
        <Term label="目标字数">{formatNumber(plan.targetWords)} 字</Term>
        <Term label="表格">{plan.needsTable ? "需要" : "不需要"}</Term>
        <Term label="配图适配">{FIT_LABEL[plan.figureFit]}</Term>
        <Term label="知识库引用">
          {plan.knowledgeRefs.length ? (
            <ul className="space-y-1">
              {plan.knowledgeRefs.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : (
            <span className="text-fg-subtle">无</span>
          )}
        </Term>
      </dl>
    </div>
  );
}

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-subtle">{label}</dt>
      <dd className="selectable text-fg">{children}</dd>
    </>
  );
}

const DEPENDENCY_META: Record<
  ChapterDependency["kind"],
  { label: string; tone: Tone }
> = {
  score: { label: "评分项", tone: "accent" },
  fact: { label: "事实", tone: "running" },
  knowledge: { label: "知识库", tone: "pending" },
  analysis: { label: "解析项", tone: "neutral" },
};

export function HistoryView({
  dependencies,
  versions,
}: {
  dependencies: ChapterDependency[];
  versions: ChapterVersion[];
}) {
  return (
    <div className="space-y-6">
      <section>
        <h4 className="mb-1 text-sm font-semibold text-fg">生成依赖</h4>
        <p className="mb-2 text-xs text-fg-subtle">
          记录生成时所用上游的版本；上游变化后据此精确标记待复核。
        </p>
        {dependencies.length ? (
          <ul className="divide-y divide-line rounded-md border border-line">
            {dependencies.map((item) => (
              <li
                key={`${item.kind}-${item.label}`}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 text-sm",
                  item.changed && "bg-stale-soft/60",
                )}
              >
                <Badge tone={DEPENDENCY_META[item.kind].tone}>
                  {DEPENDENCY_META[item.kind].label}
                </Badge>
                <span className="min-w-0 flex-1 truncate text-fg">
                  {item.label}
                </span>
                <span
                  className={cn(
                    "font-mono text-xs tabular-nums",
                    item.changed ? "text-stale-fg" : "text-fg-subtle",
                  )}
                >
                  {item.version}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-subtle">暂无依赖记录。</p>
        )}
      </section>
      <section>
        <h4 className="mb-2 text-sm font-semibold text-fg">版本记录</h4>
        {versions.length ? (
          <ul className="space-y-1.5">
            {versions.map((version) => (
              <li
                key={version.id}
                className="flex items-center gap-2 text-sm text-fg"
              >
                <History
                  className="size-3.5 text-fg-subtle"
                  strokeWidth={1.75}
                />
                <span className="w-28 text-xs text-fg-subtle tabular-nums">
                  {formatDateTime(version.at)}
                </span>
                <span>{version.label}</span>
                <span className="text-xs text-fg-subtle tabular-nums">
                  {formatNumber(version.words)} 字
                </span>
                {version.current ? (
                  <Badge tone="done">当前</Badge>
                ) : (
                  <span className="ml-auto">
                    <Button
                      size="sm"
                      variant="ghost"
                      unavailable={notYet("M1-05-07")}
                    >
                      对比
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-subtle">还没有成功生成的版本。</p>
        )}
      </section>
    </div>
  );
}
