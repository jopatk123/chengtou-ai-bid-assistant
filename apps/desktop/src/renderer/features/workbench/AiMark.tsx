import * as Popover from "@radix-ui/react-popover";
import { Sparkles } from "lucide-react";
import { formatDateTime } from "../../lib/format";
import type { Provenance } from "../../queries/viewModels";

/** AI 生成标记：展开后显示用于哪些材料、由哪个任务生成、何时生成（功能需求 §5.1）。 */
export function AiMark({ provenance }: { provenance: Provenance }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="inline-flex h-5 items-center gap-1 rounded-sm px-1.5 text-2xs font-medium text-pending-fg transition-colors hover:bg-pending-soft"
        aria-label="查看 AI 生成来源"
      >
        <Sparkles className="size-3" strokeWidth={2} />
        AI 生成
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50 w-72 rounded-md border border-line bg-surface p-3 text-sm shadow-pop"
        >
          <dl className="grid grid-cols-[4.5em_1fr] gap-x-2 gap-y-1.5">
            <dt className="text-fg-subtle">生成任务</dt>
            <dd className="text-fg">{provenance.taskName}</dd>
            <dt className="text-fg-subtle">模型</dt>
            <dd className="font-mono text-xs text-fg">{provenance.model}</dd>
            <dt className="text-fg-subtle">生成时间</dt>
            <dd className="text-fg tabular-nums">
              {formatDateTime(provenance.createdAt)}
            </dd>
            <dt className="text-fg-subtle">输入材料</dt>
            <dd>
              <ul className="space-y-0.5 text-fg">
                {provenance.materials.map((material) => (
                  <li key={material}>{material}</li>
                ))}
              </ul>
            </dd>
          </dl>
          <div className="mt-3 border-t border-line pt-2 text-xs text-fg-subtle">
            完整请求与响应可在底部面板「AI 调用」中查看。
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
