import {
  FIGURE_IMAGE_PIXELS,
  type ProjectAsset,
  type FigureUnavailableWarning,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { performAssetAction } from "../../../../queries/sectionAssets";

async function loadFigures(
  projectId: string,
  warnings: FigureUnavailableWarning[],
) {
  const assets = new Map(
    (await window.projects.listAssets(projectId)).map((a) => [a.id, a]),
  );
  const selected = new Map<
    string,
    { asset: ProjectAsset; size: string; title: string }
  >();
  for (const warning of warnings) {
    const draft = await window.projects.readSectionDraft(
      projectId,
      warning.chapterId,
    );
    if (draft.adoptedNeedsReview) continue;
    for (const block of draft.adopted?.body.blocks ?? []) {
      if (block.kind !== "figure" || !block.assetId) continue;
      const asset = assets.get(block.assetId);
      if (
        !asset ||
        asset.status === "ready" ||
        !["mermaid", "ai_image"].includes(asset.kind)
      )
        continue;
      selected.set(asset.id, {
        asset,
        size: FIGURE_IMAGE_PIXELS[block.size],
        title: block.caption || warning.title,
      });
    }
  }
  const items = [...selected.values()];
  const settings = items.some((i) => i.asset.kind === "ai_image")
    ? await window.settings.readImageModel()
    : null;
  return { items, config: settings?.status === "ready" ? settings : null };
}

export function RetryFigures({
  projectId,
  warnings,
}: {
  projectId: string;
  warnings: FigureUnavailableWarning[];
}) {
  const client = useQueryClient();
  const [messages, setMessages] = useState<string[]>([]);
  const prepare = useMutation({
    mutationFn: () => loadFigures(projectId, warnings),
  });
  const plan = prepare.data;
  const run = useMutation({
    mutationFn: async ({
      items,
      config,
    }: Awaited<ReturnType<typeof loadFigures>>) => {
      setMessages([]);
      for (const { asset, title, size } of items) {
        let note: string;
        try {
          note =
            asset.kind === "mermaid"
              ? await performAssetAction(projectId, asset.id, {
                  kind: "render",
                })
              : config
                ? await performAssetAction(projectId, asset.id, {
                    kind: "image",
                    request: {
                      runId: crypto.randomUUID(),
                      expectedUpdatedAt: asset.updatedAt,
                      expectedSize: size,
                      settingsRevision: config.revision,
                    },
                  })
                : "请先配置图像模型。";
        } catch {
          note = "生成失败，请在章节中核对。";
        }
        setMessages((prev) => [...prev, title + " · " + note]);
      }
    },
    onSettled: () =>
      Promise.all(
        [
          "localDraftExport",
          "workbench",
          "section-assets",
          "tasks",
          "projects",
        ].map((key) =>
          client.invalidateQueries({
            queryKey: ["tasks", "projects"].includes(key)
              ? [key]
              : [key, projectId],
          }),
        ),
      ),
  });
  const count =
    plan?.items.filter((i) => i.asset.kind === "mermaid" || plan.config)
      .length ?? 0;
  return (
    <div className="text-sm">
      <Button
        size="sm"
        disabled={prepare.isPending || run.isPending}
        onClick={() => prepare.mutate()}
      >
        {run.isPending ? "正在生成配图…" : "批量处理缺图"}
      </Button>
      {prepare.isError && <p role="alert">无法读取配图，请重试。</p>}
      <div role="status">
        {messages.map((m, i) => (
          <p key={i}>{m}</p>
        ))}
      </div>
      {plan && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) prepare.reset();
          }}
          title="核对待生成配图"
          description="仅处理当前正文引用的待生成或失败图片。共用资源只生成一次，已有图片请在章节中替换。"
          footer={
            <>
              <Button onClick={() => prepare.reset()}>取消</Button>
              <Button
                variant="primary"
                disabled={!count}
                onClick={() => {
                  run.mutate(plan);
                  prepare.reset();
                }}
              >
                确认生成 {count} 张
              </Button>
            </>
          }
        >
          {plan.config && (
            <p>
              AI 图片将发送下方提示词和尺寸至 {plan.config.model.model} ·{" "}
              {plan.config.model.baseUrl}，可能消耗额度。
            </p>
          )}
          {!plan.items.length && (
            <p>没有可重试的图片，请打开章节检查文件或图片格式。</p>
          )}
          {plan.items.map(({ title, asset, size }) => (
            <div key={asset.id} className="my-2 break-words">
              <strong>
                {title} ·{" "}
                {asset.kind === "mermaid"
                  ? "本地渲染"
                  : plan.config
                    ? "AI 图片 " + size
                    : "未配置图像模型，将跳过"}
              </strong>
              <p className="whitespace-pre-wrap">{asset.prompt}</p>
            </div>
          ))}
        </Dialog>
      )}
    </div>
  );
}
