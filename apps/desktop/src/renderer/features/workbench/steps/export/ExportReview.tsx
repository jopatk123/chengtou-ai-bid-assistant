import type { DraftExportChapter, ScoreFinding } from "@chengtou/contracts";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../../components/Button";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { writingConsistencyOptions } from "../../../../queries/writingConsistency";
import { writingConsistencyModelOptions } from "../../../../queries/writingConsistencyModel";
import { WritingConsistencyModelPanel } from "../writing/WritingConsistencyModelPanel";
import { WritingConsistencyPanel } from "../writing/WritingConsistencyPanel";
import { EditChapter } from "./DraftChecklist";

type Props = { projectId: string; chapters: DraftExportChapter[] };
type Finding = ScoreFinding & { name: string };
type Result = {
  chapterId: string;
  title: string;
  bodyId: string;
  items: Finding[];
  note?: string;
  failed?: boolean;
};

export function ExportReview({ projectId, chapters }: Props) {
  const checks = useQuery(writingConsistencyOptions(projectId));
  const ai = useQuery(writingConsistencyModelOptions(projectId));
  const conflicts =
    (checks.data?.issues.length ?? 0) +
    (ai.data?.findings === "current" ? ai.data.issues.length : 0);
  return (
    <details className="space-y-3 text-sm">
      <summary className="cursor-pointer font-medium">
        建议核对 · 全文一致性与 AI 评分响应
        {checks.data && (
          <span className="text-fg-muted">
            {" "}
            · 已采用 {checks.data.checkedSections}/{checks.data.totalSections}{" "}
            节
          </span>
        )}
        {ai.data && (
          <span className="text-fg-muted">
            {" "}
            ·{" "}
            {ai.data.findings === "current"
              ? "AI 一致性已检查"
              : ai.data.findings === "stale"
                ? "正文已变，请重新检查"
                : "AI 一致性未检查"}
          </span>
        )}
        {conflicts > 0 && (
          <span className="text-stale-fg"> · {conflicts} 处需核对</span>
        )}
        {(checks.isError || ai.isError) && " · 检查读取失败"}
      </summary>
      <ScoreReview projectId={projectId} chapters={chapters} />
      <WritingConsistencyPanel projectId={projectId} />
      <WritingConsistencyModelPanel projectId={projectId} />
    </details>
  );
}

function ScoreReview({ projectId, chapters }: Props) {
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const config = settings.data?.status === "ready" ? settings.data : null;
  const ready = chapters.filter((c) => c.status === "ready");
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  async function run() {
    if (!config || running) return;
    stop.current = false;
    setRunning(true);
    setResults([]);
    for (const chapter of ready) {
      if (stop.current) break;
      const chapterId = chapter.id;
      const bodyId = chapter.bodyVersionId ?? chapter.adoptedId;
      const row: Result = {
        chapterId,
        title: chapter.title,
        bodyId,
        items: [],
      };
      try {
        const material = await window.projects.readSectionModelMaterial(
          projectId,
          chapterId,
        );
        if (stop.current) break;
        if (material.status !== "ready") row.note = "写作材料未就绪";
        else if (material.data.responseColumns)
          row.note = "逐行响应表，请单独核对";
        else if (!material.data.criteria.length) row.note = "未关联评分项";
        else {
          const request = {
            mode: "review" as const,
            bodyId,
            reviewKey: material.reviewKey,
            settingsRevision: config.revision,
          };
          const answer = await client.fetchQuery({
            queryKey: ["export-score", projectId, chapterId, request],
            staleTime: Infinity,
            retry: false,
            queryFn: () =>
              window.projects.assistSection(projectId, chapterId, request),
          });
          if (answer.mode !== "review") throw Error("审稿响应无效");
          row.items = answer.items
            .filter((i) => i.status !== "covered")
            .map((i) => ({ ...i, name: material.data.criteria[i.index].name }));
        }
      } catch (error) {
        row.note = error instanceof Error ? error.message : "审稿失败";
        row.failed = true;
      }
      setResults((prev) => [...prev, row]);
    }
    setRunning(false);
  }
  const gaps = results.reduce((sum, r) => sum + r.items.length, 0);
  return (
    <section className="space-y-2 rounded-md border border-line bg-surface p-4">
      <h3 className="font-medium">评分响应复核</h3>
      <p className="text-xs text-fg-muted">
        {config
          ? "按节发送已采用正文和关联评分要求至 " +
            config.model.model +
            " · " +
            config.model.baseUrl +
            "，最多 " +
            ready.length +
            " 次。材料未变时复用缓存，建议需采纳并保存。"
          : "请先在设置中配置文本模型。"}
      </p>
      {running ? (
        <Button
          onClick={() => {
            stop.current = true;
          }}
        >
          当前小节结束后停止
        </Button>
      ) : (
        <Button
          disabled={!config || settings.isFetching}
          onClick={() => void run()}
        >
          发送并逐节检查评分响应
        </Button>
      )}
      {(running || results.length > 0) && (
        <p role="status">
          进度 {results.length}/{ready.length} 节 · 已检查{" "}
          {results.filter((r) => !r.note).length} 节 · 跳过{" "}
          {results.filter((r) => r.note && !r.failed).length} 节 · 失败{" "}
          {results.filter((r) => r.failed).length} 节 · 发现 {gaps} 项缺口
        </p>
      )}
      {results
        .filter((r) => r.note || r.items.length)
        .map((r) => (
          <div
            className="space-y-2 border-t border-line py-2"
            key={r.chapterId}
          >
            <strong>{r.title}</strong> {r.note}
            {r.items.map((i) => (
              <div key={i.index}>
                <p>
                  {i.name} · {i.status === "partial" ? "部分响应" : "未响应"}
                </p>
                {i.quote && (
                  <blockquote className="text-fg-muted">
                    原文「{i.quote}」
                  </blockquote>
                )}
                <p className="text-stale-fg">{i.gap}</p>
                {i.supplement && <p>补写建议 · {i.supplement}</p>}
              </div>
            ))}
            {!!r.items.length && (
              <EditChapter
                projectId={projectId}
                chapterId={r.chapterId}
                bodyId={r.bodyId}
                suggestion={r.items
                  .map((i) => i.supplement)
                  .filter(Boolean)
                  .join("\n\n")}
              />
            )}
          </div>
        ))}
    </section>
  );
}
