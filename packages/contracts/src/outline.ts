import type { SuboutlineEditNode } from "./suboutline";
import type { InfoField } from "./project-info";

export interface OutlineCandidate {
  id: string;
  title: string;
  source: InfoField["source"] & { row?: number };
}

/** 正文的生成方式，六选一（FR-OUT-03）。 */
export const CONTENT_MODES = [
  "ai",
  "template",
  "rule",
  "toc",
  "manual",
  "other",
] as const;
export type ContentMode = (typeof CONTENT_MODES)[number];

/** 一级章节属性（FR-OUT-02）。 */
export const CHAPTER_ATTRIBUTES = [
  "general",
  "business",
  "technical",
  "pricing",
  "performance",
  "toc",
  "other",
] as const;
export type ChapterAttribute = (typeof CHAPTER_ATTRIBUTES)[number];

/**
 * 属性约束可用的内容模式。
 * 「目录」只能配「目录页」；「业绩」是商务佐证材料，不该交给 AI 写；
 * 「报价」只填空不创作，所以只有规则、模版和人工。
 */
export const CHAPTER_MODES_BY_ATTRIBUTE: Readonly<
  Record<ChapterAttribute, readonly ContentMode[]>
> = {
  general: ["ai", "template", "rule", "manual", "other"],
  business: ["template", "manual", "other"],
  technical: ["ai", "manual", "other"],
  pricing: ["rule", "template", "manual"],
  performance: ["template", "manual", "other"],
  toc: ["toc"],
  other: ["ai", "template", "rule", "manual", "other"],
};

export function contentModeAllowed(
  attribute: ChapterAttribute,
  mode: ContentMode,
): boolean {
  return CHAPTER_MODES_BY_ATTRIBUTE[attribute].includes(mode);
}

/** 把原文候选加入草稿时的初始形态：属性按标题猜，内容模式随属性。 */
export function chapterDraftFromCandidate(
  candidate: Pick<OutlineCandidate, "id" | "title">,
): OutlineDraftChapter {
  const attribute = defaultChapterAttribute(candidate.title);
  return {
    id: candidate.id,
    title: candidate.title,
    contentMode: defaultContentMode(attribute),
    attribute,
  };
}

/** 已有章节转成提交形态：改名、调序和改模式都只动这里，ID 不变。 */
export function chapterDraftFromChapter(
  chapter: OutlineChapter,
): OutlineDraftChapter {
  return {
    id: chapter.id,
    ...(chapter.sectionBase !== undefined
      ? { sectionBase: chapter.sectionBase }
      : {}),
    ...(chapter.sections ? { sections: chapter.sections } : {}),
    ...(chapter.targetWords ? { targetWords: chapter.targetWords } : {}),
    title: chapter.title,
    ...(chapter.note ? { note: chapter.note } : {}),
    contentMode: chapter.contentMode,
    attribute: chapter.attribute,
  };
}

/** 只有技术属性和通用属性的章节可以挂技术评分。 */
export function chapterTakesScore(attribute: ChapterAttribute): boolean {
  return attribute === "technical" || attribute === "general";
}

/**
 * 按章节标题猜属性，作为新建章节和旧草稿的默认值（FR-OUT-02「默认属性合理」）。
 * 只认标题里的关键词，判错时用户在界面上改属性即可；不猜内容模式，
 * 模式由属性带出，同样可改。
 */
export function defaultChapterAttribute(title: string): ChapterAttribute {
  const value = title.trim();
  if (/目录/u.test(value)) return "toc";
  if (/(报价|价格|开标一览|费用明细)/u.test(value)) return "pricing";
  if (/(业绩|案例|类似项目)/u.test(value)) return "performance";
  if (/(加分证明材料|标的说明一览表|投标人提交的其他资料)/u.test(value))
    return "business";
  if (/(商务|资格|资信|保证金|承诺|授权|声明|函)/u.test(value))
    return "business";
  if (/(技术|方案|实施|服务|运维|工艺|措施|组织|进度|质量|安全)/u.test(value))
    return "technical";
  return "general";
}

/** 属性的默认内容模式：目录出目录页，报价填规则表，业绩与商务填模版，技术交 AI。 */
export function defaultContentMode(attribute: ChapterAttribute): ContentMode {
  if (attribute === "toc") return "toc";
  if (attribute === "pricing") return "rule";
  if (attribute === "performance" || attribute === "business")
    return "template";
  return "ai";
}

/** 草稿里的一级章节。出处只在从原文候选选入时有；手工新增的章节没有出处。 */
export interface OutlineChapter {
  /** 稳定 ID：候选章节沿用候选 id，手工新增为 `manual:<uuid>`。 */
  id: string;
  title: string;
  source?: InfoField["source"] & { row?: number };
  /** 本章写作要求，进入写作计划（FR-OUT-09）。 */
  note?: string;
  sectionBase?: string | null;
  sections?: SuboutlineEditNode[];
  targetWords?: number;
  contentMode: ContentMode;
  attribute: ChapterAttribute;
}

/** 保存草稿时提交的章节：出处由主进程按候选 id 还原，客户端不伪造。 */
export interface OutlineDraftChapter {
  id: string;
  title: string;
  note?: string;
  sectionBase?: string | null;
  sections?: SuboutlineEditNode[];
  targetWords?: number;
  contentMode: ContentMode;
  attribute: ChapterAttribute;
}

export interface SaveOutlineDraftRequest {
  scopeVersion: number;
  analysisConfirmedAt: string;
  analysisRevision: string;
  expectedVersion: number;
  confirmOnSave?: boolean;
  replaceKey?: string;
  restoreBackup?: boolean;
  initialMappings?: { scoreId: string; chapterId: string }[];
  chapters: OutlineDraftChapter[];
}

export interface OutlineDraft {
  scopeVersion: number;
  analysisConfirmedAt: string;
  analysisRevision: string | null;
  version: number;
  chapters: OutlineChapter[];
  savedAt: string;
  needsReview: boolean;
}

export type SaveOutlineDraftResult =
  { status: "saved" | "conflict"; draft: OutlineDraft } | { status: "failed" };

export type OutlineScoreDecision =
  | { kind: "chapter"; chapterId: string }
  | { kind: "not_applicable"; reason: string };

export interface SaveOutlineScoreMappingRequest {
  basisKey: string;
  scoreId: string;
  decision: OutlineScoreDecision | null;
}

export interface OutlineScoreMappings {
  basisKey: string;
  chapters: OutlineChapter[];
  items: {
    scoreId: string;
    decision: OutlineScoreDecision | null;
    status: "mapped" | "unmapped" | "not_applicable" | "chapter_excluded";
  }[];
}

export interface OutlineSelectionBasis {
  scopeVersion: number;
  analysisRevision: string;
  chapters: OutlineChapter[];
  coverage: OutlineScoreMappings["items"];
}

export interface OutlineSelectionReview extends OutlineSelectionBasis {
  reviewKey: string;
  blockingScoreIds: string[];
}

export interface OutlineSelectionConfirmation {
  id: string;
  confirmedAt: string;
  snapshot: OutlineSelectionBasis;
}

export interface OutlineWorkspace {
  key: string;
  version: number;
  chapters: OutlineDraftChapter[];
  backup?: { savedAt: string; titles: string[] };
  staleSections: boolean;
}

export interface OutlineAdjustment {
  key: string;
  instruction?: string;
  rootId?: string;
  repair?: boolean;
}

export interface OutlineSelectionState {
  workspace?: OutlineWorkspace;
  review: OutlineSelectionReview | null;
  confirmation: OutlineSelectionConfirmation | null;
  needsReview: boolean;
}

export interface InitialOutlineProposal {
  chapters: {
    chapter: OutlineDraftChapter;
    reason: string;
    scores: { id: string; name: string; points: number }[];
    added: boolean;
  }[];
  excluded: string[];
}

export function initialOutlineRequest(
  proposal: InitialOutlineProposal,
  scopeVersion: number,
  analysisConfirmedAt: string,
  analysisRevision: string,
): SaveOutlineDraftRequest {
  return {
    scopeVersion,
    analysisConfirmedAt,
    analysisRevision,
    expectedVersion: 0,
    chapters: proposal.chapters.map((c) => c.chapter),
    initialMappings: proposal.chapters.some((c) => c.scores.length)
      ? proposal.chapters.flatMap((c) =>
          c.scores.map((score) => ({
            scoreId: score.id,
            chapterId: c.chapter.id,
          })),
        )
      : undefined,
  };
}
