import { businessFillOptions } from "../../../../queries/businessFill";
import { PricingImport } from "./PricingImport";
import type { PricingItem } from "@chengtou/contracts";
import { formatFen } from "@chengtou/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { DataTable, type Column } from "../../../../components/DataTable";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input } from "../../../../components/Input";
import { pricingOptions } from "../../../../queries/pricing";

type Props = {
  projectId: string;
  demo: boolean;
  onChanged: () => Promise<unknown> | void;
};

type ItemForm = {
  id?: string;
  name: string;
  spec: string;
  unit: string;
  quantity: string;
  unitPrice: string;
};

type DeclaredForm = {
  declaredTotal: string;
  declaredTotalCn: string;
  taxNote: string;
};

const EMPTY_ITEM: ItemForm = {
  name: "",
  spec: "",
  unit: "",
  quantity: "",
  unitPrice: "",
};

const SOURCE_LABEL: Record<string, string> = {
  user: "人工",
  tender: "招标文件",
  ai: "AI 候选",
};

/** 报价（M2-03-01/02）：数字由人工录入，程序只算合计、大写与一致性。 */
export function PricingPanel({ projectId, demo, onChanged }: Props) {
  const client = useQueryClient();
  const options = pricingOptions(projectId);
  const state = useQuery(options);
  const [importing, setImporting] = useState(false);
  const [itemForm, setItemForm] = useState<ItemForm | null>(null);
  const [declaredForm, setDeclaredForm] = useState<DeclaredForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function closeForm() {
    setError("");
    setItemForm(null);
    setDeclaredForm(null);
  }
  const unavailable = demo ? "演示模式仅供预览" : undefined;

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: options.queryKey });
    await client.invalidateQueries({
      queryKey: businessFillOptions(projectId).queryKey,
    });
    await onChanged();
  };

  async function act(call: () => Promise<unknown>, close?: () => void) {
    setBusy(true);
    setError("");
    try {
      await call();
      await refresh();
      close?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const failure = error || state.error?.message;
  const alert = failure && (
    <div role="alert" className="text-sm text-failed-fg">
      {failure}
    </div>
  );
  const data = state.data;
  const summary = data?.summary;
  const issues = data?.issues ?? [];
  const columns: Column<PricingItem>[] = [
    {
      key: "name",
      header: "分项",
      width: "w-40",
      render: (item) => <span title={item.name}>{item.name}</span>,
    },
    { key: "spec", header: "规格", render: (item) => item.spec ?? "—" },
    {
      key: "unit",
      header: "单位",
      width: "w-20",
      render: (item) => item.unit ?? "—",
    },
    {
      key: "quantity",
      header: "数量",
      width: "w-24",
      align: "right",
      render: (item) => item.quantity ?? "—",
    },
    {
      key: "unitPrice",
      header: "单价（元）",
      width: "w-28",
      align: "right",
      render: (item) => item.unitPrice ?? "—",
    },
    {
      key: "amount",
      header: "金额（元）",
      width: "w-28",
      align: "right",
      render: (item) =>
        item.amountFen === null ? (
          <span className="text-failed-fg">待补</span>
        ) : (
          formatFen(item.amountFen)
        ),
    },
    {
      key: "source",
      header: "来源",
      width: "w-24",
      render: (item) => SOURCE_LABEL[item.source] ?? item.source,
    },
    {
      key: "actions",
      header: "操作",
      width: "w-28",
      render: (item) => (
        <span className="inline-flex gap-1">
          <Button
            size="sm"
            disabled={busy}
            unavailable={unavailable}
            onClick={() =>
              setItemForm({
                id: item.id,
                name: item.name,
                spec: item.spec ?? "",
                unit: item.unit ?? "",
                quantity: item.quantity ?? "",
                unitPrice: item.unitPrice ?? "",
              })
            }
          >
            改
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            unavailable={unavailable}
            icon={Trash2}
            aria-label={`删除 ${item.name}`}
            onClick={() =>
              act(() => window.projects.deletePricingItem(projectId, item.id))
            }
          />
        </span>
      ),
    },
  ];

  return (
    <section
      role="region"
      aria-label="报价"
      className="space-y-3 rounded-md border border-line bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="size-4 text-fg-muted" strokeWidth={1.75} />
          <span className="text-sm font-medium text-fg">报价</span>
          <Badge tone={summary?.confirmedByUser ? "done" : "pending"} dot>
            {summary?.confirmedByUser ? "已确认" : "待确认"}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            icon={Plus}
            disabled={busy}
            unavailable={unavailable}
            onClick={() => setItemForm({ ...EMPTY_ITEM })}
          >
            新增分项
          </Button>
          <Button
            size="sm"
            disabled={busy || demo}
            onClick={() => setImporting(true)}
          >
            导入分项
          </Button>
          <Button
            size="sm"
            disabled={busy}
            unavailable={unavailable}
            onClick={() => {
              if (!summary) return;
              setDeclaredForm({
                declaredTotal:
                  summary.declaredTotalFen === null
                    ? ""
                    : formatFen(summary.declaredTotalFen),
                declaredTotalCn: summary.declaredTotalCn ?? "",
                taxNote: summary.taxNote ?? "",
              });
            }}
          >
            核对信息
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !data?.canConfirm}
            unavailable={unavailable}
            onClick={() => act(() => window.projects.confirmPricing(projectId))}
          >
            确认报价
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-md border border-line bg-subtle px-3 py-2 text-sm">
        <span>
          合计{" "}
          <strong className="tabular-nums">
            ¥ {formatFen(summary?.totalFen ?? 0)}
          </strong>
        </span>
        <span>
          大写 <strong>{summary?.totalCn ?? "—"}</strong>
        </span>
        {summary?.declaredTotalFen !== null &&
          summary?.declaredTotalFen !== undefined && (
            <span className="text-fg-muted">
              申报总价 ¥ {formatFen(summary.declaredTotalFen)}
            </span>
          )}
        {summary?.declaredTotalCn && (
          <span className="text-fg-muted">
            样表大写 {summary.declaredTotalCn}
          </span>
        )}
        {summary?.taxNote && (
          <span className="text-fg-muted">{summary.taxNote}</span>
        )}
      </div>

      {issues.length > 0 && (
        <ul
          role="alert"
          className="space-y-1 rounded-md border border-failed-fg/25 bg-failed-soft px-3 py-2 text-sm text-failed-fg"
        >
          {issues.map((issue, index) => (
            <li key={`${issue.kind}-${issue.fieldId ?? index}`}>
              {issue.message}
            </li>
          ))}
        </ul>
      )}
      {!itemForm && !declaredForm && alert}

      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        rowKey={(item) => item.id}
        empty="还没有报价分项，点「新增分项」录入数量与单价。"
      />
      <p className="text-xs text-fg-subtle">
        报价可导入或手工录入，分项金额、合计与中文大写由程序按十进制计算，确认后同步到明确标注投标总价的空白文本位。改动分项会撤销确认并清除自动同步的旧价，人工值保留。
      </p>

      {importing && (
        <PricingImport
          projectId={projectId}
          close={() => setImporting(false)}
          refresh={refresh}
        />
      )}
      <Dialog
        open={Boolean(itemForm)}
        onOpenChange={(open) => !open && closeForm()}
        title={itemForm?.id ? "修改报价分项" : "新增报价分项"}
        description="金额按「数量 × 单价」自动计算，不需要手填。"
        wide
        footer={
          <>
            <Button disabled={busy} onClick={() => closeForm()}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy || !itemForm?.name.trim()}
              onClick={() => {
                if (!itemForm) return;
                act(
                  () =>
                    window.projects.savePricingItem(projectId, {
                      ...(itemForm.id ? { id: itemForm.id } : {}),
                      name: itemForm.name,
                      spec: itemForm.spec,
                      unit: itemForm.unit,
                      quantity: itemForm.quantity,
                      unitPrice: itemForm.unitPrice,
                    }),
                  () => setItemForm(null),
                );
              }}
            >
              保存
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="分项名称">
            <Input
              aria-label="分项名称"
              value={itemForm?.name ?? ""}
              onChange={(event) =>
                setItemForm((form) =>
                  form ? { ...form, name: event.target.value } : form,
                )
              }
            />
          </Field>
          <Field label="规格或说明">
            <Input
              aria-label="规格或说明"
              value={itemForm?.spec ?? ""}
              onChange={(event) =>
                setItemForm((form) =>
                  form ? { ...form, spec: event.target.value } : form,
                )
              }
            />
          </Field>
          <Field label="单位">
            <Input
              aria-label="单位"
              value={itemForm?.unit ?? ""}
              onChange={(event) =>
                setItemForm((form) =>
                  form ? { ...form, unit: event.target.value } : form,
                )
              }
            />
          </Field>
          <Field label="数量" hint="十进制数字，留空表示待补">
            <Input
              aria-label="数量"
              value={itemForm?.quantity ?? ""}
              onChange={(event) =>
                setItemForm((form) =>
                  form ? { ...form, quantity: event.target.value } : form,
                )
              }
            />
          </Field>
          <Field label="单价（元）" hint="十进制数字，留空表示待补">
            <Input
              aria-label="单价"
              value={itemForm?.unitPrice ?? ""}
              onChange={(event) =>
                setItemForm((form) =>
                  form ? { ...form, unitPrice: event.target.value } : form,
                )
              }
            />
          </Field>
        </div>
        {alert}
      </Dialog>

      <Dialog
        open={Boolean(declaredForm)}
        onOpenChange={(open) => !open && closeForm()}
        title="报价核对信息"
        description="申报总价与样表大写用于和程序结果核对，不参与金额计算。"
        footer={
          <>
            <Button disabled={busy} onClick={() => closeForm()}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                if (!declaredForm) return;
                act(
                  () =>
                    window.projects.setPricingDeclared(projectId, declaredForm),
                  () => setDeclaredForm(null),
                );
              }}
            >
              保存
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="申报总价（元）" hint="留空表示不核对差额">
            <Input
              aria-label="申报总价"
              value={declaredForm?.declaredTotal ?? ""}
              onChange={(event) =>
                setDeclaredForm((form) =>
                  form ? { ...form, declaredTotal: event.target.value } : form,
                )
              }
            />
          </Field>
          <Field label="样表大写金额" hint="留空表示不核对大小写">
            <Input
              aria-label="样表大写金额"
              value={declaredForm?.declaredTotalCn ?? ""}
              onChange={(event) =>
                setDeclaredForm((form) =>
                  form
                    ? { ...form, declaredTotalCn: event.target.value }
                    : form,
                )
              }
            />
          </Field>
          <Field label="含税说明">
            <Input
              aria-label="含税说明"
              value={declaredForm?.taxNote ?? ""}
              onChange={(event) =>
                setDeclaredForm((form) =>
                  form ? { ...form, taxNote: event.target.value } : form,
                )
              }
            />
          </Field>
        </div>
        {alert}
      </Dialog>
    </section>
  );
}
