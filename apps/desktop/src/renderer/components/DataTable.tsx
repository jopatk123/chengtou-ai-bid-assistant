import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type Column<T> = {
  key: string;
  header: ReactNode;
  /** Tailwind 宽度类，如 `w-32`；不填则占剩余宽度。 */
  width?: string;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
};

type DataTableProps<T> = {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  className?: string;
};

/** 只读数据表：表头吸顶、行悬停高亮，单元格默认单行截断。 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty = "暂无数据",
  className,
}: DataTableProps<T>) {
  return (
    <div
      className={cn(
        "overflow-auto rounded-lg border border-line bg-surface",
        className,
      )}
    >
      <table className="w-full table-fixed border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-subtle text-xs text-fg-muted">
          <tr className="h-8 border-b border-line">
            {columns.map((column) => (
              <th
                key={column.key}
                className={cn(
                  "px-3 font-medium first:pl-4 last:pr-4",
                  column.width,
                  column.align === "right" ? "text-right" : "text-left",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="selectable">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="h-10 border-b border-line last:border-b-0 hover:bg-subtle"
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    "truncate px-3 first:pl-4 last:pr-4",
                    column.align === "right" && "text-right tabular-nums",
                  )}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="py-10 text-center text-sm text-fg-subtle">{empty}</p>
      )}
    </div>
  );
}
