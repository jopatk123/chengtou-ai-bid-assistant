import { PanelHeader } from "../../../../components/Panel";
import type { AnalysisItem } from "../../../../queries/viewModels";

export function ReportContents({ items }: { items: AnalysisItem[] }) {
  const links = [{ key: "report", title: "AI 检查报告" }, ...items];
  return (
    <nav aria-label="报告目录" className="h-full overflow-auto bg-surface">
      <PanelHeader title="报告目录" />
      <div className="p-2">
        {links.map(({ key, title }, index) => (
          <button
            key={key}
            type="button"
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-fg hover:bg-subtle focus-visible:bg-accent-soft"
            onClick={() =>
              document.getElementById("analysis-" + key)?.scrollIntoView()
            }
          >
            <span className="text-xs tabular-nums text-fg-subtle">
              {String(index + 1).padStart(2, "0")}
            </span>
            {title}
          </button>
        ))}
      </div>
    </nav>
  );
}
