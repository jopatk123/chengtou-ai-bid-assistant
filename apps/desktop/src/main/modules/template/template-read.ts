import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  TemplateField,
  TemplateFieldKind,
  TemplateFillBy,
  TemplateFieldStatus,
  TemplateSourceKind,
  TemplateStatus,
  TemplateSummary,
} from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";

/**
 * 读当前项目的模版摘要（取最高版本）。章节是否对上目录按*当前*写作目录实时判断，
 * 所以目录调整后不需要重写数据库就能看出哪些章节还没归属。
 */
export function readTemplateSummaryFromDatabase(
  db: DatabaseSync,
): TemplateSummary | null {
  // 旧项目库可能还没升到模版表所在的版本，读取时按「尚无模版」处理。
  if (!hasTable(db, "template")) return null;
  const row = db
    .prepare(
      `SELECT id,version,source_kind,status,created_at
       FROM template ORDER BY version DESC LIMIT 1`,
    )
    .get() as
    | {
        id: string;
        version: number;
        source_kind: string;
        status: string;
        created_at: string;
      }
    | undefined;
  if (!row) return null;

  const chapters = db
    .prepare(
      `SELECT chapter_id,title,start_block,end_block
       FROM template_chapter WHERE template_id=? ORDER BY start_block`,
    )
    .all(row.id) as {
    chapter_id: string;
    title: string;
    start_block: number;
    end_block: number;
  }[];
  const fields = db
    .prepare(
      `SELECT id,chapter_id,name,subject,shared_group_key,fill_by,kind,signature,
              required,instruction,context,status,na_reason,unresolved_reason,version
       FROM template_field WHERE template_id=? ORDER BY rowid`,
    )
    .all(row.id) as {
    id: string;
    chapter_id: string;
    name: string;
    subject: string;
    shared_group_key: string | null;
    fill_by: string;
    kind: string;
    signature: number;
    required: number;
    instruction: string | null;
    context: string | null;
    status: string;
    na_reason: string | null;
    unresolved_reason: string | null;
    version: number;
  }[];

  const outlineIds = new Set(
    readWritingOutlineFromDatabase(db).map((node) => node.id),
  );
  const fieldCount = new Map<string, number>();
  for (const field of fields)
    fieldCount.set(
      field.chapter_id,
      (fieldCount.get(field.chapter_id) ?? 0) + 1,
    );

  return {
    id: row.id,
    version: Number(row.version),
    sourceKind: row.source_kind as TemplateSourceKind,
    status: row.status as TemplateStatus,
    createdAt: row.created_at,
    blockCount: chapters.reduce(
      (max, chapter) => Math.max(max, Number(chapter.end_block)),
      0,
    ),
    chapters: chapters.map((chapter) => ({
      id: chapter.chapter_id,
      title: chapter.title,
      inOutline: outlineIds.has(chapter.chapter_id),
      startBlock: Number(chapter.start_block),
      endBlock: Number(chapter.end_block),
      fieldCount: fieldCount.get(chapter.chapter_id) ?? 0,
    })),
    fields: fields.map((field): TemplateField => ({
      id: field.id,
      chapterId: field.chapter_id,
      name: field.name,
      subject: field.subject,
      fillBy: field.fill_by as TemplateFillBy,
      kind: field.kind as TemplateFieldKind,
      signature: field.signature === 1,
      required: field.required === 1,
      ...(field.instruction ? { instruction: field.instruction } : {}),
      ...(field.context ? { context: field.context } : {}),
      ...(field.shared_group_key
        ? { sharedGroupKey: field.shared_group_key }
        : {}),
      ...(field.na_reason ? { naReason: field.na_reason } : {}),
      ...(field.unresolved_reason
        ? { unresolvedReason: field.unresolved_reason }
        : {}),
      status: field.status as TemplateFieldStatus,
      version: Number(field.version),
    })),
  };
}

/** 当前版本底稿的绝对路径；导入与重扫都以它为准。 */
export function templateDraftPath(folder: string, version: number): string {
  return join(folder, "template", `v${version}`, "draft.docx");
}

/** 打开项目库读一次，供 IPC 通道使用。 */
export function readTemplateSummary(folder: string): TemplateSummary | null {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readTemplateSummaryFromDatabase(db);
  } finally {
    db.close();
  }
}
