import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AddendumChangeKind,
  AddendumSourceRef,
  ImportedSource,
  SourceBlock,
} from "@chengtou/contracts";
import { promptId } from "../../../../../../packages/prompts/src/source.conflictDetect/v1";
import {
  addendumBlockKey,
  classifyAddendumBlock,
  sourceRef,
} from "../analysis/addendum-rules";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { listSources } from "./project-sources";

/** 需要模型补充识别的补遗块：规则没识别，或规则识别了但没定位到原文。 */
export type ConflictReviewBlock = {
  key: string;
  text: string;
  knownKind: AddendumChangeKind | null;
  knownClause: string | null;
  source: AddendumSourceRef;
};

export type ConflictModelBasis =
  | { status: "sources_required" | "no_addenda" | "nothing_to_review" }
  | {
      status: "ready";
      /** 覆盖源文件代次与角色、待识别块和提示词版本；结果只在指纹一致时有效。 */
      basisKey: string;
      reviewBlocks: ConflictReviewBlock[];
      /** 可作原文出处的块；含敏感标注的块已剔除。 */
      originals: { text: string; source: AddendumSourceRef }[];
      excludedSensitive: number;
    };

function converted(files: ImportedSource[]): ImportedSource[] {
  return files.filter((file) => file.generation > 0);
}

function reviewBlock(
  file: ImportedSource,
  block: SourceBlock,
  originals: ImportedSource[],
): ConflictReviewBlock | null {
  const rule = classifyAddendumBlock(block, originals);
  // 补遗自身的章节标题不送模型判断，避免把「一、修改内容」当成改动。
  if (!rule.flagged && block.kind === "heading") return null;
  if (rule.flagged && rule.original) return null;
  const text = block.text.trim();
  if (!text) return null;
  return {
    key: addendumBlockKey(file, block),
    text,
    knownKind: rule.flagged ? rule.kind : null,
    knownClause: rule.flagged ? (rule.clause ?? null) : null,
    source: sourceRef(file, block.ordinal),
  };
}

/**
 * 模型识别依据：当前已发布的源文件代次与角色，以及按本地规则仍需补充判断的补遗块。
 * 指纹只覆盖决定材料的输入，读取与发送共用同一份依据。
 */
export function readConflictModelBasis(
  db: DatabaseSync,
  allFiles: ImportedSource[] = listSources(db),
): ConflictModelBasis {
  const files = converted(allFiles);
  if (!files.length) return { status: "sources_required" };
  const originals = files.filter((file) => file.role === "tender");
  const revised = files.filter(
    (file) => file.role === "addendum" || file.role === "clarification",
  );
  if (!revised.length) return { status: "no_addenda" };

  let excludedSensitive = 0;
  const reviewBlocks: ConflictReviewBlock[] = [];
  for (const file of revised) {
    for (const block of file.blocks) {
      const review = reviewBlock(file, block, originals);
      if (!review) continue;
      if (containsLabeledSensitiveText(review.text)) {
        excludedSensitive += 1;
        continue;
      }
      reviewBlocks.push(review);
    }
  }
  const candidates = originals.flatMap((file) =>
    file.blocks.flatMap((block) => {
      const text = block.text.trim();
      if (!text) return [];
      if (containsLabeledSensitiveText(text)) {
        excludedSensitive += 1;
        return [];
      }
      return [{ text, source: sourceRef(file, block.ordinal) }];
    }),
  );
  if (!reviewBlocks.length) return { status: "nothing_to_review" };
  return {
    status: "ready",
    basisKey: createHash("sha256")
      .update(
        JSON.stringify([
          "source-conflict:v1",
          promptId,
          files.map((file) => [file.id, file.generation, file.role]),
          reviewBlocks.map((block) => block.key),
        ]),
      )
      .digest("hex"),
    reviewBlocks,
    originals: candidates,
    excludedSensitive,
  };
}
