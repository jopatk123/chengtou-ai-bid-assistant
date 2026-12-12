import { withProject } from "../../infra/db/project-transaction";
import type {
  AdoptedSectionDraft,
  AdoptModelSectionRequest,
} from "@chengtou/contracts";
import { adoptStoredModelBody } from "../../section-draft";
import { factRefsAreCurrent } from "./section-fact-refs";
import { knowledgeRefsAreCurrent } from "./section-knowledge-refs";
import { readSectionGenerationInputFromDatabase } from "./section-generation-input";
import { readSectionLengthInputFromDatabase } from "./section-length-input";
import { latestLengthCandidate } from "./section-length-runs";

/**
 * 采用字数调整的候选：调整依据是当前正文，核对的是「运行时的正文」是否仍是当前正文。
 * 采用后正文按写作依据的当前版本记账，事实引用记为依赖。
 */
export function adoptSectionLength(
  folder: string,
  chapterId: string,
  request: AdoptModelSectionRequest,
): AdoptedSectionDraft {
  if (typeof chapterId !== "string" || !chapterId || chapterId.length > 512)
    throw new Error("章节编号无效。");
  if (
    typeof request?.candidateId !== "string" ||
    !/^[a-f0-9-]{36}$/.test(request.candidateId)
  )
    throw new Error("调整候选编号无效。");
  return withProject(folder, (db) => {
    const stored = latestLengthCandidate(db, chapterId);
    const input = readSectionGenerationInputFromDatabase(db, chapterId, {
      includeContextMaterials: false,
    });
    const length = readSectionLengthInputFromDatabase(db, chapterId, input);
    if (
      !stored ||
      stored.id !== request.candidateId ||
      input.status !== "ready" ||
      length.status !== "ready" ||
      length.inputKey !== stored.inputKey
    )
      throw new Error("调整候选或当前正文已变化，请重新调整并核对。");
    if (!factRefsAreCurrent(db, stored.body.facts))
      throw new Error("事实已变化，请重新调整并核对。");
    if (!knowledgeRefsAreCurrent(db, stored.body.knowledge ?? []))
      throw new Error("知识文档已变化，请重新调整并核对。");
    const adopted = adoptStoredModelBody(
      db,
      folder,
      chapterId,
      stored,
      input,
      request.expectedBodyId,
      "length",
    );
    return adopted;
  });
}
