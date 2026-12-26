import { periodNoun } from "@chengtou/contracts";
import { useWorkbench } from "../../../../queries/projects";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";

function evidenceMessages(noun: string) {
  return {
    outline_required: "先确认一级目录，再核对本章依据。",
    outline_stale: "目录或评分映射已变化。重新确认目录后再核对依据。",
    chapter_excluded: "此章已不在当前确认的目录中。",
    fact_required: `${noun}尚未确认，暂不显示本章依据。`,
    fact_stale: `${noun}已待复核，暂不显示本章依据。`,
    evidence_unavailable: "本章评分或出处不可用，请返回目录核对映射。",
  } as const;
}

export function SectionEvidence({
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
  const noun = periodNoun(
    useWorkbench(projectId).data?.tenderKind ?? "service",
  );
  const messages = evidenceMessages(noun);
  const query = useQuery({
    queryKey: [
      "sectionDraft",
      projectId,
      chapterId,
      "evidence",
      outlineConfirmationId,
    ],
    queryFn: () => window.projects.readSectionContext(projectId, chapterId),
    refetchOnMount: "always",
  });
  const data = query.data;
  const waiting = refreshingOutline || query.isPending || query.isFetching;
  const ready = !waiting && !query.isError && data?.status === "ready";
  return (
    <Section
      title="本章写作依据"
      description={`只列出当前章节的评分映射和已确认的${noun}，可点击出处核对。`}
      actions={
        ready ? (
          <Badge tone="neutral">{data.scores.length} 项评分</Badge>
        ) : undefined
      }
    >
      {waiting ? (
        <p role="status" className="text-sm text-fg-muted">
          正在核对本章依据…
        </p>
      ) : query.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-fg-muted">
            暂时无法读取本章依据。
          </p>
          <Button size="sm" onClick={() => void query.refetch()}>
            重试读取
          </Button>
        </div>
      ) : data?.status === "ready" ? (
        <div className="space-y-3">
          <dl className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-line bg-subtle px-3 py-2">
            <dt className="text-xs font-medium text-fg-muted">
              {`已确认${noun}`}
            </dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg">
              <span className="selectable break-words">
                {data.servicePeriod.value}
              </span>
              <SourceRef target={data.servicePeriod.source} />
            </dd>
          </dl>
          {data.scores.length ? (
            <ul aria-label="本章适用技术评分" className="divide-y divide-line">
              {data.scores.map(({ id, name, points, criterion, source }) => (
                <li key={id} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="selectable break-words text-sm font-medium text-fg">
                      {name}
                    </span>
                    <span className="text-xs tabular-nums text-fg-muted">
                      {points} 分
                    </span>
                    <SourceRef
                      target={{
                        ...source,
                        label:
                          source.row === undefined
                            ? source.label
                            : source.label + " · 行 " + source.row,
                      }}
                    />
                  </div>
                  <p className="selectable whitespace-pre-wrap break-words text-sm text-fg-subtle">
                    {criterion}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-fg-muted">
              当前目录未将技术评分项映射到本章。
            </p>
          )}
        </div>
      ) : data ? (
        <p
          role="status"
          className="rounded-md bg-stale-soft p-3 text-sm text-stale-fg"
        >
          {messages[data.status]}
        </p>
      ) : null}
    </Section>
  );
}
