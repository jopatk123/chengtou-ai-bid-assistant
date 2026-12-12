import type { SectionLengthMaterialReview } from "@chengtou/contracts";
import { Badge } from "../../../../components/Badge";
import { SourceRef } from "../../SourceRef";
import { sectionLengthDirectionLabel } from "../../../../queries/sectionLength";

type Ready = Extract<SectionLengthMaterialReview, { status: "ready" }>;

/** 拟发送材料的本机预览：出处只在本机显示，发送给模型的是编号别名。 */
export function SectionLengthMaterialView({ result }: { result: Ready }) {
  const {
    chapterTitle,
    plan,
    direction,
    targetWords,
    currentWords,
    currentBody,
    servicePeriod,
    criteria,
    facts,
    excerpts,
  } = result.data;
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
      <dl className="grid gap-3 rounded-lg border border-line bg-subtle p-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-fg-muted">调整方向</dt>
          <dd className="mt-1 text-sm text-fg">
            {sectionLengthDirectionLabel(direction)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">当前字数</dt>
          <dd className="mt-1 text-sm tabular-nums text-fg">
            {currentWords} 字
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">目标字数（参考）</dt>
          <dd className="mt-1 text-sm tabular-nums text-fg">
            {targetWords} 字
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-3">
          <dt className="text-xs text-fg-muted">写作重点</dt>
          <dd className="selectable mt-1 whitespace-pre-wrap break-words text-sm text-fg">
            {plan.focus}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-3">
          <dt className="text-xs text-fg-muted">已确认服务期限</dt>
          <dd className="selectable mt-1 whitespace-pre-wrap break-words text-sm text-fg">
            {servicePeriod.value}
          </dd>
        </div>
      </dl>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-fg">当前已采用正文</h4>
        <p className="selectable max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-subtle p-3 text-sm text-fg">
          {currentBody}
        </p>
      </div>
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
        <h4 className="text-sm font-semibold text-fg">可引用事实</h4>
        {facts.length ? (
          <ul
            aria-label="可引用事实"
            className="divide-y divide-line rounded-lg border border-line"
          >
            {facts.map(({ id, groupTitle, label, value }) => (
              <li key={id} className="space-y-1 px-3 py-2">
                <p className="break-words text-xs text-fg-muted">
                  {groupTitle} · {label}
                </p>
                <p className="selectable whitespace-pre-wrap break-words text-sm text-fg">
                  {value}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">本章没有可引用的事实。</p>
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
                  {kind === "technical_requirement"
                    ? "技术要求原文"
                    : kind === "service_period"
                      ? "服务期限原文"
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
