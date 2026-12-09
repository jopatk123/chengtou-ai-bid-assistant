import { Image, Link2 } from "lucide-react";
import { Badge } from "../../components/Badge";
import { DataTable } from "../../components/DataTable";
import { daysUntil, formatBytes, formatNumber } from "../../lib/format";
import type {
  Certificate,
  Employee,
  LibraryImage,
  Performance,
} from "../../queries/library";
import { Sensitive } from "./Sensitive";

const EXPIRY_WARNING_DAYS = 90;

function Expiry({ date }: { date: string | null }) {
  if (!date) return <span className="text-fg-subtle">长期</span>;
  const days = daysUntil(`${date}T23:59:59+08:00`);
  return (
    <span className="flex items-center gap-2">
      <span className="tabular-nums">{date}</span>
      {days < 0 ? (
        <Badge tone="failed">已过期</Badge>
      ) : days <= EXPIRY_WARNING_DAYS ? (
        <Badge tone="stale">剩 {days} 天</Badge>
      ) : null}
    </span>
  );
}

const Count = ({ value }: { value: number }) => (
  <span className="inline-flex items-center gap-1 text-fg-muted">
    <Image className="size-3.5" strokeWidth={1.75} />
    {value}
  </span>
);

export function CertificateTable({ rows }: { rows: Certificate[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          key: "name",
          header: "证书名称",
          render: (row) => (
            <span className="font-medium text-fg">{row.name}</span>
          ),
        },
        {
          key: "number",
          header: "编号",
          width: "w-48",
          render: (row) => (
            <span className="font-mono text-xs text-fg-muted">
              {row.number}
            </span>
          ),
        },
        {
          key: "issuer",
          header: "发证机关",
          width: "w-48",
          render: (row) => <span className="text-fg-muted">{row.issuer}</span>,
        },
        {
          key: "valid",
          header: "有效期至",
          width: "w-44",
          render: (row) => <Expiry date={row.validUntil} />,
        },
        {
          key: "images",
          header: "图片",
          width: "w-16",
          align: "right",
          render: (row) => <Count value={row.images} />,
        },
      ]}
    />
  );
}

export function EmployeeTable({ rows }: { rows: Employee[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          key: "name",
          header: "姓名",
          width: "w-24",
          render: (row) => (
            <span className="font-medium text-fg">{row.name}</span>
          ),
        },
        {
          key: "role",
          header: "角色",
          width: "w-28",
          render: (row) => <Badge tone="accent">{row.role}</Badge>,
        },
        {
          key: "title",
          header: "职称 · 学历 · 专业",
          render: (row) => (
            <span className="text-fg-muted">{`${row.title} · ${row.education} · ${row.major}`}</span>
          ),
        },
        {
          key: "certs",
          header: "证书",
          width: "w-64",
          render: (row) => (
            <span className="flex gap-1 overflow-hidden">
              {row.certificates.map((cert) => (
                <Badge key={cert} outline>
                  {cert}
                </Badge>
              ))}
            </span>
          ),
        },
        {
          key: "phone",
          header: "联系方式",
          width: "w-36",
          render: (row) => <Sensitive value={row.phone} />,
        },
        {
          key: "photo",
          header: "照片",
          width: "w-14",
          render: (row) =>
            row.hasPhoto ? "有" : <span className="text-stale-fg">缺</span>,
        },
      ]}
    />
  );
}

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

export function ImageTable({ rows }: { rows: LibraryImage[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          key: "name",
          header: "文件",
          render: (row) => (
            <span className="font-medium text-fg">{row.name}</span>
          ),
        },
        {
          key: "category",
          header: "分类",
          width: "w-28",
          render: (row) => row.category,
        },
        {
          key: "tags",
          header: "标签",
          width: "w-48",
          render: (row) => (
            <span className="flex gap-1">
              {row.tags.map((tag) => (
                <Badge key={tag}>{tag}</Badge>
              ))}
            </span>
          ),
        },
        {
          key: "size",
          header: "大小",
          width: "w-24",
          align: "right",
          render: (row) => formatBytes(row.sizeBytes),
        },
        {
          key: "refs",
          header: "引用",
          width: "w-24",
          align: "right",
          render: (row) =>
            row.references ? (
              <span className="inline-flex items-center gap-1 text-fg-muted">
                <Link2 className="size-3.5" strokeWidth={1.75} />
                {row.references} 处
              </span>
            ) : (
              <span className="text-fg-subtle">未引用</span>
            ),
        },
      ]}
    />
  );
}
