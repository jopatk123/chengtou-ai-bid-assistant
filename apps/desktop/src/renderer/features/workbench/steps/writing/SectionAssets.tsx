import {
  FIGURE_IMAGE_PIXELS,
  isFigureGeneration,
  type AdoptedSectionDraft,
  type ImageModelSettings,
  type ProjectAsset,
  type SectionBodyBlock,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { imageModelSettingsKey } from "../../../../queries/imageModel";
import {
  performAssetAction,
  type AssetAction,
} from "../../../../queries/sectionAssets";
import { GENERATION_META } from "../../../shared/labels";

type Figure = Extract<SectionBodyBlock, { kind: "figure" }>;
type Settings = Extract<ImageModelSettings, { status: "ready" }>;
type Confirmation =
  | { kind: "delete" }
  | { kind: "image"; settings: Settings; size: string; asset: ProjectAsset };

function AssetRow({
  projectId,
  asset,
  figure,
  settings,
  readOnly,
}: {
  projectId: string;
  asset: ProjectAsset;
  figure?: Figure;
  settings?: Settings;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<Confirmation>();
  const action = useMutation({
    mutationFn: (value: AssetAction) =>
      performAssetAction(projectId, asset.id, value),
    onSettled: (_result, _error, value) => {
      if (value.kind === "open") return;
      return Promise.all([
        client.invalidateQueries({ queryKey: ["section-assets", projectId] }),
        client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
        ...(value.kind === "image"
          ? [client.invalidateQueries({ queryKey: imageModelSettingsKey })]
          : []),
      ]);
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => window.projects.cancelAssetImage(projectId, id),
  });
  const busy = action.isPending;
  const running =
    busy && action.variables.kind === "image"
      ? action.variables.request.runId
      : undefined;
  const ready = asset.status === "ready";
  const title = figure?.caption || "本节已移除的配图";
  const mode =
    asset.generationMode === "local-file" ? "本地替换" : asset.generationMode;
  const message = action.data || asset.failure;
  function submit() {
    if (!confirm) return;
    if (confirm.kind === "delete") action.mutate({ kind: "delete" });
    else
      action.mutate({
        kind: "image",
        request: {
          runId: crypto.randomUUID(),
          settingsRevision: confirm.settings.revision,
          expectedUpdatedAt: confirm.asset.updatedAt,
          expectedSize: confirm.size,
        },
      });
    setConfirm(undefined);
  }
  return (
    <article aria-label={title} className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-words font-medium">{title}</span>
        <Badge
          tone={
            busy
              ? "running"
              : ready
                ? "done"
                : asset.status === "failed"
                  ? "failed"
                  : "pending"
          }
        >
          {busy
            ? "处理中"
            : ready
              ? "已就绪"
              : asset.status === "failed"
                ? "生成失败"
                : "待生成"}
        </Badge>
        <span className="text-xs text-fg-muted">
          {isFigureGeneration(asset.kind)
            ? GENERATION_META[asset.kind].label
            : asset.kind}
          {mode && " · " + mode}
          {asset.format &&
            ` · ${asset.format.toUpperCase()} ${asset.width}×${asset.height}`}
        </span>
      </div>
      <p className="selectable max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-md bg-subtle px-3 py-2 text-sm">
        {asset.prompt}
      </p>
      {asset.format === "webp" && (
        <p className="text-xs text-stale-fg">
          Word 草稿无法嵌入 WebP，请替换为 PNG 或 JPEG。
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {ready && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => action.mutate({ kind: "open" })}
          >
            查看图片
          </Button>
        )}
        {figure && asset.kind === "mermaid" && (
          <Button
            size="sm"
            disabled={readOnly || busy}
            onClick={() => action.mutate({ kind: "render" })}
          >
            {ready ? "重新渲染" : "本地渲染"}
          </Button>
        )}
        {figure &&
          asset.kind === "ai_image" &&
          (running ? (
            <Button
              size="sm"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(running)}
            >
              取消生成
            </Button>
          ) : settings ? (
            <Button
              size="sm"
              disabled={readOnly || busy}
              onClick={() =>
                setConfirm({
                  kind: "image",
                  settings,
                  asset,
                  size: FIGURE_IMAGE_PIXELS[figure.size],
                })
              }
            >
              {ready ? "重新生成" : "生成 AI 图片"}
            </Button>
          ) : (
            <span className="text-xs text-fg-muted">
              请先在设置中配置图像模型。
            </span>
          ))}
        {figure && (
          <Button
            size="sm"
            disabled={readOnly || busy}
            onClick={() => action.mutate({ kind: "replace" })}
          >
            替换图片
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || readOnly}
          onClick={() => setConfirm({ kind: "delete" })}
        >
          删除图片
        </Button>
      </div>
      {action.isError || cancel.isError ? (
        <p role="alert" className="text-sm text-failed-fg">
          操作失败，请检查图片和项目目录后重试。
        </p>
      ) : (
        !busy &&
        message && (
          <p role="status" className="break-words text-sm">
            {message}
          </p>
        )
      )}
      {confirm && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirm(undefined);
          }}
          title={confirm.kind === "image" ? "确认生成 AI 图片" : "删除图片资源"}
          description={
            confirm.kind === "image"
              ? "仅将下方提示词和生成参数发送给图像服务，可能消耗额度。生成成功后将替换此资源的图片。"
              : "删除将移除资源及其生图记录。正文仍在引用的图片会保留。"
          }
          footer={
            <>
              <Button onClick={() => setConfirm(undefined)}>取消</Button>
              <Button
                variant={confirm.kind === "image" ? "primary" : "danger"}
                disabled={busy || readOnly}
                onClick={submit}
              >
                {confirm.kind === "image" ? "确认发送并生成" : "确认删除"}
              </Button>
            </>
          }
        >
          <div className="selectable space-y-2 break-words text-sm">
            <strong>{title}</strong>
            {confirm.kind === "image" && (
              <>
                <p>{confirm.settings.model.baseUrl}</p>
                <p>
                  {confirm.settings.model.model} · {confirm.size}
                </p>
              </>
            )}
            <p className="whitespace-pre-wrap">
              {confirm.kind === "image" ? confirm.asset.prompt : asset.prompt}
            </p>
          </div>
        </Dialog>
      )}
    </article>
  );
}

export function SectionAssets({
  projectId,
  chapterId,
  body,
  readOnly,
}: {
  projectId: string;
  chapterId: string;
  body?: AdoptedSectionDraft["body"];
  readOnly: boolean;
}) {
  const figures = new Map<string, Figure>();
  for (const block of body?.blocks ?? [])
    if (block.kind === "figure" && block.assetId && !figures.has(block.assetId))
      figures.set(block.assetId, block);
  const assets = useQuery({
    queryKey: ["section-assets", projectId],
    queryFn: () => window.projects.listAssets(projectId),
    refetchOnMount: "always",
  });
  const settings = useQuery({
    queryKey: imageModelSettingsKey,
    queryFn: () => window.settings.readImageModel(),
    enabled: [...figures.values()].some(
      (block) => block.generation === "ai_image",
    ),
    refetchOnMount: "always",
  });
  if (assets.isError)
    return (
      <p role="alert">
        无法读取配图。
        <Button size="sm" onClick={() => void assets.refetch()}>
          重试读取
        </Button>
      </p>
    );
  if (!assets.data) return null;
  const rows = assets.data.filter(
    (asset) =>
      figures.has(asset.id) ||
      (asset.nodeId === chapterId && isFigureGeneration(asset.kind)),
  );
  const ids = new Set(rows.map((row) => row.id));
  const missing = [...figures.keys()].some((id) => !ids.has(id));
  if (!rows.length && !missing) return null;
  return (
    <Section
      title="本节配图"
      titleId="section-assets"
      description="共用图片更新后，引用它的章节会同步使用新图。已导出的 Word 保留原图。"
    >
      {missing && (
        <p role="alert">
          部分图片资源不存在，请编辑正文移除对应的「资源：」行后保存。
        </p>
      )}
      <div className="divide-y divide-line">
        {rows.map((asset) => (
          <AssetRow
            key={asset.id}
            projectId={projectId}
            asset={asset}
            figure={figures.get(asset.id)}
            settings={
              settings.data?.status === "ready" ? settings.data : undefined
            }
            readOnly={readOnly || assets.isFetching}
          />
        ))}
      </div>
    </Section>
  );
}
