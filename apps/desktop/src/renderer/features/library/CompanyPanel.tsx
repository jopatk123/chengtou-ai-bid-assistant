import type { LibraryCompanyProfile } from "@chengtou/contracts";
import { PencilLine } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../components/Button";
import { Section } from "../../components/Panel";
import { cn } from "../../lib/cn";
import { formatDateTime } from "../../lib/format";
import { isDemoMode } from "../../queries/dataSource";
import { Sensitive } from "./Sensitive";

export function CompanyPanel({
  company,
  onEdit,
}: {
  company: LibraryCompanyProfile;
  onEdit: () => void;
}) {
  const fields: [string, ReactNode, boolean][] = [
    ["企业名称", company.name, true],
    [
      "统一社会信用代码",
      <Sensitive value={company.creditCode} />,
      Boolean(company.creditCode),
    ],
    [
      "法定代表人",
      company.legalRepresentative,
      Boolean(company.legalRepresentative),
    ],
    ["注册地址", company.address, Boolean(company.address)],
    ["联系人", company.contactPerson, Boolean(company.contactPerson)],
    ["联系电话", <Sensitive value={company.phone} />, Boolean(company.phone)],
    ["电子邮箱", <Sensitive value={company.email} />, Boolean(company.email)],
    ["开户银行", <Sensitive value={company.bank} />, Boolean(company.bank)],
    [
      "银行账号",
      <Sensitive value={company.bankAccount} />,
      Boolean(company.bankAccount),
    ],
  ];
  const filled = fields.filter(([, , ok]) => ok).length;
  return (
    <Section
      title="企业基本信息"
      description={`更新于 ${formatDateTime(company.updatedAt)}`}
      actions={
        <>
          <span className="text-xs text-fg-subtle">
            完整度{" "}
            <span
              className={cn(
                "font-semibold tabular-nums",
                filled === fields.length ? "text-done-fg" : "text-stale-fg",
              )}
            >
              {filled}/{fields.length}
            </span>
          </span>
          <Button
            size="sm"
            icon={PencilLine}
            unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
            onClick={onEdit}
          >
            编辑
          </Button>
        </>
      }
      className="max-w-3xl"
      flush
    >
      <dl className="selectable grid grid-cols-[9rem_1fr] text-sm [&>div:last-child>*]:border-b-0">
        {fields.map(([label, value, ok]) => (
          <div key={label} className="contents">
            <dt className="border-b border-line bg-subtle px-4 py-2.5 text-fg-muted">
              {label}
            </dt>
            <dd className="border-b border-line px-4 py-2.5 text-fg">
              {ok ? value : <span className="text-stale-fg">未填写</span>}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
