import { FolderOpen, RotateCcw, SearchCode } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { IconButton } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { formatDateTime, formatNumber } from "../../../../lib/format";
import type { ExportRecord } from "../../../../queries/export";
import { notYet } from "../../../shared/labels";

export function ExportHistory({ records }: { records: ExportRecord[] }) {
  return (
    <Section
      title="导出记录"
      description="每次导出对应一个冻结快照，可从记录重导或查看失败现场。"
      flush
    >
      {records.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-fg-subtle">
          还没有导出过。
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {records.map((record) => (
            <li key={record.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={record.status === "succeeded" ? "done" : "failed"}
                    dot
                  >
                    {record.status === "succeeded" ? "成功" : "失败"}
                  </Badge>
                  <span className="text-sm font-medium text-fg">
                    {record.kind === "draft" ? "草稿" : "定稿"}
                  </span>
                  <span className="font-mono text-2xs text-fg-subtle">
                    {record.snapshotId}
                  </span>
                  {!record.current && <Badge outline>较早版本</Badge>}
                  <span className="ml-auto text-xs text-fg-subtle tabular-nums">
                    {formatDateTime(record.startedAt)}
                  </span>
                </div>
                {record.fileName && (
                  <p className="selectable mt-1 truncate text-sm text-fg">
                    {record.fileName}
                  </p>
                )}
                {record.status === "succeeded" && (
                  <p className="mt-0.5 text-xs text-fg-muted tabular-nums">
                    {formatNumber(record.words ?? 0)} 字 · 待填写{" "}
                    {record.placeholders} 处 · 警告 {record.warnings} 条 ·{" "}
                    {record.pageStatus === "measured"
                      ? `${record.pages} 页`
                      : "页数待在 WPS 更新域后核实"}
                  </p>
                )}
                {record.error && (
                  <p className="mt-1 text-xs text-failed-fg">{record.error}</p>
                )}
              </div>
              <div className="flex shrink-0 gap-0.5">
                {record.status === "succeeded" ? (
                  <IconButton
                    size="sm"
                    icon={FolderOpen}
                    label="打开文件"
                    unavailable={notYet("M1-07-06")}
                  />
                ) : (
                  <IconButton
                    size="sm"
                    icon={SearchCode}
                    label="查看失败现场"
                    unavailable={notYet("M2-04-04")}
                  />
                )}
                <IconButton
                  size="sm"
                  icon={RotateCcw}
                  label="按此快照重导"
                  unavailable={notYet("M1-07-04")}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
