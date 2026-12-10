import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  SavedSectionPlan,
  SaveSectionPlanRequest,
  SectionPlanInput,
  SectionWritingContext,
  SectionWritingPlanState,
} from "@chengtou/contracts";
import { assertDocumentText } from "../../document-text";
import { readSectionWritingContextFromDatabase } from "./section-context";

type ReadyContext = Extract<SectionWritingContext, { status: "ready" }>;
const minWords = 100;
const maxWords = 10_000;
const maxFocus = 2_000;

function suggestion(context: ReadyContext): SectionPlanInput {
  const titles = context.scores.slice(0, 5).map(({ name }) => {
    const characters = Array.from(name.replace(/\s+/g, " ").trim());
    return (
      characters.slice(0, 60).join("") + (characters.length > 60 ? "…" : "")
    );
  });
  const count = context.scores.length;
  const scoring = count
    ? "逐项回应本章已映射的技术评分：" +
      titles.join("、") +
      (count > titles.length ? "等 " + count + " 项。" : "。")
    : "本章暂无适用评分映射。按已确认的章节范围组织内容，不补写未经核实的要求。";
  return {
    focus:
      scoring +
      "\n核对已确认的服务期限，说明起算依据和安排，不增添未经确认的承诺。",
    targetWords: 500 + 150 * Math.min(count, 6),
    wantsTable: false,
    wantsImage: false,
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
  return row
    ? {
        id: String(row.id),
        parentId:
          typeof row.parent_plan_id === "string" ? row.parent_plan_id : null,
        basisKey: String(row.basis_key),
        savedAt: String(row.saved_at),
        plan: JSON.parse(String(row.plan_json)) as SectionPlanInput,
      }
    : null;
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
          suggestion: suggestion(context),
        }
      : { status: context.status };
  return {
    review,
    saved,
    needsReview:
      saved !== null &&
      (review.status !== "ready" || saved.basisKey !== review.basisKey),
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
  return { focus, targetWords, wantsTable, wantsImage };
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
  const plan = normalize(request.plan);
  const serialized = JSON.stringify(plan);
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const context = readSectionWritingContextFromDatabase(db, chapterId);
    if (context.status !== "ready" || context.basisKey !== request.basisKey)
      throw new Error("本章写作依据已变化，请重新核对。");
    const previous = readLatestSectionPlanFromDatabase(db, chapterId);
    const parentId = previous?.id ?? null;
    if (parentId !== request.expectedPlanId)
      throw new Error("写作计划已有新版本，请重新读取。");
    if (
      previous?.basisKey === context.basisKey &&
      JSON.stringify(previous.plan) === serialized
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
    return { id, parentId, basisKey: context.basisKey, savedAt, plan };
  } finally {
    db.close();
  }
}
