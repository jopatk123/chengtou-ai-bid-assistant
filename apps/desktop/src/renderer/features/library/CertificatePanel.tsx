import type {
  LibraryAsset,
  LibraryCertificate,
  SaveLibraryCertificateRequest,
  SaveLibraryCertificateResult,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  ExternalLink,
  Image as ImageIcon,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Dialog } from "../../components/Dialog";
import { Input } from "../../components/Input";
import { Notice } from "../../components/Notice";
import { daysUntil } from "../../lib/format";
import { isDemoMode } from "../../queries/dataSource";

const EXPIRY_WARNING_DAYS = 90;

const INVALID_MESSAGE: Record<
  Extract<SaveLibraryCertificateResult, { status: "invalid" }>["reason"],
  string
> = {
  malformed: "保存请求无效，请重试。",
  name_required: "请填写证书名称。",
  field_too_long: "填写内容超出长度限制。",
  date_invalid: "有效期需为有效日期，且起始日期不晚于截止日期。",
  list_invalid: "关联图片数量超出上限。",
  unknown_asset: "关联的图片已不存在，请重新选择。",
};

type Message = { tone: "info" | "failed" | "stale"; text: string };

type Draft = {
  name: string;
  number: string;
  issuer: string;
  validFrom: string;
  validUntil: string;
  category: string;
  notes: string;
  imageAssetIds: string[];
};

function initialDraft(certificate: LibraryCertificate | null): Draft {
  return {
    name: certificate?.name ?? "",
    number: certificate?.number ?? "",
    issuer: certificate?.issuer ?? "",
    validFrom: certificate?.validFrom ?? "",
    validUntil: certificate?.validUntil ?? "",
    category: certificate?.category ?? "",
    notes: certificate?.notes ?? "",
    imageAssetIds: certificate?.imageAssetIds ?? [],
  };
}

function toRequest(
  draft: Draft,
  id: string | undefined,
): SaveLibraryCertificateRequest {
  return {
    ...(id ? { id } : {}),
    name: draft.name,
    number: draft.number || null,
    issuer: draft.issuer || null,
    validFrom: draft.validFrom || null,
    validUntil: draft.validUntil || null,
    category: draft.category || null,
    notes: draft.notes || null,
    imageAssetIds: draft.imageAssetIds,
  };
}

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

function PlainField({
  id,
  label,
  type = "text",
  value,
  onChange,
}: {
  id: string;
  label: string;
  type?: "text" | "date";
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
      </label>
      <Input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

function CertificateForm({
  certificate,
  assets,
  onClose,
}: {
  certificate: LibraryCertificate | null;
  assets: LibraryAsset[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => initialDraft(certificate));
  const save = useMutation({
    mutationFn: (request: SaveLibraryCertificateRequest) =>
      window.library.saveCertificate(request),
    onSuccess(result) {
      if (result.status !== "saved") return;
      void client.invalidateQueries({ queryKey: ["library"] });
      onClose();
    },
  });
  const problem = save.isError
    ? "暂时无法保存证书，请重试。"
    : save.data?.status === "invalid"
      ? INVALID_MESSAGE[save.data.reason]
      : save.data?.status === "not_found"
        ? "证书已不存在，请关闭后重新新增。"
        : undefined;
  const [openFailed, setOpenFailed] = useState(false);
  const open = useMutation({
    mutationFn: (assetId: string) => window.library.openAsset(assetId),
    onSuccess: () => setOpenFailed(false),
    onError: () => setOpenFailed(true),
  });

  function toggleAsset(assetId: string, checked: boolean) {
    setDraft((current) => ({
      ...current,
      imageAssetIds: checked
        ? [...current.imageAssetIds, assetId]
        : current.imageAssetIds.filter((id) => id !== assetId),
    }));
  }

  return (
    <div className="space-y-4">
      <PlainField
        id="certificate-name"
        label="证书名称"
        value={draft.name}
        onChange={(name) => setDraft((current) => ({ ...current, name }))}
      />
      <PlainField
        id="certificate-number"
        label="编号"
        value={draft.number}
        onChange={(number) => setDraft((current) => ({ ...current, number }))}
      />
      <PlainField
        id="certificate-issuer"
        label="发证机关"
        value={draft.issuer}
        onChange={(issuer) => setDraft((current) => ({ ...current, issuer }))}
      />
      <div className="grid grid-cols-2 gap-3">
        <PlainField
          id="certificate-valid-from"
          label="有效期起"
          type="date"
          value={draft.validFrom}
          onChange={(validFrom) =>
            setDraft((current) => ({ ...current, validFrom }))
          }
        />
        <PlainField
          id="certificate-valid-until"
          label="有效期止"
          type="date"
          value={draft.validUntil}
          onChange={(validUntil) =>
            setDraft((current) => ({ ...current, validUntil }))
          }
        />
      </div>
      <PlainField
        id="certificate-category"
        label="类别"
        value={draft.category}
        onChange={(category) =>
          setDraft((current) => ({ ...current, category }))
        }
      />
      <div className="space-y-1.5">
        <label
          htmlFor="certificate-notes"
          className="block text-sm font-medium text-fg"
        >
          备注
        </label>
        <textarea
          id="certificate-notes"
          rows={2}
          className="w-full rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-base text-fg focus:border-accent focus:ring-2 focus:ring-accent-ring focus:outline-none"
          value={draft.notes}
          onChange={(event) =>
            setDraft((current) => ({
              ...current,
              notes: event.currentTarget.value,
            }))
          }
        />
      </div>
      <div className="space-y-1.5">
        <span className="block text-sm font-medium text-fg">关联图片</span>
        {assets.length === 0 ? (
          <p className="text-xs text-fg-subtle">
            资料库还没有证件图片，请先到「证件图片」页导入。
          </p>
        ) : (
          <ul className="max-h-40 space-y-1 overflow-auto rounded-md border border-line p-2">
            {assets.map((asset) => (
              <li key={asset.id} className="flex items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={draft.imageAssetIds.includes(asset.id)}
                    onChange={(event) =>
                      toggleAsset(asset.id, event.currentTarget.checked)
                    }
                  />
                  <span className="truncate">{asset.name}</span>
                  <Badge outline>{asset.kind}</Badge>
                </label>
                <Button
                  size="sm"
                  icon={ExternalLink}
                  disabled={open.isPending}
                  onClick={() => open.mutate(asset.id)}
                >
                  打开
                </Button>
              </li>
            ))}
          </ul>
        )}
        {openFailed && (
          <p role="alert" className="text-sm text-failed-fg">
            无法打开该图片。
          </p>
        )}
      </div>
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
          onClick={() => save.mutate(toRequest(draft, certificate?.id))}
        >
          保存
        </Button>
      </div>
    </div>
  );
}

function CertificateEditor({
  open,
  certificate,
  assets,
  onOpenChange,
}: {
  open: boolean;
  certificate: LibraryCertificate | null;
  assets: LibraryAsset[];
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={certificate ? "编辑证书" : "新增证书"}
      description="证书保存在本机资料库，项目只记录引用；关联的图片不会被复制。"
    >
      {open && (
        <CertificateForm
          certificate={certificate}
          assets={assets}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

/** 资质证书（FR-LIB-02）：维护条目、到期提醒、关联证件图片。 */
export function CertificatePanel({
  rows,
  assets,
}: {
  rows: LibraryCertificate[];
  assets: LibraryAsset[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<LibraryCertificate | null>(null);
  const [creating, setCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LibraryCertificate | null>(
    null,
  );
  const [message, setMessage] = useState<Message | null>(null);
  const remove = useMutation({
    mutationFn: (certificateId: string) =>
      window.library.deleteCertificate(certificateId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status === "deleted") {
        setMessage(null);
        void client.invalidateQueries({ queryKey: ["library"] });
      } else {
        setMessage({ tone: "failed", text: "证书已不存在。" });
      }
    },
  });

  return (
    <div className="space-y-3">
      {!isDemoMode && (
        <div className="flex justify-end">
          <Button icon={Plus} onClick={() => setCreating(true)}>
            新增证书
          </Button>
        </div>
      )}
      {message && (
        <Notice tone={message.tone} icon={CircleAlert}>
          {message.text}
        </Notice>
      )}
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty="还没有资质证书"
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
            render: (row) =>
              row.number ? (
                <span className="font-mono text-xs text-fg-muted">
                  {row.number}
                </span>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
          },
          {
            key: "issuer",
            header: "发证机关",
            width: "w-48",
            render: (row) =>
              row.issuer ? (
                <span className="text-fg-muted">{row.issuer}</span>
              ) : (
                <span className="text-fg-subtle">未填写</span>
              ),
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
            render: (row) => (
              <span className="inline-flex items-center gap-1 text-fg-muted">
                <ImageIcon className="size-3.5" strokeWidth={1.75} />
                {row.imageAssetIds.length}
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
                  render: (row: LibraryCertificate) => (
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
          <CertificateEditor
            open={creating || editing !== null}
            certificate={editing}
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
            title="删除证书"
            description="证书从本机资料库移除，关联的证件图片保留。"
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
              确认删除「{pendingDelete?.name}」？
            </p>
          </Dialog>
        </>
      )}
    </div>
  );
}
