import { ImageOff, RotateCcw, Replace, Trash2 } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { IconButton } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import type { AssetStatus, FigureAsset } from "../../../../queries/writing";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { notYet } from "../../../shared/labels";
import { GENERATION_META } from "../../../shared/labels";
import { FigurePlaceholder } from "./ChapterBody";

const STATUS_META: Record<
  AssetStatus,
  { label: string; tone: "done" | "neutral" | "failed" }
> = {
  ready: { label: "已完成", tone: "done" },
  pending: { label: "待生成", tone: "neutral" },
  failed: { label: "失败", tone: "failed" },
};

/** 图片资源管理（FR-WRT-17）：查看来源与状态，替换、重新生成、删除。 */
export function AssetsView({
  assets,
  titles,
  onOpenNode,
}: {
  assets: FigureAsset[];
  titles: Map<string, string>;
  onOpenNode: () => void;
}) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  if (assets.length === 0) {
    return (
      <EmptyState
        icon={ImageOff}
        title="还没有配图"
        description="写作计划判断适合配图的小节，会在生成正文后排队生成图片。"
        className="h-full"
      />
    );
  }
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4 p-5">
      {assets.map((asset) => {
        const status = STATUS_META[asset.status];
        return (
          <article
            key={asset.id}
            className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface"
          >
            <div className="flex aspect-[16/10] items-center justify-center bg-subtle p-3">
              <FigurePlaceholder
                generation={asset.generation}
                size={asset.size}
                status={asset.status}
                className="max-h-full max-w-full"
              />
            </div>
            <div className="flex flex-1 flex-col gap-1 border-t border-line px-3 py-2.5">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
                  {asset.caption}
                </span>
                <Badge tone={status.tone}>{status.label}</Badge>
              </div>
              <button
                type="button"
                onClick={() => {
                  selectNode(asset.nodeId);
                  onOpenNode();
                }}
                className="truncate text-left text-xs text-fg-subtle hover:text-accent-text"
              >
                {titles.get(asset.nodeId)}
              </button>
              <div className="text-2xs text-fg-subtle">
                {GENERATION_META[asset.generation].label}
                {asset.model && ` · ${asset.model}`}
              </div>
              {asset.error && (
                <p className="text-xs text-failed-fg">{asset.error}</p>
              )}
              <div className="mt-auto flex justify-end gap-0.5 pt-1">
                <IconButton
                  size="sm"
                  icon={RotateCcw}
                  label="重新生成"
                  unavailable={notYet("M1-06-02")}
                />
                <IconButton
                  size="sm"
                  icon={Replace}
                  label="替换图片"
                  unavailable={notYet("M1-06-04")}
                />
                <IconButton
                  size="sm"
                  icon={Trash2}
                  label="删除"
                  unavailable={notYet("M1-06-04")}
                />
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
