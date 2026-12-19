import { discoveryProbes, saveProbes } from "./template-discovery";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SourceBlock, TemplateSummary } from "@chengtou/contracts";
import { extractTemplateBlocks } from "../../infra/content/docx-blocks";
import { readFieldRows, writeFieldsSidecar } from "./template-field-sidecar";
import {
  scanTemplateFields,
  type TemplateFieldCandidate,
} from "./template-scan";
import {
  readTemplateSummaryFromDatabase,
  templateDraftPath,
} from "./template-read";

/**
 * 位置指纹：章节与原句决定「底稿里的哪个空位」，字段名是人工可改的，不参与对位。
 * 同一原句在一章里重复出现时按出现次序区分。
 */
function positionKey(value: {
  chapter_id?: string | number | null;
  context?: string | number | null;
}): string {
  return [String(value.chapter_id ?? ""), String(value.context ?? "")].join(
    "\n",
  );
}

/** 导入底稿时首次生成字段清单；此时库里还没有人工编辑过的定义。 */
export function writeScannedFields(
  db: DatabaseSync,
  folder: string,
  templateId: string,
  blocks: SourceBlock[],
  chapters: { id: string; startBlock: number; endBlock: number }[],
): number {
  const candidates = scanTemplateFields(blocks, chapters);
  insertCandidates(db, templateId, candidates);
  const version = db
    .prepare("SELECT version FROM template WHERE id=?")
    .get(templateId)?.version;
  saveProbes(folder, Number(version), discoveryProbes(blocks, chapters));
  writeFieldsSidecar(db, folder, templateId);
  return candidates.length;
}

function insertCandidates(
  db: DatabaseSync,
  templateId: string,
  candidates: TemplateFieldCandidate[],
): void {
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO template_field
      (id,template_id,chapter_id,name,subject,fill_by,kind,signature,required,
       instruction,context,options_json,status,version,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  const share = db.prepare(
    "UPDATE template_field SET shared_group_key=? WHERE id=?",
  );
  const common = new Map<string, string[]>();
  for (const candidate of candidates) {
    const id = randomUUID();
    // 只关联整份投标通用的段落信息，表格同名列仍按行独立取值。
    if (
      !candidate.signature &&
      candidate.kind === "text" &&
      !candidate.context.includes("（第 ") &&
      /^(项目名称|项目编号|招标编号|采购编号|投标人|投标人名称|投标人全称)$/.test(
        candidate.name,
      )
    ) {
      const key = candidate.name.replace(/^投标人(?:名称|全称)$/, "投标人");
      common.set(key, [...(common.get(key) ?? []), id]);
    }
    insert.run(
      id,
      templateId,
      candidate.chapterId,
      candidate.name,
      candidate.subject,
      candidate.fillBy,
      candidate.kind,
      candidate.signature ? 1 : 0,
      0,
      null,
      candidate.context,
      candidate.options ? JSON.stringify(candidate.options) : null,
      "pending",
      1,
      now,
    );
  }
  for (const ids of common.values())
    if (ids.length > 1) for (const id of ids) share.run(ids[0], id);
}

/**
 * 重扫当前版本：按位置对位迁移，不清空人工编辑过的字段。
 * 命中现有定义的候选保持不变（名称、填法、必填、说明与值都留着）；
 * 新出现的空位补成待处理候选；底稿里消失的定义不删，标 `stale` 待复核，
 * 避免「重扫一次把人的判断和值全抹掉」。
 */
export function reconcileScannedFields(
  db: DatabaseSync,
  folder: string,
  templateId: string,
  blocks: SourceBlock[],
  chapters: { id: string; startBlock: number; endBlock: number }[],
): number {
  const candidates = scanTemplateFields(blocks, chapters);
  // 按位置分组，组内按出现次序一一对应；名称、填法、必填、说明与值都不参与对位。
  const wanted = new Map<string, TemplateFieldCandidate[]>();
  for (const candidate of candidates) {
    const key = positionKey({
      chapter_id: candidate.chapterId,
      context: candidate.context,
    });
    wanted.set(key, [...(wanted.get(key) ?? []), candidate]);
  }
  const existing = new Map<string, ReturnType<typeof readFieldRows>>();
  for (const row of readFieldRows(db, templateId)) {
    // 商务逐条响应由采购需求派生，底稿里没有同名的物理槽位。
    if (String(row.id).startsWith("biz-")) continue;
    const key = positionKey(row);
    existing.set(key, [...(existing.get(key) ?? []), row]);
  }
  const now = new Date().toISOString();
  const fresh: TemplateFieldCandidate[] = [];
  const gone: string[] = [];
  for (const [key, group] of wanted) {
    const present = existing.get(key) ?? [];
    fresh.push(...group.slice(present.length));
  }
  const probes = discoveryProbes(blocks, chapters);
  const anchors = new Set(
    probes.map((p) =>
      positionKey({ chapter_id: p.chapterId, context: p.context }),
    ),
  );
  for (const [key, group] of existing)
    if (!anchors.has(key))
      gone.push(
        ...group
          .slice(wanted.get(key)?.length ?? 0)
          .map((row) => String(row.id)),
      );

  insertCandidates(db, templateId, fresh);
  // 底稿里消失的定义不删，标待复核，避免重扫一次把人的判断和值全抹掉。
  const stale = db.prepare(
    `UPDATE template_field SET status='stale',version=version+1,updated_at=?
     WHERE id=? AND status!='stale'`,
  );
  for (const id of gone) stale.run(now, id);
  writeFieldsSidecar(db, folder, templateId);
  return candidates.length;
}

/** 重新扫描当前版本的底稿。底稿与章节都从库里取，不信任上一次扫描的结果。 */
export async function rescanTemplateFields(
  folder: string,
): Promise<TemplateSummary> {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    const before = readTemplateSummaryFromDatabase(db);
    if (!before) throw new Error("还没有投标模板，请先导入商务底稿。");
    if (before.status === "confirmed")
      throw new Error("字段清单已确认，请先点「重新编辑」。");
    const blocks = await extractTemplateBlocks(
      readFileSync(templateDraftPath(folder, before.version)),
    );
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    try {
      const current = readTemplateSummaryFromDatabase(db);
      if (current?.id !== before.id || current.status === "confirmed")
        throw new Error("扫描期间模版已切换或清单已确认，请刷新后核对。");
      reconcileScannedFields(db, folder, before.id, blocks, before.chapters);
      saveProbes(
        folder,
        before.version,
        discoveryProbes(blocks, before.chapters),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    const after = readTemplateSummaryFromDatabase(db);
    if (!after) throw new Error("扫描后无法读取模版摘要");
    return after;
  } finally {
    db.close();
  }
}
