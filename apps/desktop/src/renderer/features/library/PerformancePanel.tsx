import type {
  LibraryAsset,
  LibraryPerformance,
  SaveLibraryPerformanceRequest,
  SaveLibraryPerformanceResult,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Image as ImageIcon, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Dialog } from "../../components/Dialog";
import { Notice } from "../../components/Notice";
import { formatNumber } from "../../lib/format";
import { isDemoMode } from "../../queries/dataSource";
import { AssetCheckList } from "./AssetCheckList";
import { LabeledInput, LabeledTextarea } from "./FormFields";

const INVALID_MESSAGE: Record<
  Extract<SaveLibraryPerformanceResult, { status: "invalid" }>["reason"],
  string
> = {
  malformed: "保存请求无效，请重试。",
  name_required: "请填写项目名称。",
  field_too_long: "填写内容超出长度限制。",
  number_invalid: "合同金额需为不小于 0 的数字。",
  date_invalid: "完成时间需为「年-月」格式。",
  list_invalid: "证明图片数量超出上限。",
  unknown_asset: "关联的证明图片已不存在，请重新选择。",
};

type Message = { tone: "info" | "failed" | "stale"; text: string };

type Draft = {
  projectName: string;
  clientName: string;
  amountWan: string;
  completedAt: string;
  role: string;
  proofAssetIds: string[];
  description: string;
};

function initialDraft(performance: LibraryPerformance | null): Draft {
  return {
    projectName: performance?.projectName ?? "",
    clientName: performance?.clientName ?? "",
    amountWan:
      performance?.amountWan === null || performance?.amountWan === undefined
        ? ""
        : String(performance.amountWan),
    completedAt: performance?.completedAt ?? "",
    role: performance?.role ?? "",
    proofAssetIds: performance?.proofAssetIds ?? [],
    description: performance?.description ?? "",
  };
}

function toRequest(
  draft: Draft,
  id: string | undefined,
): SaveLibraryPerformanceRequest {
  return {
    ...(id ? { id } : {}),
    projectName: draft.projectName,
    clientName: draft.clientName || null,
    amountWan: draft.amountWan.trim() ? Number(draft.amountWan) : null,
    completedAt: draft.completedAt || null,
    role: draft.role || null,
    proofAssetIds: draft.proofAssetIds,
    description: draft.description || null,
  };
}

type Filter = {
  from: string;
  to: string;
  minAmount: string;
  maxAmount: string;
};

const NO_FILTER: Filter = { from: "", to: "", minAmount: "", maxAmount: "" };

/** 时间与金额都按闭区间筛选；未填写对应字段的条目在筛选生效时不计入。 */
function matchesFilter(row: LibraryPerformance, filter: Filter): boolean {
  if (filter.from || filter.to) {
    if (!row.completedAt) return false;
    if (filter.from && row.completedAt < filter.from) return false;
    if (filter.to && row.completedAt > filter.to) return false;
  }
  if (filter.minAmount || filter.maxAmount) {
    if (row.amountWan === null) return false;
    if (filter.minAmount && row.amountWan < Number(filter.minAmount))
      return false;
    if (filter.maxAmount && row.amountWan > Number(filter.maxAmount))
      return false;
  }
  return true;
}

function PerformanceForm({
  performance,
  assets,
  onClose,
}: {
  performance: LibraryPerformance | null;
  assets: LibraryAsset[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => initialDraft(performance));
  const save = useMutation({
    mutationFn: (request: SaveLibraryPerformanceRequest) =>
      window.library.savePerformance(request),
    onSuccess(result) {
      if (result.status !== "saved") return;
      void client.invalidateQueries({ queryKey: ["library"] });
      onClose();
    },
  });
  const problem = save.isError
    ? "暂时无法保存业绩，请重试。"
    : save.data?.status === "invalid"
      ? INVALID_MESSAGE[save.data.reason]
      : save.data?.status === "not_found"
        ? "业绩已不存在，请关闭后重新新增。"
        : undefined;

  function toggleAsset(assetId: string, checked: boolean) {
    setDraft((current) => ({
      ...current,
      proofAssetIds: checked
        ? [...current.proofAssetIds, assetId]
        : current.proofAssetIds.filter((id) => id !== assetId),
    }));
  }

  return (
    <div className="space-y-4">
      <LabeledInput
        id="performance-project"
        label="项目名称"
        value={draft.projectName}
        onChange={(projectName) =>
          setDraft((current) => ({ ...current, projectName }))
        }
      />
      <LabeledInput
        id="performance-client"
        label="客户"
        value={draft.clientName}
        onChange={(clientName) =>
          setDraft((current) => ({ ...current, clientName }))
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <LabeledInput
          id="performance-amount"
          label="合同金额（万元）"
          type="number"
          value={draft.amountWan}
          onChange={(amountWan) =>
            setDraft((current) => ({ ...current, amountWan }))
          }
        />
        <LabeledInput
          id="performance-completed"
          label="完成时间"
          type="month"
          value={draft.completedAt}
          onChange={(completedAt) =>
            setDraft((current) => ({ ...current, completedAt }))
          }
        />
      </div>
      <LabeledInput
        id="performance-role"
        label="承担角色"
        value={draft.role}
        onChange={(role) => setDraft((current) => ({ ...current, role }))}
      />
      <LabeledTextarea
        id="performance-description"
        label="说明"
        value={draft.description}
        onChange={(description) =>
          setDraft((current) => ({ ...current, description }))
        }
      />
      <AssetCheckList
        label="证明图片"
        assets={assets}
        selected={draft.proofAssetIds}
        onToggle={toggleAsset}
      />
      {problem && (
        <p role="alert" className="text-sm text-failed-fg">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <Button onClick={onClose}>取消</Button>
        <Button
          variant="primary"
          disabled={save.isPending}
          onClick={() => save.mutate(toRequest(draft, performance?.id))}
        >
          保存
        </Button>
      </div>
    </div>
  );
}

function PerformanceEditor({
  open,
  performance,
  assets,
  onOpenChange,
}: {
  open: boolean;
  performance: LibraryPerformance | null;
  assets: LibraryAsset[];
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={performance ? "编辑业绩" : "新增业绩"}
      description="业绩保存在本机资料库，项目只记录引用；关联的证明图片不会被复制。"
    >
      {open && (
        <PerformanceForm
          performance={performance}
          assets={assets}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

/** 业绩（FR-LIB-04）：维护条目、关联证明图片，并按完成时间和合同金额筛选。 */
export function PerformancePanel({
  rows,
  assets,
}: {
  rows: LibraryPerformance[];
  assets: LibraryAsset[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<LibraryPerformance | null>(null);
  const [creating, setCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LibraryPerformance | null>(
    null,
  );
  const [message, setMessage] = useState<Message | null>(null);
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const remove = useMutation({
    mutationFn: (performanceId: string) =>
      window.library.deletePerformance(performanceId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status === "deleted") {
        setMessage(null);
        void client.invalidateQueries({ queryKey: ["library"] });
      } else {
        setMessage({ tone: "failed", text: "业绩已不存在。" });
      }
    },
  });

  const filtering =
    Boolean(filter.from) ||
    Boolean(filter.to) ||
    Boolean(filter.minAmount) ||
    Boolean(filter.maxAmount);
  const visible = rows.filter((row) => matchesFilter(row, filter));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 items-end gap-3">
        <LabeledInput
          id="performance-filter-from"
          label="完成时间起"
          type="month"
          value={filter.from}
          onChange={(from) => setFilter((current) => ({ ...current, from }))}
        />
        <LabeledInput
          id="performance-filter-to"
          label="完成时间止"
          type="month"
          value={filter.to}
          onChange={(to) => setFilter((current) => ({ ...current, to }))}
        />
        <LabeledInput
          id="performance-filter-min"
          label="金额下限（万元）"
          type="number"
          value={filter.minAmount}
          onChange={(minAmount) =>
            setFilter((current) => ({ ...current, minAmount }))
          }
        />
        <LabeledInput
          id="performance-filter-max"
          label="金额上限（万元）"
          type="number"
          value={filter.maxAmount}
          onChange={(maxAmount) =>
            setFilter((current) => ({ ...current, maxAmount }))
          }
        />
      </div>
      {!isDemoMode && (
        <div className="flex justify-end gap-2">
          {filtering && (
            <Button onClick={() => setFilter(NO_FILTER)}>重置筛选</Button>
          )}
          <Button icon={Plus} onClick={() => setCreating(true)}>
            新增业绩
          </Button>
        </div>
      )}
      {message && (
        <Notice tone={message.tone} icon={CircleAlert}>
          {message.text}
        </Notice>
      )}
      <DataTable
        rows={visible}
        rowKey={(row) => row.id}
        empty={rows.length === 0 ? "还没有业绩" : "没有符合筛选条件的业绩"}
        columns={[
          {
            key: "project",
            header: "项目名称",
            render: (row) => (
              <span className="font-medium text-fg">{row.projectName}</span>
            ),
          },
          {
            key: "client",
            header: "客户",
            width: "w-56",
            render: (row) =>
              row.clientName ? (
                <span className="text-fg-muted">{row.clientName}</span>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
          },
          {
            key: "amount",
            header: "合同金额（万元）",
            width: "w-32",
            align: "right",
            render: (row) =>
              row.amountWan === null ? (
                <span className="text-fg-subtle">未填写</span>
              ) : (
                formatNumber(row.amountWan)
              ),
          },
          {
            key: "completed",
            header: "完成时间",
            width: "w-24",
            render: (row) =>
              row.completedAt ? (
                <span className="tabular-nums">{row.completedAt}</span>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
          },
          {
            key: "role",
            header: "承担角色",
            width: "w-24",
            render: (row) =>
              row.role ? (
                row.role
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
          },
          {
            key: "proofs",
            header: "证明",
            width: "w-16",
            align: "right",
            render: (row) => (
              <span className="inline-flex items-center gap-1 text-fg-muted">
                <ImageIcon className="size-3.5" strokeWidth={1.75} />
                {row.proofAssetIds.length}
              </span>
            ),
          },
          ...(isDemoMode
            ? []
            : [
                {
                  key: "actions",
                  header: "操作",
                  width: "w-32",
                  align: "right" as const,
                  render: (row: LibraryPerformance) => (
                    <span className="flex justify-end gap-1.5">
                      <Button size="sm" onClick={() => setEditing(row)}>
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        icon={Trash2}
                        onClick={() => setPendingDelete(row)}
                      >
                        删除
                      </Button>
                    </span>
                  ),
                },
              ]),
        ]}
      />
      {!isDemoMode && (
        <>
          <PerformanceEditor
            open={creating || editing !== null}
            performance={editing}
            assets={assets}
            onOpenChange={(open) => {
              if (open) return;
              setCreating(false);
              setEditing(null);
            }}
          />
          <Dialog
            open={pendingDelete !== null}
            onOpenChange={(open) => !open && setPendingDelete(null)}
            title="删除业绩"
            description="业绩从本机资料库移除，关联的证明图片保留。"
            footer={
              <>
                <Button onClick={() => setPendingDelete(null)}>取消</Button>
                <Button
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() =>
                    pendingDelete && remove.mutate(pendingDelete.id)
                  }
                >
                  删除
                </Button>
              </>
            }
          >
            <p className="text-sm text-fg">
              确认删除「{pendingDelete?.projectName}」？
            </p>
          </Dialog>
        </>
      )}
    </div>
  );
}
