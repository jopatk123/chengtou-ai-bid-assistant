import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  countSectionText,
  type SectionLengthBlocker,
  type SectionPlanInput,
} from "@chengtou/contracts";
import { readSectionDraftFromDatabase } from "../../section-draft";
import { sectionFigureSignatures } from "../../infra/content/section-html-blocks";
import {
  readSectionGenerationInputFromDatabase,
  type SectionGenerationInput,
} from "./section-generation-input";

export type SectionLengthInput =
  | { status: SectionLengthBlocker }
  | {
      status: "ready";
      /** 当前正文与写作依据一起变化时才会变；方向和目标字数不在其中。 */
      inputKey: string;
      generationInputKey: string;
      planId: string;
      plan: SectionPlanInput;
      body: {
        id: string;
        markdown?: string;
        paragraphs: string[];
        words: number;
        hasTable: boolean;
        /** 当前正文里的配图签名，按出现顺序。 */
        figures: string[];
      };
    };

/** Requires the caller's transaction so the body and the writing input share one snapshot. */
export function readSectionLengthInputFromDatabase(
  db: DatabaseSync,
  chapterId: string,
  input: SectionGenerationInput = readSectionGenerationInputFromDatabase(
    db,
    chapterId,
    { includeContextMaterials: false },
  ),
): SectionLengthInput {
  if (input.status !== "ready") return input;
  if (input.responseColumns) return { status: "response_table" };
  const draft = readSectionDraftFromDatabase(db, chapterId);
  if (!draft.adopted) return { status: "body_required" };
  if (draft.adoptedNeedsReview) return { status: "body_stale" };
  const { body } = draft.adopted;
  return {
    status: "ready",
    inputKey: createHash("sha256")
      .update(
        JSON.stringify(["section-length-input:v1", input.inputKey, body.id]),
      )
      .digest("hex"),
    generationInputKey: input.inputKey,
    planId: input.plan.id,
    plan: input.plan.fields,
    body: {
      id: body.id,
      ...(body.markdown !== undefined && { markdown: body.markdown }),
      paragraphs: body.paragraphs,
      words: countSectionText(body.paragraphs),
      hasTable: (body.blocks ?? []).some((block) => block.kind === "table"),
      figures: sectionFigureSignatures(body.blocks ?? []),
    },
  };
}
