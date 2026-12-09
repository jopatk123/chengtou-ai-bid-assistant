import { AlertOctagon, Clock3, Image, Workflow } from "lucide-react";
import { cn } from "../../../../lib/cn";
import type {
  AssetStatus,
  ContentBlock,
  FigureGeneration,
  FigureSize,
} from "../../../../queries/writing";

export const GENERATION_META: Record<
  FigureGeneration,
  { label: string; icon: typeof Image }
> = {
  ai_image: { label: "AI 图片", icon: Image },
  mermaid: { label: "Mermaid", icon: Workflow },
};

export const SIZE_LABEL: Record<FigureSize, string> = {
  square: "方图",
  wide: "横图",
  tall: "竖图",
  panorama: "通栏",
};

export const ASPECT: Record<FigureSize, string> = {
  square: "aspect-square max-w-xs",
  wide: "aspect-[16/9] max-w-xl",
  tall: "aspect-[3/4] max-w-60",
  panorama: "aspect-[21/9] w-full",
};

/** 以文档版式展示正文块；版式最终由导出样式模板决定，这里只示意结构。 */
export function ChapterBody({ blocks }: { blocks: ContentBlock[] }) {
  return (
    <div className="selectable space-y-4 text-md leading-[1.9] text-fg">
      {blocks.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </div>
  );
}

function Block({ block }: { block: ContentBlock }) {
  switch (block.kind) {
    case "p":
      return <p className="indent-[2em]">{block.text}</p>;
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List
          className={cn(
            "space-y-1 pl-[2em]",
            block.ordered ? "list-decimal" : "list-disc",
          )}
        >
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </List>
      );
    }
    case "table":
      return (
        <table className="w-full border-collapse text-sm leading-normal">
          <caption className="pb-1.5 text-sm font-semibold text-fg">
            {block.caption}
          </caption>
          <thead className="bg-subtle">
            <tr>
              {block.head.map((cell) => (
                <th
                  key={cell}
                  scope="col"
                  className="border border-line-strong px-3 py-1.5 font-semibold"
                >
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row) => (
              <tr key={row.join("|")}>
                {row.map((cell, index) => (
                  <td
                    key={index}
                    className="border border-line-strong px-3 py-1.5 text-center"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "figure":
      return (
        <figure className="flex flex-col items-center gap-1.5">
          <FigurePlaceholder
            generation={block.generation}
            size={block.size}
            status={block.status}
            prompt={block.prompt}
          />
          <figcaption className="text-sm text-fg-muted">
            {block.caption}
          </figcaption>
        </figure>
      );
  }
}

const STATUS_ICON = { pending: Clock3, failed: AlertOctagon } as const;

/** 演示与外壳阶段没有真实图片资源，按比例和状态画占位。 */
export function FigurePlaceholder({
  generation,
  size,
  status,
  prompt,
  className,
}: {
  generation: FigureGeneration;
  size: FigureSize;
  status: AssetStatus;
  prompt?: string;
  className?: string;
}) {
  const Icon =
    status === "ready" ? GENERATION_META[generation].icon : STATUS_ICON[status];
  return (
    <div
      className={cn(
        "flex w-full flex-col items-center justify-center gap-2 rounded-md border p-4 text-center",
        status === "ready" &&
          "border-line bg-linear-to-br from-accent-soft to-subtle text-accent-text",
        status === "pending" &&
          "border-dashed border-line-strong bg-subtle text-fg-subtle",
        status === "failed" &&
          "border-dashed border-failed-fg/40 bg-failed-soft text-failed-fg",
        ASPECT[size],
        className,
      )}
    >
      <Icon className="size-6 opacity-80" strokeWidth={1.5} />
      <span className="text-xs font-medium">
        {status === "ready"
          ? `${GENERATION_META[generation].label} · ${SIZE_LABEL[size]}`
          : status === "pending"
            ? "待生成"
            : "生成失败"}
      </span>
      {prompt && (
        <span className="line-clamp-2 max-w-md text-2xs leading-snug opacity-75">
          {prompt}
        </span>
      )}
    </div>
  );
}
