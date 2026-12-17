import { Quote } from "lucide-react";
import type { SourceTarget } from "../../queries/viewModels";
import { useWorkbenchUi } from "../../stores/workbench";

/** 原文出处标签：点击后在右侧参考区定位并高亮对应原文块。 */
export function SourceRef({ target }: { target: SourceTarget }) {
  const revealSource = useWorkbenchUi((state) => state.revealSource);
  const label =
    target.row === undefined || /· 行 [0-9]+$/u.test(target.label)
      ? target.label
      : target.label + " · 行 " + target.row;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        revealSource(target);
      }}
      title={label}
      className="inline-flex h-5 max-w-full min-w-0 items-center gap-1 rounded-sm border border-line bg-subtle px-1.5 align-middle text-2xs font-medium text-fg-muted transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent-text"
    >
      <Quote className="size-2.5 shrink-0" strokeWidth={2.25} />
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}
