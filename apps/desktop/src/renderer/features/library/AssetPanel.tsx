import {
  LIBRARY_ASSET_KINDS,
  type AddLibraryAssetsResult,
  type LibraryAsset,
  type LibraryAssetKind,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, ExternalLink, Link2, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { DataTable } from "../../components/DataTable";
import { Dialog } from "../../components/Dialog";
import { Input } from "../../components/Input";
import { Notice } from "../../components/Notice";
import { formatBytes, formatDateTime } from "../../lib/format";
import { isDemoMode } from "../../queries/dataSource";

const INVALID_MESSAGE: Record<
  Extract<AddLibraryAssetsResult, { status: "invalid" }>["reason"],
  string
> = {
  malformed: "导入请求无效，请重试。",
  kind_invalid: "请选择图片分类。",
  unsupported_file: "只支持 JPG、PNG、WebP 图片和 PDF 证明文件。",
  too_large: "单个文件不能超过 20 MB。",
};

type Message = { tone: "info" | "failed" | "stale"; text: string };

function AssetImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (message: Message | null) => void;
}) {
  const client = useQueryClient();
  const [kind, setKind] = useState<LibraryAssetKind>(LIBRARY_ASSET_KINDS[0]);
  const [tags, setTags] = useState("");
  const importing = useMutation({
    mutationFn: () =>
      window.library.addAssets({
        kind,
        tags: tags
          .split(/[,，]/)
          .map((tag) => tag.trim())
          .filter(Boolean),
      }),
    onSuccess(result) {
      if (result.status === "cancelled") {
        onOpenChange(false);
        return;
      }
      if (result.status === "invalid") return;
      void client.invalidateQueries({ queryKey: ["library"] });
      onImported({
        tone: "info",
        text:
          result.duplicates > 0
            ? `已导入 ${result.assets.length - result.duplicates} 张图片；另有 ${result.duplicates} 张与已有图片内容相同，未重复导入。`
            : `已导入 ${result.assets.length} 张图片。`,
      });
      onOpenChange(false);
    },
  });
  const problem = importing.isError
    ? "暂时无法导入图片，请重试。"
    : importing.data?.status === "invalid"
      ? INVALID_MESSAGE[importing.data.reason]
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="导入证件图片"
      description="文件复制到本机资料库，内容相同的图片只保留一份。"
    >
      {open && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="asset-kind"
              className="block text-sm font-medium text-fg"
            >
              分类
            </label>
            <select
              id="asset-kind"
              className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg"
              value={kind}
              onChange={(event) =>
                setKind(event.currentTarget.value as LibraryAssetKind)
              }
            >
              {LIBRARY_ASSET_KINDS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="asset-tags"
              className="block text-sm font-medium text-fg"
            >
              标签
            </label>
            <Input
              id="asset-tags"
              value={tags}
              placeholder="多个标签用逗号分隔，例如：正本, 2026"
              onChange={(event) => setTags(event.currentTarget.value)}
            />
          </div>
          {problem && (
            <p role="alert" className="text-sm text-failed-fg">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button onClick={() => onOpenChange(false)}>取消</Button>
            <Button
              variant="primary"
              icon={Upload}
              disabled={importing.isPending}
              onClick={() => importing.mutate()}
            >
              选择文件并导入
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** 证件与证书图片（FR-LIB-05）：导入去重、打开查看、删除前检查引用。 */
export function AssetPanel({ rows }: { rows: LibraryAsset[] }) {
  const client = useQueryClient();
  const [importing, setImporting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LibraryAsset | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const remove = useMutation({
    mutationFn: (assetId: string) => window.library.deleteAsset(assetId),
    onSuccess(result) {
      setPendingDelete(null);
      if (result.status === "deleted") {
        setMessage(null);
        void client.invalidateQueries({ queryKey: ["library"] });
      } else if (result.status === "referenced") {
        setMessage({
          tone: "stale",
          text: `该图片被 ${result.references} 处资信条目引用，不能直接删除。`,
        });
      } else {
        setMessage({ tone: "failed", text: "图片已不存在。" });
      }
    },
  });
  const open = useMutation({
    mutationFn: (assetId: string) => window.library.openAsset(assetId),
    onError: () => setMessage({ tone: "failed", text: "无法打开该图片。" }),
  });

  return (
    <div className="space-y-3">
      {!isDemoMode && (
        <div className="flex justify-end">
          <Button icon={Upload} onClick={() => setImporting(true)}>
            导入图片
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
        empty="还没有证件图片"
        columns={[
          {
            key: "name",
            header: "文件",
            render: (row) => (
              <span className="font-medium text-fg">{row.name}</span>
            ),
          },
          {
            key: "kind",
            header: "分类",
            width: "w-28",
            render: (row) => row.kind,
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
            key: "created",
            header: "导入时间",
            width: "w-32",
            render: (row) => (
              <span className="text-fg-muted tabular-nums">
                {formatDateTime(row.createdAt)}
              </span>
            ),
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
          ...(isDemoMode
            ? []
            : [
                {
                  key: "actions",
                  header: "操作",
                  width: "w-32",
                  align: "right" as const,
                  render: (row: LibraryAsset) => (
                    <span className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        icon={ExternalLink}
                        disabled={open.isPending}
                        onClick={() => open.mutate(row.id)}
                      >
                        打开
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
          <AssetImportDialog
            open={importing}
            onOpenChange={setImporting}
            onImported={setMessage}
          />
          <Dialog
            open={pendingDelete !== null}
            onOpenChange={(open) => !open && setPendingDelete(null)}
            title="删除图片"
            description="图片从本机资料库移除，引用它的资信条目将不再关联该图片。"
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
