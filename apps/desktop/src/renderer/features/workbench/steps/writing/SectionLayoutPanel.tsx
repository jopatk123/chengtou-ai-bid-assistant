import type { SectionLayoutReport } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { CheckCheck, LayoutList } from "lucide-react";
import { useId, useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";

type Ready = Extract<SectionLayoutReport, { status: "ready" }>;

/** 版式检查只提示，不影响保存与导出；正文待复核时一并说明。 */
export function SectionLayoutPanel({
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
      "sectionDraft",
      projectId,
      chapterId,
      "layout",
      outlineConfirmationId,
    ],
    queryFn: () => window.projects.readSectionLayout(projectId, chapterId),
    enabled: open && !refreshingOutline,
  });
  const result = query.data;
  return (
    <Section
      title="版式检查"
      description="核对已采用正文的图注、段落长度和表格宽度。只提示，不阻止保存或导出。"
      actions={
        <Button
          size="sm"
          icon={LayoutList}
          aria-expanded={open}
          aria-controls={region}
          onClick={() => setOpen(!open)}
        >
          {open ? "收起检查" : "检查版式"}
        </Button>
      }
    >
      <div id={region} hidden={!open}>
        {open &&
          (refreshingOutline || query.isFetching || query.isPending ? (
            <p role="status" className="text-sm text-fg-muted">
              正在核对本节版式…
            </p>
          ) : query.isError ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-stale-fg">
                暂时无法读取本节正文。
              </p>
              <Button size="sm" onClick={() => void query.refetch()}>
                重试
              </Button>
            </div>
          ) : result?.status === "no_body" ? (
            <p role="status" className="text-sm text-fg-muted">
              本节尚未采用正文，采用后再检查版式。
            </p>
          ) : result ? (
            <LayoutDetails result={result} />
          ) : null)}
      </div>
      {!open && (
        <p className="text-xs text-fg-muted">
          按图注、段落长度和表格宽度给出可读性提示。
        </p>
      )}
    </Section>
  );
}

function LayoutDetails({ result }: { result: Ready }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {result.needsReview ? (
          <Badge tone="stale">正文待复核</Badge>
        ) : (
          <Badge tone="neutral">已采用正文</Badge>
        )}
        <p className="min-w-0 break-words text-sm font-medium text-fg">
          {result.chapterTitle}
        </p>
        <p className="text-xs text-fg-muted">共 {result.blocks} 个区块</p>
      </div>
      {result.needsReview && (
        <p role="status" className="text-sm text-stale-fg">
          正文依据已变化，下面按当前正文检查，复核后再导出版式才是最终结果。
        </p>
      )}
      {result.issues.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-fg">
          <CheckCheck aria-hidden className="size-4 text-done-fg" />
          未发现版式问题。
        </p>
      ) : (
        <ul aria-label="版式提示" className="space-y-2">
          {result.issues.map(({ code, message }) => (
            <li
              key={code}
              className="rounded-md border border-line px-3 py-2 text-sm text-fg"
            >
              {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
