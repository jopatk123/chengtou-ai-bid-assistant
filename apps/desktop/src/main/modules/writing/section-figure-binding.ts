import type { SectionBodyBlock } from "@chengtou/contracts";
import type { DatabaseSync } from "node:sqlite";
import {
  sectionPreviewBlocks,
  sectionPreviewParagraphs,
} from "../../infra/content/section-html-blocks";
import { validateSectionHtml } from "../../infra/content/section-html";
import {
  readMarkdownFigureBlocks,
  writeMarkdownFigureAssets,
} from "../../infra/content/section-markdown-figure";
import { countAssetReferences } from "./asset-references";
import {
  createPendingAsset,
  readProjectAssetFromDatabase,
  restateAssetPrompt,
} from "./assets";

type FigureBody = { html: string; markdown: string };

/** 绑定后的正文及其预览；字段名与正文版本一致，可直接落库。 */
export type BoundFigureBody = {
  markdown: string;
  contentHtml: string;
  blocks: SectionBodyBlock[];
  paragraphs: string[];
};

/**
 * 持久化正文前绑定配图资源（功能需求 §5.7.1）：尚未绑定的配图登记为待生成资源，
 * 编号同时写回 HTML 和 Markdown；已绑定的配图核对资源仍在且类型与生成方式一致，
 * 提示词变了则资源记下新提示词并回到待生成。
 * 调用方负责提交事务：资源记录与正文同生共死。
 */
export function bindSectionFigures(
  db: DatabaseSync,
  folder: string,
  nodeId: string,
  body: FigureBody,
): BoundFigureBody {
  const checked = validateSectionHtml(body.html);
  if (!checked.ok) throw new Error("正文格式无效，无法绑定配图资源。");
  const figures = checked.blocks.flatMap((block) => block.figure ?? []);
  const sources = readMarkdownFigureBlocks(body.markdown);
  // 两种写法描述同一组配图；数量对不上说明其中一份不是由另一份转换来的。
  if (figures.length !== sources.length)
    throw new Error("正文与 Markdown 的配图数量不一致。");

  const assigned: string[] = [];
  const prompts = new Map<string, string>();
  const insertions: { at: number; text: string }[] = [];
  for (const [index, figure] of figures.entries()) {
    const line = sources[index].line;
    if (figure.assetRef) {
      const asset = readProjectAssetFromDatabase(db, figure.assetRef);
      if (!asset) throw new Error(`第 ${line} 行：配图引用的资源不存在。`);
      if (asset.kind !== figure.generation)
        throw new Error(
          `第 ${line} 行：配图引用的资源类型与生成方式不一致；改生成方式时先删掉该配图的「资源：」行。`,
        );
      // 提示词变了，图片就不再对应当前图意：等用户重新生成后再用。
      const previous = prompts.get(asset.id);
      if (
        (previous !== undefined && previous !== figure.prompt) ||
        (asset.prompt !== figure.prompt &&
          countAssetReferences(db, asset.id, nodeId) > 0)
      )
        throw new Error(
          `第 ${line} 行：共用图片不能使用不同的提示词，请删掉此图的「资源：」行再保存，以单独生成。`,
        );
      prompts.set(asset.id, figure.prompt);
      if (asset.prompt !== figure.prompt)
        restateAssetPrompt(db, folder, asset.id, figure.prompt);
      continue;
    }
    const asset = createPendingAsset(db, {
      nodeId,
      kind: figure.generation,
      prompt: figure.prompt,
    });
    assigned.push(asset.id);
    insertions.push({
      at: figure.imageStart,
      text: ` data-yb-asset-ref="${asset.id}"`,
    });
  }
  // 从后往前插入，前面的偏移不受影响。
  const html = [...insertions]
    .reverse()
    .reduce(
      (text, { at, text: insertion }) =>
        text.slice(0, at) + insertion + text.slice(at),
      body.html,
    );
  const blocks = sectionPreviewBlocks(html);
  return {
    markdown: writeMarkdownFigureAssets(body.markdown, assigned),
    contentHtml: html,
    blocks,
    paragraphs: sectionPreviewParagraphs(blocks),
  };
}

/** 历史候选的图片可能已删除或改了图意，不能把旧编号直接恢复到当前正文。 */
export function canReuseFigures(db: DatabaseSync, html: string) {
  const checked = validateSectionHtml(html);
  return (
    checked.ok &&
    checked.blocks.every(({ figure }) => {
      if (!figure) return true;
      const asset = readProjectAssetFromDatabase(db, figure.assetRef);
      return (
        asset?.kind === figure.generation && asset.prompt === figure.prompt
      );
    })
  );
}
