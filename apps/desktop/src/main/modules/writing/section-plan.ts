import { recommendKnowledge, suggestDiagram } from "./writing-recommendations";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_FIGURE_METHODS,
  defaultFigureQuota,
  isPlanFigureMethod,
  MAX_FIGURE_QUOTA,
  MAX_PLAN_KNOWLEDGE,
  type SavedSectionPlan,
  type SaveSectionPlanRequest,
  type SectionPlanInput,
  type SectionWritingContext,
  type SectionWritingPlanState,
  periodNoun,
} from "@chengtou/contracts";
import {
  readLockedCopy,
  tenderKindFromDatabase,
} from "../analysis/tender-kind";
import { assertDocumentText } from "../analysis/document-text";
import {
  planKnowledgeIsCurrent,
  snapshotPlanKnowledge,
} from "./plan-knowledge";
import { readSectionWritingContextFromDatabase } from "./section-context";

type ReadyContext = Extract<SectionWritingContext, { status: "ready" }>;
const minWords = 100;
const maxWords = 10_000;
const maxFocus = 2_000;

function suggestion(db: DatabaseSync, context: ReadyContext): SectionPlanInput {
  const titles = context.scores.slice(0, 5).map(({ name }) => {
    const characters = Array.from(name.replace(/\s+/g, " ").trim());
    return (
      characters.slice(0, 60).join("") + (characters.length > 60 ? "…" : "")
    );
  });
  const table =
    /(?:一览|响应|偏离|对照|明细|汇总|配置|情况|进度计划)表(?:[（(][^()（）]+[）)])?$/u.test(
      context.chapter.title.trim(),
    );
  const image = !table && suggestDiagram(context.chapter.title);
  const count = context.scores.length;
  const kind = tenderKindFromDatabase(db);
  let guidance = "";
  if (kind === "construction") {
    guidance =
      "\n施工期限使用工期表述。围绕本节工序、验收依据和异常处置写作，不推测现场数据或证书。";
    if (titles.some((t) => t.includes("绿色建筑"))) {
      const levels = new Set(
        (readLockedCopy(db)?.files ?? []).flatMap((f) =>
          f.blocks.flatMap((b) =>
            [
              ...b.text.matchAll(/绿色建筑等级要求[：:]\s*([一二三123])星级/gu),
            ].map((m) => m[1]),
          ),
        ),
      );
      if (levels.size === 1)
        guidance +=
          "招标原文绿色建筑等级要求为" +
          [...levels][0] +
          "星级，写明对应措施与验收记录。";
      if (levels.size > 1)
        guidance += "绿色建筑等级原文存在不同表述，请标记待核实。";
    }
  }
  const scoring = count
    ? "逐项回应本章已映射的技术评分：" +
      titles.join("、") +
      (count > titles.length ? "等 " + count + " 项。" : "。")
    : "本章暂无适用评分映射。按已确认的章节范围组织内容，不补写未经核实的要求。";
  return {
    focus:
      (context.chapter.note ? `本章写作要求：${context.chapter.note}\n` : "") +
      scoring +
      guidance +
      `\n直接写投标正文，不复述打分办法或编写过程。只在与本章有关时引用${periodNoun(kind)}，避免重复铺陈项目背景。未核实的人员、数量、资质或响应结论用【待填写】标明，不能把招标要求当作已具备的能力。` +
      (table
        ? "\n按材料逐条列出，启用表格时直接呈现本章表格。原文条款或佐证不足时明确标出缺项，禁止笼统声称全部满足。"
        : ""),
    targetWords: context.chapter.targetWords ?? 500 + 150 * Math.min(count, 6),
    knowledgeIds: recommendKnowledge(db, [context.chapter.title, ...titles]),
    wantsTable: table,
    wantsImage: image,
    figureMethods: image ? [...DEFAULT_FIGURE_METHODS] : [],
    figureQuota: image ? 1 : 0,
  };
}

/** 库里或调用方给的计划可能没有新字段：缺哪个补哪个的默认值。 */
type StoredPlan = Omit<
  SectionPlanInput,
  "figureMethods" | "figureQuota" | "knowledgeIds"
> &
  Partial<
    Pick<SectionPlanInput, "figureMethods" | "figureQuota" | "knowledgeIds">
  >;

/** 旧计划没有配图方式和知识引用：补默认值，读出和保存的计划字段始终齐全。 */
function withPlanDefaults(plan: StoredPlan): SectionPlanInput {
  return {
    focus: plan.focus,
    targetWords: plan.targetWords,
    knowledgeIds: plan.knowledgeIds ?? [],
    wantsTable: plan.wantsTable,
    wantsImage: plan.wantsImage,
    figureMethods:
      plan.figureMethods ??
      (plan.wantsImage ? [...DEFAULT_FIGURE_METHODS] : []),
    figureQuota:
      plan.figureQuota ??
      (plan.wantsImage ? defaultFigureQuota(plan.targetWords) : 0),
  };
}

/** Requires the caller's transaction if used together with chapter evidence. */
export function readLatestSectionPlanFromDatabase(
  db: DatabaseSync,
  chapterId: string,
): SavedSectionPlan | null {
  const row = db
    .prepare(
      "SELECT id,parent_plan_id,basis_key,plan_json,saved_at FROM section_writing_plan WHERE chapter_id=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(chapterId);
  if (!row) return null;
  const stored = JSON.parse(String(row.plan_json)) as StoredPlan & {
    knowledgeVersions?: number[];
  };
  const plan = withPlanDefaults(stored);
  // 旧版导入仅有 v1，不随项目重新引用而升级。
  const knowledgeVersions =
    stored.knowledgeVersions ?? plan.knowledgeIds.map(() => 1);
  return {
    id: String(row.id),
    parentId:
      typeof row.parent_plan_id === "string" ? row.parent_plan_id : null,
    basisKey: String(row.basis_key),
    savedAt: String(row.saved_at),
    plan,
    ...(knowledgeVersions.length && { knowledgeVersions }),
  };
}

function readState(
  db: DatabaseSync,
  chapterId: string,
): SectionWritingPlanState {
  const context = readSectionWritingContextFromDatabase(db, chapterId);
  const saved = readLatestSectionPlanFromDatabase(db, chapterId);
  const review: SectionWritingPlanState["review"] =
    context.status === "ready"
      ? {
          status: "ready",
          basisKey: context.basisKey,
          suggestion: suggestion(db, context),
        }
      : { status: context.status };
  return {
    review,
    saved,
    needsReview:
      saved !== null &&
      (review.status !== "ready" ||
        saved.basisKey !== review.basisKey ||
        !planKnowledgeIsCurrent(db, saved)),
  };
}

export function readSectionWritingPlan(
  folder: string,
  chapterId: string,
): SectionWritingPlanState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readState(db, chapterId);
  } finally {
    db.close();
  }
}

function normalizeKnowledgeIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("知识引用格式无效。");
  if (value.length > MAX_PLAN_KNOWLEDGE)
    throw new Error(`知识引用最多 ${MAX_PLAN_KNOWLEDGE} 篇。`);
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== "string" || !id || id.length > 512)
      throw new Error("知识引用编号无效。");
    if (ids.includes(id)) throw new Error("知识引用不能重复。");
    ids.push(id);
  }
  return ids;
}

function normalize(plan: SectionPlanInput | undefined): SectionPlanInput {
  if (typeof plan?.focus !== "string" || plan.focus.length > maxFocus)
    throw new Error("写作重点须为不超过 2,000 个字符的文字。");
  const focus = plan.focus.replace(/\r\n?/g, "\n").trim();
  if (!focus) throw new Error("请输入写作重点。");
  assertDocumentText(focus);
  const { targetWords, wantsTable, wantsImage } = plan;
  if (
    !Number.isSafeInteger(targetWords) ||
    targetWords < minWords ||
    targetWords > maxWords
  )
    throw new Error("目标字数须为 100 至 10,000 的整数。");
  if (typeof wantsTable !== "boolean" || typeof wantsImage !== "boolean")
    throw new Error("请明确选择是否计划使用表格和配图。");
  const knowledgeIds = normalizeKnowledgeIds(plan.knowledgeIds);
  const base = { focus, targetWords, knowledgeIds, wantsTable, wantsImage };
  // 未开配图时不看方式和数量，一律清零；开了才校验。
  if (!wantsImage) return { ...base, figureMethods: [], figureQuota: 0 };
  const { figureMethods, figureQuota } = withPlanDefaults({
    ...plan,
    knowledgeIds,
  });
  if (
    !Array.isArray(figureMethods) ||
    !figureMethods.every(isPlanFigureMethod) ||
    new Set(figureMethods).size !== figureMethods.length
  )
    throw new Error("配图生成方式无效。");
  if (figureMethods.length === 0)
    throw new Error("计划使用配图时至少选择一种生成方式。");
  if (
    !Number.isSafeInteger(figureQuota) ||
    figureQuota < 1 ||
    figureQuota > MAX_FIGURE_QUOTA
  )
    throw new Error(`配图数量上限须为 1 至 ${MAX_FIGURE_QUOTA} 的整数。`);
  return { ...base, figureMethods: [...figureMethods], figureQuota };
}

export function saveSectionWritingPlan(
  folder: string,
  chapterId: string,
  request: SaveSectionPlanRequest,
): SavedSectionPlan {
  if (
    typeof request?.basisKey !== "string" ||
    !/^[a-f0-9]{64}$/.test(request.basisKey) ||
    (request.expectedPlanId !== null &&
      typeof request.expectedPlanId !== "string")
  )
    throw new Error("保存写作计划需要当前的依据版本和计划版本。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const context = readSectionWritingContextFromDatabase(db, chapterId);
    if (context.status !== "ready" || context.basisKey !== request.basisKey)
      throw new Error("本章写作依据已变化，请重新核对。");
    const plan = normalize(request.plan);
    const knowledgeVersions = snapshotPlanKnowledge(db, plan.knowledgeIds);
    const serialized = JSON.stringify({ ...plan, knowledgeVersions });
    const previous = readLatestSectionPlanFromDatabase(db, chapterId);
    const parentId = previous?.id ?? null;
    if (parentId !== request.expectedPlanId)
      throw new Error("写作计划已有新版本，请重新读取。");
    if (
      previous?.basisKey === context.basisKey &&
      JSON.stringify({
        ...previous.plan,
        knowledgeVersions: previous.knowledgeVersions,
      }) === serialized
    ) {
      db.exec("COMMIT");
      return previous;
    }
    const id = randomUUID();
    const savedAt = new Date().toISOString();
    db.prepare(
      "INSERT INTO section_writing_plan (id,chapter_id,outline_confirmation_id,fact_confirmation_id,parent_plan_id,basis_key,plan_json,saved_at) VALUES (?,?,?,?,?,?,?,?)",
    ).run(
      id,
      chapterId,
      context.versions.outlineConfirmation,
      context.versions.servicePeriodConfirmation,
      parentId,
      context.basisKey,
      serialized,
      savedAt,
    );
    db.prepare("UPDATE project SET updated_at=?").run(savedAt);
    db.exec("COMMIT");
    return {
      id,
      parentId,
      basisKey: context.basisKey,
      savedAt,
      plan,
      ...(knowledgeVersions && { knowledgeVersions }),
    };
  } finally {
    db.close();
  }
}
