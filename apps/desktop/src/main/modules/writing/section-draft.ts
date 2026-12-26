import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  periodNoun,
  periodStatement,
  type AdoptedSectionDraft,
  type AdoptModelSectionRequest,
  type SectionBodyBlock,
  type SectionBodyEditRequest,
  type SectionDraftCandidate,
  type SectionDraftReview,
  type SectionDraftState,
  type WritingOutlineNode,
} from "@chengtou/contracts";
import { tenderKindFromDatabase } from "../analysis/tender-kind";
import { withProject } from "../../infra/db/project-transaction";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";
import {
  dependenciesAreCurrent,
  readDependencies,
  replaceDependencies,
} from "../dependencies/dependency";
import { readSectionBasisKey } from "./section-basis-key";
import { factRefsAreCurrent } from "./section-fact-refs";
import { knowledgeRefsAreCurrent } from "./section-knowledge-refs";
import { libraryPath } from "../library/library-location";
import { withKnowledgeVersions } from "../library/knowledge-versions";
import { bindSectionFigures, canReuseFigures } from "./section-figure-binding";
import type {
  SectionFactRef,
  SectionKnowledgeRef,
} from "./section-model-material";
import {
  readSectionGenerationBasis,
  type SectionGenerationBasis,
} from "./section-generation-basis";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { convertModelSectionMarkdown } from "./model-section-markdown";
import {
  latestModelCandidate,
  modelCandidateIsCurrent,
  type ModelCandidateBody,
} from "./section-model-runs";
import { assertDocumentText } from "../analysis/document-text";
import { readOutlineSelectionFromDatabase } from "../outline/outline-confirmation";
import { readServicePeriodFromDatabase } from "../facts/project-facts";

function reviewSection(
  db: DatabaseSync,
  chapterId: string,
  outline = readOutlineSelectionFromDatabase(db),
  currentPeriod?: ReturnType<typeof readServicePeriodFromDatabase>,
  tree?: WritingOutlineNode[],
) {
  if (!outline.confirmation || outline.needsReview)
    return { status: "outline_required" } as const;
  const chapter = (tree ?? readWritingOutlineFromDatabase(db, outline)).find(
    (entry) => entry.id === chapterId && entry.isLeaf,
  );
  if (!chapter) return { status: "chapter_excluded" } as const;
  if (chapter.needsReview) return { status: "outline_required" } as const;
  const period = currentPeriod ?? readServicePeriodFromDatabase(db);
  if (!period.confirmation || period.needsReview)
    return { status: "fact_required" } as const;
  const basisKey = readSectionBasisKey({
    outlineConfirmationId: outline.confirmation.id,
    periodConfirmationId: period.confirmation.id,
    chapterId,
    ...(chapter.nodeKey ? { nodeKey: chapter.nodeKey } : {}),
  });
  return {
    status: "ready",
    basisKey,
    chapterTitle: chapter.title,
    outlineConfirmationId: outline.confirmation.id,
    period: period.confirmation,
  } as const;
}

function latestCandidate(
  db: DatabaseSync,
  chapterId: string,
  basisKey?: string,
) {
  const row = basisKey
    ? db
        .prepare(
          "SELECT basis_key, content_json FROM section_candidate WHERE chapter_id=? AND basis_key=?",
        )
        .get(chapterId, basisKey)
    : db
        .prepare(
          `SELECT basis_key, content_json FROM section_candidate
           WHERE chapter_id=? AND json_extract(content_json,'$.origin')='local_service_period'
           ORDER BY sequence DESC LIMIT 1`,
        )
        .get(chapterId);
  if (!row) return null;
  return {
    basisKey: String(row.basis_key),
    candidate: JSON.parse(String(row.content_json)) as SectionDraftCandidate,
  };
}

function initialAdoption(
  id: string,
  adoptedAt: string,
  candidate: SectionDraftCandidate,
): AdoptedSectionDraft {
  return {
    id,
    adoptedAt,
    candidate,
    body: {
      id,
      origin: candidate.origin,
      paragraphs: candidate.paragraphs,
      savedAt: adoptedAt,
      ...(candidate.origin === "text_model" && {
        contentHtml: candidate.contentHtml,
        markdown: candidate.markdown,
        blocks: sectionPreviewBlocks(candidate.contentHtml),
      }),
    },
  };
}

function latestAdoption(db: DatabaseSync, chapterId: string) {
  const row = db
    .prepare(
      "SELECT a.id, a.adopted_at, c.basis_key, c.content_json FROM section_adoption a JOIN section_candidate c ON c.id=a.candidate_id WHERE c.chapter_id=? ORDER BY a.sequence DESC LIMIT 1",
    )
    .get(chapterId);
  if (!row) return null;
  const adopted = initialAdoption(
    String(row.id),
    String(row.adopted_at),
    JSON.parse(String(row.content_json)) as SectionDraftCandidate,
  );
  const edit = db
    .prepare(
      "SELECT id, paragraphs_json, saved_at, markdown, content_html FROM section_body_edit WHERE adoption_id=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(adopted.id);
  if (edit)
    adopted.body = {
      id: String(edit.id),
      origin: "manual",
      paragraphs: JSON.parse(String(edit.paragraphs_json)) as string[],
      savedAt: String(edit.saved_at),
      ...(typeof edit.markdown === "string" &&
        typeof edit.content_html === "string" && {
          markdown: edit.markdown,
          contentHtml: edit.content_html,
          blocks: sectionPreviewBlocks(edit.content_html),
        }),
    };
  return { basisKey: String(row.basis_key), adopted };
}

function checkChapterId(chapterId: string) {
  if (
    typeof chapterId !== "string" ||
    chapterId.length === 0 ||
    chapterId.length > 512
  )
    throw new Error("章节编号无效。");
}

function adoptionIsCurrent(
  db: DatabaseSync,
  adoption: NonNullable<ReturnType<typeof latestAdoption>>,
  localBasis?: string,
  outline?: ReturnType<typeof readOutlineSelectionFromDatabase>,
  tree?: WritingOutlineNode[],
): boolean {
  const { candidate } = adoption.adopted;
  if (candidate.origin !== "text_model")
    return adoption.basisKey === localBasis;
  if (!localBasis) return false;
  // 采用时记下的事实和知识引用变了，正文里引用的取值就不再是当前依据。
  const deps = readDependencies(db, {
    type: "section_adoption",
    id: adoption.adopted.id,
  });
  const current = deps.some(({ type }) => type === "knowledge")
    ? withKnowledgeVersions(libraryPath(), (knowledgeVersion) =>
        dependenciesAreCurrent(db, deps, { knowledgeVersion }),
      )
    : dependenciesAreCurrent(db, deps);
  if (!current) return false;
  const input = readSectionGenerationBasis(
    db,
    candidate.chapterId,
    outline,
    tree,
  );
  return input.status === "ready" && input.inputKey === candidate.inputKey;
}

function writeAdoption(db: DatabaseSync, candidate: SectionDraftCandidate) {
  const id = randomUUID();
  const adoptedAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO section_adoption (id,candidate_id,adopted_at) VALUES (?,?,?)",
  ).run(id, candidate.id, adoptedAt);
  db.prepare("UPDATE project SET updated_at=?").run(adoptedAt);
  return initialAdoption(id, adoptedAt, candidate);
}

/** 采用模型正文并记下它引用的事实和知识；上游随后变化时该正文待复核。 */
function writeModelAdoption(
  db: DatabaseSync,
  candidate: SectionDraftCandidate,
  facts: readonly SectionFactRef[],
  knowledge: readonly SectionKnowledgeRef[],
): AdoptedSectionDraft {
  const adopted = writeAdoption(db, candidate);
  // 候选按分块声明引用，依赖表按文档记账，同一篇的多个分块只写一行。
  const documents = new Map(
    knowledge.map(({ documentId, version }) => [documentId, version]),
  );
  replaceDependencies(db, { type: "section_adoption", id: adopted.id }, [
    ...facts.map(({ factId, version }) => ({
      type: "fact" as const,
      id: factId,
      version,
    })),
    ...Array.from(documents, ([documentId, version]) => ({
      type: "knowledge" as const,
      id: documentId,
      version,
    })),
  ]);
  return adopted;
}

export function readSectionDraftFromDatabase(
  db: DatabaseSync,
  chapterId: string,
  outline?: ReturnType<typeof readOutlineSelectionFromDatabase>,
  period?: ReturnType<typeof readServicePeriodFromDatabase>,
  tree?: WritingOutlineNode[],
): SectionDraftState {
  checkChapterId(chapterId);
  const current = reviewSection(db, chapterId, outline, period, tree);
  const review: SectionDraftReview =
    current.status === "ready"
      ? {
          status: "ready",
          basisKey: current.basisKey,
          chapterTitle: current.chapterTitle,
        }
      : { status: current.status };
  const key = review.status === "ready" ? review.basisKey : undefined;
  const candidate =
    (key ? latestCandidate(db, chapterId, key) : null) ??
    latestCandidate(db, chapterId);
  const adopted = latestAdoption(db, chapterId);
  return {
    review,
    candidate: candidate?.candidate ?? null,
    adopted: adopted?.adopted ?? null,
    candidateNeedsReview: candidate !== null && candidate.basisKey !== key,
    adoptedNeedsReview:
      adopted !== null && !adoptionIsCurrent(db, adopted, key, outline, tree),
  };
}

export function readSectionDraft(
  folder: string,
  chapterId: string,
): SectionDraftState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readSectionDraftFromDatabase(db, chapterId);
  } finally {
    db.close();
  }
}

export function generateSectionCandidate(
  folder: string,
  chapterId: string,
  basisKey: string,
): SectionDraftCandidate {
  checkChapterId(chapterId);
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = reviewSection(db, chapterId);
    if (current.status !== "ready" || current.basisKey !== basisKey)
      throw new Error(
        `章节、目录或${periodNoun(tenderKindFromDatabase(db))}已变化，请重新核对。`,
      );
    const existing = latestCandidate(db, chapterId, basisKey);
    if (existing) {
      db.exec("COMMIT");
      return existing.candidate;
    }
    const { value, source } = current.period.fact;
    // Keep canonical body blocks as text; never parse fact contents as markup.
    const candidate: SectionDraftCandidate = {
      id: randomUUID(),
      chapterId,
      chapterTitle: current.chapterTitle,
      origin: "local_service_period",
      outlineConfirmationId: current.outlineConfirmationId,
      factConfirmationId: current.period.id,
      paragraphs: [periodStatement(tenderKindFromDatabase(db), value)],
      source,
      createdAt: new Date().toISOString(),
    };
    db.prepare(
      "INSERT INTO section_candidate (id,chapter_id,outline_confirmation_id,fact_confirmation_id,basis_key,content_json,created_at) VALUES (?,?,?,?,?,?,?)",
    ).run(
      candidate.id,
      chapterId,
      candidate.outlineConfirmationId,
      candidate.factConfirmationId,
      basisKey,
      JSON.stringify(candidate),
      candidate.createdAt,
    );
    db.prepare("UPDATE project SET updated_at=?").run(candidate.createdAt);
    db.exec("COMMIT");
    return candidate;
  } finally {
    db.close();
  }
}

export function adoptSectionCandidate(
  folder: string,
  chapterId: string,
  candidateId: string,
  expectedBodyId: string | null = null,
): AdoptedSectionDraft {
  checkChapterId(chapterId);
  if (typeof candidateId !== "string" || !/^[a-f0-9-]{36}$/.test(candidateId))
    throw new Error("正文候选编号无效。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = reviewSection(db, chapterId);
    const usable =
      current.status === "ready"
        ? latestCandidate(db, chapterId, current.basisKey)
        : null;
    if (!usable || usable.candidate.id !== candidateId)
      throw new Error("候选不属于当前章节及依赖版本，请重新生成并核对。");
    const latest = latestAdoption(db, chapterId);
    if (latest?.adopted.candidate.id === candidateId) {
      db.exec("COMMIT");
      return latest.adopted;
    }
    if (expectedBodyId !== (latest?.adopted.body.id ?? null))
      throw new Error("当前正文已变化，请重新核对后采用。");
    const adopted = writeAdoption(db, usable.candidate);
    db.exec("COMMIT");
    return adopted;
  } finally {
    db.close();
  }
}

export function adoptModelSectionCandidate(
  folder: string,
  chapterId: string,
  request: AdoptModelSectionRequest,
): AdoptedSectionDraft {
  checkChapterId(chapterId);
  if (
    typeof request?.candidateId !== "string" ||
    !/^[a-f0-9-]{36}$/.test(request.candidateId)
  )
    throw new Error("模型候选编号无效。");
  return withProject(folder, (db) => {
    const stored = latestModelCandidate(db, chapterId);
    const input = readSectionGenerationBasis(db, chapterId);
    if (
      !stored ||
      stored.id !== request.candidateId ||
      input.status !== "ready" ||
      input.inputKey !== stored.inputKey
    )
      throw new Error("模型候选或写作依据已变化，请重新核对。");
    if (!factRefsAreCurrent(db, stored.body.facts))
      throw new Error("事实已变化，请重新生成并核对。");
    if (!knowledgeRefsAreCurrent(db, stored.body.knowledge ?? []))
      throw new Error("知识文档已变化，请重新生成并核对。");
    const adopted = adoptStoredModelBody(
      db,
      folder,
      chapterId,
      stored,
      input,
      request.expectedBodyId,
      "generation",
    );
    return adopted;
  });
}

/** 一条已完成的模型运行记录；单节写作与字数调整共用同一种正文结构。 */
export type StoredModelBody = {
  id: string;
  inputKey: string;
  model: string;
  savedAt: string;
  body: ModelCandidateBody;
};

/**
 * 依据已核对后落库并采用：正文按写作依据的当前版本记账，
 * 事实引用记为依赖，事实变化后该正文待复核。调用方负责提交事务。
 */
export function adoptStoredModelBody(
  db: DatabaseSync,
  folder: string,
  chapterId: string,
  stored: StoredModelBody,
  input: Pick<
    Extract<SectionGenerationBasis, { status: "ready" }>,
    "inputKey" | "evidence"
  >,
  expectedBodyId: string | null,
  origin: "generation" | "length",
): AdoptedSectionDraft {
  const latest = latestAdoption(db, chapterId);
  if (
    latest?.adopted.candidate.origin === "text_model" &&
    latest.adopted.candidate.modelRunId === stored.id
  )
    return latest.adopted;
  if (expectedBodyId !== (latest?.adopted.body.id ?? null))
    throw new Error("当前正文已变化，请重新核对后采用。");

  // 字数调整只改篇幅：模型不重新声明知识，沿用当前正文记下的知识依赖。
  const inherited =
    origin === "length" && latest
      ? readDependencies(db, {
          type: "section_adoption",
          id: latest.adopted.id,
        })
          .filter((dep) => dep.type === "knowledge")
          .map((dep) => ({ documentId: dep.id, version: dep.version }))
      : [];
  const knowledge = stored.body.knowledge ?? inherited;

  const source = stored.body.citations[0]?.source;
  if (!source) throw new Error("模型候选没有可用的出处。");
  const { outlineConfirmation, servicePeriodConfirmation } =
    input.evidence.versions;
  const modelBasis = "text-model:" + stored.id;
  // 同一模型结果重新采用时，优先沿用上次有效的绑定，历史版本保持不可变。
  const row = db
    .prepare(
      "SELECT content_json FROM section_candidate WHERE chapter_id=? AND json_extract(content_json,'$.modelRunId')=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(chapterId, stored.id);
  if (row) {
    const prior = JSON.parse(String(row.content_json)) as SectionDraftCandidate;
    if (prior.origin === "text_model" && canReuseFigures(db, prior.contentHtml))
      return writeModelAdoption(db, prior, stored.body.facts, knowledge);
  }
  const bound = bindSectionFigures(db, folder, chapterId, {
    html: stored.body.html,
    markdown: stored.body.markdown,
  });
  const candidate: SectionDraftCandidate = {
    id: randomUUID(),
    chapterId,
    chapterTitle: input.evidence.chapter.title,
    origin: "text_model",
    outlineConfirmationId: outlineConfirmation,
    factConfirmationId: servicePeriodConfirmation,
    inputKey: input.inputKey,
    modelRunId: stored.id,
    model: stored.model,
    paragraphs: bound.paragraphs,
    contentHtml: bound.contentHtml,
    markdown: bound.markdown,
    citations: stored.body.citations,
    source,
    createdAt: stored.savedAt,
  };
  db.prepare(
    `INSERT INTO section_candidate
     (id,chapter_id,outline_confirmation_id,fact_confirmation_id,basis_key,content_json,created_at)
     VALUES (?,?,?,?,?,?,?)`,
  ).run(
    candidate.id,
    chapterId,
    outlineConfirmation,
    servicePeriodConfirmation,
    row ? modelBasis + ":" + candidate.id : modelBasis,
    JSON.stringify(candidate),
    candidate.createdAt,
  );
  return writeModelAdoption(db, candidate, stored.body.facts, knowledge);
}

export function readWritingProgress(
  db: DatabaseSync,
  outline: ReturnType<typeof readOutlineSelectionFromDatabase>,
  period: ReturnType<typeof readServicePeriodFromDatabase>,
): "not_started" | "in_progress" | "stale" {
  if (!outline.confirmation) return "not_started";
  const tree = readWritingOutlineFromDatabase(db, outline);
  const chapters = JSON.stringify(
    tree.filter(({ isLeaf }) => isLeaf).map(({ id }) => id),
  );
  const rows = db
    .prepare(
      `SELECT chapter_id FROM section_candidate WHERE chapter_id IN (SELECT value FROM json_each(?))
       UNION SELECT chapter_id FROM section_model_run WHERE status='completed' AND chapter_id IN (SELECT value FROM json_each(?))`,
    )
    .all(chapters, chapters);
  if (!rows.length) return "not_started";
  if (outline.needsReview || period.needsReview) return "stale";
  for (const row of rows) {
    const chapterId = String(row.chapter_id);
    const local = readSectionDraftFromDatabase(
      db,
      chapterId,
      outline,
      period,
      tree,
    );
    if (local.adoptedNeedsReview) return "stale";
    if (local.candidate && !local.candidateNeedsReview) continue;
    const model = latestModelCandidate(db, chapterId);
    if (!model) return "stale";
    const input = readSectionGenerationBasis(db, chapterId, outline, tree);
    if (
      input.status !== "ready" ||
      !modelCandidateIsCurrent(db, model, input.inputKey)
    )
      return "stale";
  }
  return "in_progress";
}

/** 落库的正文：段落正文只有段落，Markdown 正文带预览块和转换出的 HTML。 */
type BodyContent =
  | {
      paragraphs: string[];
      markdown?: undefined;
      contentHtml?: undefined;
      blocks?: undefined;
    }
  | {
      paragraphs: string[];
      markdown: string;
      contentHtml: string;
      blocks: SectionBodyBlock[];
    };

/** 用户提交的正文：Markdown 原文与转换出的 HTML 成对保存，预览留到绑定资源后生成。 */
type EditedBody =
  | { kind: "paragraphs"; paragraphs: string[] }
  | { kind: "markdown"; markdown: string; html: string };

function editedBody(
  chapterId: string,
  request: SectionBodyEditRequest,
): EditedBody {
  if (
    typeof request.markdown === "string" &&
    request.paragraphs === undefined
  ) {
    const result = convertModelSectionMarkdown(chapterId, request.markdown);
    if (!result.ok)
      throw new Error(`第 ${result.issue.line} 行：${result.issue.message}`);
    return { kind: "markdown", markdown: request.markdown, html: result.html };
  }
  const paragraphs = request.paragraphs;
  if (
    request.markdown !== undefined ||
    !Array.isArray(paragraphs) ||
    paragraphs.length === 0 ||
    paragraphs.length > 100
  )
    throw new Error("保存正文需要 1 至 100 个非空段落。");
  let length = 0;
  for (const text of paragraphs) {
    if (typeof text !== "string" || !text.trim())
      throw new Error("正文段落不能为空。");
    length += text.length;
    if (length > 50000) throw new Error("本节正文不能超过 50,000 个字符。");
    assertDocumentText(text);
  }
  return { kind: "paragraphs", paragraphs: [...paragraphs] };
}

export function saveSectionBodyEdit(
  folder: string,
  chapterId: string,
  request: SectionBodyEditRequest,
): AdoptedSectionDraft {
  return withProject(folder, (db) =>
    saveSectionEditInTransaction(db, folder, chapterId, request),
  );
}
export function saveSectionEditInTransaction(
  db: DatabaseSync,
  folder: string,
  chapterId: string,
  request: SectionBodyEditRequest,
): AdoptedSectionDraft {
  checkChapterId(chapterId);
  if (typeof request?.expectedBodyId !== "string")
    throw new Error("保存正文需要当前版本。");
  const edited = editedBody(chapterId, request);

  const current = reviewSection(db, chapterId);
  const latest = latestAdoption(db, chapterId);
  if (
    current.status !== "ready" ||
    !latest ||
    !adoptionIsCurrent(db, latest, current.basisKey)
  )
    throw new Error("请先采用基于当前目录和项目事实的正文。");
  if (latest.adopted.body.id !== request.expectedBodyId)
    throw new Error("正文版本已变化，请重新核对后保存。");
  const modelBody = latest.adopted.body.markdown !== undefined;
  if (modelBody !== (edited.kind === "markdown"))
    throw new Error("请沿用当前正文的编辑格式。");
  const unchanged =
    edited.kind === "markdown"
      ? latest.adopted.body.markdown === edited.markdown
      : JSON.stringify(latest.adopted.body.paragraphs) ===
        JSON.stringify(edited.paragraphs);
  if (unchanged) {
    return latest.adopted;
  }
  // 绑定配图资源后正文才落库：资源记录与这一版正文在同一个事务里。
  const body: BodyContent =
    edited.kind === "markdown"
      ? bindSectionFigures(db, folder, chapterId, edited)
      : { paragraphs: edited.paragraphs };
  const id = randomUUID();
  const savedAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO section_body_edit (id, adoption_id, parent_body_id, paragraphs_json, saved_at, markdown, content_html) VALUES (?,?,?,?,?,?,?)",
  ).run(
    id,
    latest.adopted.id,
    request.expectedBodyId,
    JSON.stringify(body.paragraphs),
    savedAt,
    body.markdown ?? null,
    body.contentHtml ?? null,
  );
  db.prepare("UPDATE project SET updated_at=?").run(savedAt);
  return {
    ...latest.adopted,
    body: { id, origin: "manual", ...body, savedAt },
  };
}
