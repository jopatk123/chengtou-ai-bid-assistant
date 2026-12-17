import { repeatedParagraphs } from "./repeated-paragraphs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  countSectionText,
  type SectionWordCount,
  type WritingWordCountState,
} from "@chengtou/contracts";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { readServicePeriodFromDatabase } from "../../project-facts";
import { readSectionDraftFromDatabase } from "../../section-draft";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { readSectionWritingContextFromDatabase } from "./section-context";
import { readLatestSectionPlanFromDatabase } from "./section-plan";

/**
 * 全文统计（FR-WRT-06）：按写作树逐节给出已采用正文的字数和当前有效计划的目标字数。
 * 候选、待复核正文和未写小节都不计入，口径与单节统计共用 `countSectionText`。
 * Requires the caller's transaction.
 */
export function readWritingWordCountFromDatabase(
  db: DatabaseSync,
): WritingWordCountState {
  const outline = readOutlineSelectionFromDatabase(db);
  if (!outline.confirmation)
    return { sections: [], totalWords: 0, totalTargetWords: 0 };
  const period = readServicePeriodFromDatabase(db, outline);
  const tree = readWritingOutlineFromDatabase(db, outline);
  const texts = new Map<string, string[]>();
  const sections: SectionWordCount[] = tree
    .filter((node) => node.isLeaf)
    .map((node) => {
      const draft = readSectionDraftFromDatabase(
        db,
        node.id,
        outline,
        period,
        tree,
      );
      const counted = draft.adopted !== null && !draft.adoptedNeedsReview;
      if (counted && draft.adopted)
        texts.set(node.id, draft.adopted.body.paragraphs);
      const context = readSectionWritingContextFromDatabase(
        db,
        node.id,
        outline,
        tree,
      );
      const plan = readLatestSectionPlanFromDatabase(db, node.id);
      const current =
        context.status === "ready" && plan?.basisKey === context.basisKey;
      return {
        chapterId: node.id,
        number: node.number,
        title: node.title,
        words:
          counted && draft.adopted
            ? countSectionText(draft.adopted.body.paragraphs)
            : null,
        targetWords: current && plan ? plan.plan.targetWords : null,
        status: counted ? "counted" : draft.adopted ? "stale" : "missing",
      };
    });
  const repeated = repeatedParagraphs(texts);
  return {
    ...(repeated.length && { repeated }),
    sections,
    totalWords: sections.reduce((sum, { words }) => sum + (words ?? 0), 0),
    totalTargetWords: sections.reduce(
      (sum, { targetWords }) => sum + (targetWords ?? 0),
      0,
    ),
  };
}

export function readWritingWordCount(folder: string): WritingWordCountState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readWritingWordCountFromDatabase(db);
  } finally {
    db.close();
  }
}
