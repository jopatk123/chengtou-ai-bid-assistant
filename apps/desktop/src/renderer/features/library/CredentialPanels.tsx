import { Image } from "lucide-react";
import { DataTable } from "../../components/DataTable";
import { formatNumber } from "../../lib/format";
import type { Performance } from "../../queries/library";

const Count = ({ value }: { value: number }) => (
  <span className="inline-flex items-center gap-1 text-fg-muted">
    <Image className="size-3.5" strokeWidth={1.75} />
    {value}
  </span>
);

export function PerformanceTable({ rows }: { rows: Performance[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          key: "project",
          header: "项目名称",
          render: (row) => (
            <span className="font-medium text-fg">{row.project}</span>
          ),
        },
        {
          key: "client",
          header: "客户",
          width: "w-60",
          render: (row) => <span className="text-fg-muted">{row.client}</span>,
        },
        {
          key: "amount",
          header: "合同金额（万元）",
          width: "w-32",
          align: "right",
          render: (row) => formatNumber(row.amountWan),
        },
        {
          key: "date",
          header: "完成时间",
          width: "w-24",
          render: (row) => (
            <span className="tabular-nums">{row.completedAt}</span>
          ),
        },
        {
          key: "role",
          header: "承担角色",
          width: "w-24",
          render: (row) => row.role,
        },
        {
          key: "proofs",
          header: "证明",
          width: "w-16",
          align: "right",
          render: (row) => <Count value={row.proofs} />,
        },
      ]}
    />
  );
}
