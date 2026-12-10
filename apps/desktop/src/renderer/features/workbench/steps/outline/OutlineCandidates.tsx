import { useQuery } from "@tanstack/react-query";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";

export function OutlineCandidates({
  projectId,
  scopeVersion,
  confirmedAt,
}: {
  projectId: string;
  scopeVersion: number;
  confirmedAt: string;
}) {
  const query = useQuery({
    queryKey: ["outlineCandidates", projectId, scopeVersion, confirmedAt],
    queryFn: () =>
      window.projects.outlineCandidates(projectId, scopeVersion, confirmedAt),
    retry: false,
  });
  return (
    <Section
      title="一级目录候选"
      description={`投标范围 V${scopeVersion} · 按原文顺序`}
    >
      {query.isError ? (
        <p role="alert">
          读取失败，请核对解析确认状态。{" "}
          <Button onClick={() => query.refetch()}>重试</Button>
        </p>
      ) : query.isPending ? (
        <p>正在读取投标文件格式…</p>
      ) : query.data.length ? (
        <ol aria-label="一级目录候选" className="list-decimal space-y-2 pl-5">
          {query.data.map((candidate) => (
            <li key={candidate.id}>
              <span className="mr-2">{candidate.title}</span>
              <SourceRef target={candidate.source} />
            </li>
          ))}
        </ol>
      ) : (
        <p>未从当前范围的投标文件格式中识别出一级章节，请核对原文。</p>
      )}
    </Section>
  );
}
