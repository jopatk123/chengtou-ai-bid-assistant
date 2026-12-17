import { useNavigation } from "../../../../stores/navigation";
import type { SectionWordCountStatus } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { Badge, type Tone } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { writingWordCountOptions } from "../../../../queries/writingWordCount";

const STATUS: Record<SectionWordCountStatus, { tone: Tone; label: string }> = {
  counted: { tone: "done", label: "已计入" },
  stale: { tone: "stale", label: "待复核" },
  missing: { tone: "neutral", label: "未写" },
};

export function WritingWordCountPanel({ projectId }: { projectId: string }) {
  const navigate = useNavigation((state) => state.navigate);
  const query = useQuery(writingWordCountOptions(projectId));
  const sections = query.data?.sections ?? [];
  const counted = sections.filter(({ status }) => status === "counted").length;

  return (
    <Section
      title="全文统计"
      description="只计已采用且未待复核的正文；候选、待复核正文和未写小节不计入。"
      actions={
        query.data && sections.length > 0 ? (
          <span className="text-sm tabular-nums text-fg-muted">
            合计 {query.data.totalWords} 字 · 计划 {query.data.totalTargetWords}{" "}
            字
          </span>
        ) : undefined
      }
    >
      {query.isError ? (
        <Notice tone="failed" icon={TriangleAlert} title="无法统计全文字数">
          <Button size="sm" onClick={() => void query.refetch()}>
            重试统计
          </Button>
        </Notice>
      ) : query.isPending ? (
        <p role="status">正在统计全文…</p>
      ) : sections.length === 0 ? (
        <p className="text-fg-muted">确认目录后显示全文统计。</p>
      ) : (
        <>
          {query.data?.repeated?.map((entry, i) => (
            <div
              className="mb-3 space-y-2 rounded-md bg-stale-soft p-3 text-sm"
              key={i}
            >
              <p>跨节重复段落 · {entry.excerpt}…</p>
              <div className="flex flex-wrap gap-1">
                {entry.chapterIds.map((id) => (
                  <Button
                    key={id}
                    size="sm"
                    onClick={() =>
                      navigate({
                        name: "workbench",
                        projectId,
                        step: "writing",
                        chapterId: id,
                      })
                    }
                  >
                    {sections.find((row) => row.chapterId === id)?.title}
                  </Button>
                ))}
              </div>
            </div>
          ))}
          <details>
            <summary className="cursor-pointer text-sm text-fg-muted">
              按小节查看（{counted}/{sections.length} 节已计入）
            </summary>
            <table className="mt-3 w-full table-fixed border-collapse text-left text-sm">
              <thead className="bg-subtle text-xs text-fg-muted">
                <tr className="h-8 border-b border-line">
                  <th className="px-3 font-medium">小节</th>
                  <th className="w-28 px-3 font-medium">正文字数</th>
                  <th className="w-28 px-3 font-medium">计划字数</th>
                  <th className="w-24 px-3 font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {sections.map((section) => (
                  <tr
                    key={section.chapterId}
                    className="h-9 border-b border-line last:border-b-0"
                  >
                    <td className="px-3">
                      <span className="text-fg-subtle">{section.number}</span>{" "}
                      {section.title}
                    </td>
                    <td className="px-3 tabular-nums">
                      {section.words ?? "—"}
                    </td>
                    <td className="px-3 tabular-nums">
                      {section.targetWords ?? "—"}
                    </td>
                    <td className="px-3">
                      <Badge tone={STATUS[section.status].tone}>
                        {STATUS[section.status].label}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Section>
  );
}
