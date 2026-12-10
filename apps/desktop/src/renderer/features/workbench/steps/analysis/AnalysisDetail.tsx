import {
  AlertOctagon,
  Info,
  Lightbulb,
  PencilLine,
  RotateCcw,
  UserPen,
} from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import type {
  AnalysisBody,
  AnalysisItem,
  OutlineNode,
  ScoreItem,
} from "../../../../queries/viewModels";
import { ANALYSIS_STATE_META, NOT_AVAILABLE } from "../../../shared/labels";
import { AiMark } from "../../AiMark";
import { numberedTitles } from "../../outline";
import { SourceRef } from "../../SourceRef";

type AnalysisDetailProps = {
  editor?: import("react").ReactNode;
  execution?: import("react").ReactNode;
  item: AnalysisItem;
  scoreItems: ScoreItem[];
  outline: OutlineNode[];
};

export function AnalysisDetail({
  editor,
  execution,
  item,
  scoreItems,
  outline,
}: AnalysisDetailProps) {
  const state = ANALYSIS_STATE_META[item.state];
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          {item.title}
          <Badge tone={state.tone} dot>
            {state.label}
          </Badge>
          <Badge outline>{item.required ? "必选" : "可选"}</Badge>
          {item.userEdited && (
            <Badge tone="accent">
              <UserPen className="size-3" />
              用户修改
            </Badge>
          )}
          {item.provenance && <AiMark provenance={item.provenance} />}
        </span>
      }
      actions={
        <>
          {editor ?? (
            <Button size="sm" icon={PencilLine} unavailable={NOT_AVAILABLE}>
              编辑
            </Button>
          )}
          {execution ?? (
            <Button size="sm" icon={RotateCcw} unavailable={NOT_AVAILABLE}>
              重新解析
            </Button>
          )}
        </>
      }
    >
      {item.state === "failed" && (
        <Notice tone="failed" icon={AlertOctagon} title="解析执行失败">
          {item.error}
        </Notice>
      )}
      {(item.state === "not_mentioned" || item.state === "not_applicable") && (
        <Notice
          tone="neutral"
          icon={Info}
          title={`人工确认为「${state.label}」`}
        >
          {item.reason}
        </Notice>
      )}
      {item.body && (
        <Body body={item.body} scoreItems={scoreItems} outline={outline} />
      )}
    </Section>
  );
}

function Body({
  body,
  scoreItems,
  outline,
}: {
  body: AnalysisBody;
  scoreItems: ScoreItem[];
  outline: OutlineNode[];
}) {
  switch (body.kind) {
    case "fields":
      return (
        <dl className="selectable grid grid-cols-[8rem_1fr] border-t border-line text-sm">
          {body.fields.map((field, index) => (
            <div key={index} className="contents">
              <dt className="border-b border-line bg-subtle px-3 py-2 text-fg-muted">
                {field.label}
              </dt>
              <dd className="flex items-center gap-2 border-b border-line px-3 py-2">
                {field.value ? (
                  <span className="text-fg">{field.value}</span>
                ) : (
                  <span className="text-fg-subtle italic">招标文件未提供</span>
                )}
                {field.source && <SourceRef target={field.source} />}
              </dd>
            </div>
          ))}
        </dl>
      );
    case "clauses":
      return (
        <ul
          aria-label={body.label}
          className="selectable list-disc space-y-2 pl-5"
        >
          {body.clauses.map((clause, index) => (
            <li key={index}>
              <span className="mr-2 whitespace-pre-wrap">{clause.text}</span>
              <SourceRef target={clause.source} />
            </li>
          ))}
        </ul>
      );
    case "text":
      return (
        <div className="selectable space-y-2.5">
          {body.paragraphs.map((paragraph) => (
            <p key={paragraph} className="text-md leading-relaxed text-fg">
              {paragraph}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-fg-subtle">
            出处{" "}
            {body.sources.map((source) => (
              <SourceRef
                key={`${source.fileId}-${source.ordinal}`}
                target={source}
              />
            ))}
          </div>
        </div>
      );
    case "scores": {
      const rows =
        body.items ??
        body.scoreItemIds.flatMap(
          (id) => scoreItems.find((item) => item.id === id) ?? [],
        );
      const titles = numberedTitles(outline);
      return (
        <div className="overflow-x-auto">
          {rows.length > 0 && (
            <table
              aria-label="解析评分项"
              className="selectable w-full min-w-[680px] border-collapse text-left text-sm"
            >
              <thead className="bg-subtle text-xs text-fg-muted">
                <tr className="h-8">
                  <th className="w-40 border border-line px-3 font-medium">
                    评分项
                  </th>
                  <th className="w-16 border border-line px-3 text-right font-medium">
                    分值
                  </th>
                  <th className="border border-line px-3 font-medium">
                    评分标准
                  </th>
                  <th className="w-32 border border-line px-3 font-medium">
                    出处
                  </th>
                  <th className="w-44 border border-line px-3 font-medium">
                    响应章节
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="border border-line px-3 py-2 font-medium text-fg">
                      {row.name}
                    </td>
                    <td className="border border-line px-3 py-2 text-right font-semibold text-accent-text tabular-nums">
                      {row.points}
                    </td>
                    <td className="border border-line px-3 py-2 text-fg-muted">
                      {row.criterion}
                    </td>
                    <td className="border border-line px-3 py-2">
                      <SourceRef target={row.source} />
                    </td>
                    <td className="border border-line px-3 py-2 text-xs text-fg-muted">
                      {row.mappedNodeId ? (
                        titles.get(row.mappedNodeId)
                      ) : row.category === "business" ? (
                        "商务回填使用"
                      ) : (
                        <Badge tone="stale">未映射</Badge>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="bg-subtle">
                  <td className="border border-line px-3 py-1.5 text-xs text-fg-muted">
                    合计
                  </td>
                  <td className="border border-line px-3 py-1.5 text-right font-semibold tabular-nums">
                    {rows.reduce((sum, row) => sum + row.points, 0)}
                  </td>
                  <td colSpan={3} className="border border-line" />
                </tr>
              </tbody>
            </table>
          )}
          {Boolean(body.rules?.length) && (
            <section className="mt-3 space-y-2">
              <h4 className="text-sm font-semibold">通用评分说明</h4>
              {body.rules?.map((rule, index) => (
                <p key={index} className="text-sm">
                  {rule.text} <SourceRef target={rule.source} />
                </p>
              ))}
            </section>
          )}
        </div>
      );
    }
    case "risks":
      return (
        <div className="space-y-4">
          <div>
            <h4 className="mb-2 text-sm font-semibold text-fg">
              招标文件明确写出
            </h4>
            <ul className="selectable space-y-1.5">
              {body.explicit.map((risk) => (
                <li
                  key={risk.text}
                  className="flex items-start gap-2 rounded-md border border-line px-3 py-2 text-sm text-fg"
                >
                  <AlertOctagon className="mt-0.5 size-3.5 shrink-0 text-failed-fg" />
                  <span className="flex-1">{risk.text}</span>
                  <SourceRef target={risk.source} />
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
              按经验补充
              <span className="text-xs font-normal text-fg-subtle">
                非招标原文，仅供参考
              </span>
            </h4>
            <ul className="selectable space-y-1.5">
              {body.experience.map((risk) => (
                <li
                  key={risk.text}
                  className="flex items-start gap-2 rounded-md border border-dashed border-stale-fg/40 bg-stale-soft/60 px-3 py-2 text-sm"
                >
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-stale-fg" />
                  <div>
                    <div className="text-fg">{risk.text}</div>
                    <div className="text-xs text-fg-subtle">{risk.note}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      );
  }
}
