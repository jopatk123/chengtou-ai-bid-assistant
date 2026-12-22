import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type {
  DeviationRow,
  DraftExportChapter,
  DraftExportWarning,
  OutlineChapter,
  RulePageRef,
  RuleTable,
  RuleTableConfig,
  RuleTableDraftCell,
  RuleTableDraftMaterial,
  RuleTableDraftMaterialReview,
  RuleTableIssue,
  RuleTableKey,
  RuleTableResult,
  RuleTablesState,
  ScoreIndexRow,
  TechnicalScores,
  UpdateRuleTableCellInput,
  WorkMode,
} from "@chengtou/contracts";
import {
  builtinColumns,
  editableRuleColumns,
  inferRuleTableKey,
  pendingMarker,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../analysis/analysis-results";
import { withProject } from "../../infra/db/project-transaction";
import { hasTable } from "../../infra/db/table-columns";
import { readOutlineSelectionFromDatabase } from "../outline/outline-confirmation";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";
import { readDraftChapters } from "../export/draft-snapshot";
import { readServicePeriodFromDatabase } from "../facts/project-facts";
import { missingRulePageTargets } from "./rule-table-word-ml";
import {
  dropDependencies,
  rebaseOwnerDependencies,
  replaceDependencies,
  staleOwners,
  type DependencyRef,
} from "../dependencies/dependency";

type Row = Record<string, SQLOutputValue>;

function projectId(db: DatabaseSync): string {
  const row = db.prepare("SELECT id FROM project LIMIT 1").get() as
    { id: string } | undefined;
  if (!row) throw new Error("项目库缺少项目记录");
  return row.id;
}

function touchProject(db: DatabaseSync, stamp: string) {
  db.prepare("UPDATE project SET updated_at=?").run(stamp);
}

function parseResult(key: RuleTableKey, json: string): RuleTableResult {
  const raw = JSON.parse(json) as RuleTableResult;
  if (raw.key !== key)
    throw new Error(`规则表结果与类型不一致：期望 ${key}，实际 ${raw.key}`);
  return raw;
}

function parseConfig(json: string): RuleTableConfig {
  return JSON.parse(json) as RuleTableConfig;
}

function chapterLabel(
  chapters: readonly OutlineChapter[],
  chapterId: string,
): string | null {
  const index = chapters.findIndex((c) => c.id === chapterId);
  if (index < 0) return null;
  return `${index + 1} ${chapters[index].title}`.trim();
}

/** 目录确认序号：规则表依赖的 outline 版本口径。 */
export function outlineDependencyVersion(db: DatabaseSync): number | null {
  if (!hasTable(db, "outline_confirmation")) return null;
  const row = db
    .prepare(
      "SELECT sequence FROM outline_confirmation ORDER BY sequence DESC LIMIT 1",
    )
    .get() as { sequence: number } | undefined;
  return row ? Number(row.sequence) : null;
}

/** 技术评分结果版本：规则表依赖的 score 版本口径。 */
export function scoreDependencyVersion(db: DatabaseSync): number | null {
  const { result } = readAnalysisFromDatabase<TechnicalScores>(
    db,
    "techRequirements",
  );
  return result && !result.error ? result.version : null;
}

function ruleUpstream(db: DatabaseSync): DependencyRef[] {
  const deps: DependencyRef[] = [];
  const outline = outlineDependencyVersion(db);
  if (outline !== null)
    deps.push({ type: "outline", id: "selection", version: outline });
  const score = scoreDependencyVersion(db);
  if (score !== null)
    deps.push({ type: "score", id: "techRequirements", version: score });
  return deps;
}

function projectMode(db: DatabaseSync): WorkMode {
  const row = db.prepare("SELECT mode FROM project LIMIT 1").get() as
    { mode: string } | undefined;
  if (
    row?.mode === "full" ||
    row?.mode === "business" ||
    row?.mode === "technical"
  )
    return row.mode;
  return "technical";
}

/**
 * 按章节标题识别规则表宿主。
 * `inventMissing` 仅完整标 / 技术标沿用旧回退：标题认不出时挂到规则章、技术章或首章。
 * 独立商务标必须关掉回退，缺少对应章节时不编造映射。
 */
export function ruleTableHosts(
  chapters: readonly OutlineChapter[],
  inventMissing = true,
): { chapter: OutlineChapter; key: RuleTableKey }[] {
  const found: { chapter: OutlineChapter; key: RuleTableKey }[] = [];
  const used = new Set<RuleTableKey>();
  for (const chapter of chapters) {
    const key = inferRuleTableKey(chapter.title);
    if (!key || used.has(key)) continue;
    used.add(key);
    found.push({ chapter, key });
  }
  if (!inventMissing) return found;
  if (!used.has("score_index") && chapters.length) {
    const host =
      chapters.find((c) => c.contentMode === "rule") ??
      chapters.find((c) => c.attribute === "technical") ??
      chapters[0];
    found.push({ chapter: host, key: "score_index" });
    used.add("score_index");
  }
  if (!used.has("deviation") && chapters.length) {
    const host =
      chapters.find(
        (c) =>
          c.contentMode === "rule" && !found.some((f) => f.chapter.id === c.id),
      ) ??
      chapters.find((c) => c.attribute === "technical") ??
      chapters[0];
    found.push({ chapter: host, key: "deviation" });
  }
  return found;
}

export const BUSINESS_RULE_TABLE_UNAVAILABLE =
  "独立商务标没有技术目录，程序不会自动编制评分索引或偏离表。招标文件要求的商务表格请人工核对后填入。";

export const MISSING_RULE_TABLES_MESSAGE =
  "尚未编制规则表（评分索引 / 偏离表）。";

export const RULE_TABLE_FILL_REASON =
  "请在规则表面板编制并确认后，导出时按规则表写入";

/** 独立商务标：无已存表且目录标题认不出规则表时不可用；完整标保持可编制。 */
export function ruleTablesAvailability(args: {
  mode: WorkMode;
  tableCount: number;
  titledKeys: readonly RuleTableKey[];
}): Pick<RuleTablesState, "available" | "unavailable"> {
  if (args.mode !== "business") return { available: true };
  if (args.tableCount > 0 || args.titledKeys.length > 0)
    return { available: true };
  return {
    available: false,
    unavailable: BUSINESS_RULE_TABLE_UNAVAILABLE,
  };
}

/** 无已存表时的预检文案：独立商务标无技术目录则提醒人工核对，不要求去编制。 */
export function emptyRuleTablesExportMessage(args: {
  mode: WorkMode;
  tableCount: number;
  titledKeys: readonly RuleTableKey[];
}): string | undefined {
  if (args.mode === "technical" || args.tableCount > 0) return undefined;
  const availability = ruleTablesAvailability(args);
  if (!availability.available)
    return availability.unavailable ?? BUSINESS_RULE_TABLE_UNAVAILABLE;
  return MISSING_RULE_TABLES_MESSAGE;
}

export function ruleFillUnresolvedReason(db: DatabaseSync): string {
  const availability = ruleTablesAvailability({
    mode: projectMode(db),
    tableCount: readStored(db).length,
    titledKeys: titledRuleKeys(db),
  });
  return availability.available
    ? RULE_TABLE_FILL_REASON
    : (availability.unavailable ?? BUSINESS_RULE_TABLE_UNAVAILABLE);
}

/** 完整投标缺表时提示编制；独立商务标无技术目录时改为提醒人工核对商务表格。 */
export function ruleTableWarnings(
  db: DatabaseSync,
  chapters: readonly DraftExportChapter[],
): DraftExportWarning[] {
  const mode = projectMode(db);
  if (mode === "technical" || !hasTable(db, "rule_table")) return [];
  const rows = db.prepare("SELECT id, status FROM rule_table").all() as {
    id: string;
    status: string;
  }[];
  const empty = emptyRuleTablesExportMessage({
    mode,
    tableCount: rows.length,
    titledKeys: titledRuleKeys(db),
  });
  if (empty) return [{ kind: "rule_table", message: empty }];
  const warnings: DraftExportWarning[] = [];
  const stale = new Set(staleOwners(db, "rule_table"));
  if (rows.some((row) => row.status !== "confirmed" || stale.has(row.id)))
    warnings.push({
      kind: "rule_table",
      message: "规则表尚未全部确认，或上游变化后仍待复核。",
    });
  const confirmed = listConfirmedRuleTables(db);
  for (const table of confirmed) {
    for (const [index, row] of table.result.rows.entries()) {
      if (
        Object.values(row).some(
          (value) => typeof value === "string" && pendingMarker.test(value),
        )
      )
        warnings.push({
          kind: "rule_table",
          message: `${table.tableKey === "score_index" ? "评分索引表" : "偏离表"}第 ${index + 1} 行仍有待填写或待复核标记。`,
        });
    }
  }
  const chapterIds = new Set(chapters.map((chapter) => chapter.id));
  for (const message of missingRulePageTargets(confirmed, chapterIds))
    warnings.push({ kind: "rule_table", message });
  return warnings;
}

function buildScoreIndexRows(
  db: DatabaseSync,
  chapters: readonly OutlineChapter[],
): ScoreIndexRow[] {
  const outline = readOutlineSelectionFromDatabase(db);
  const confirmation = outline.confirmation;
  if (!confirmation) return [];
  const { result } = readAnalysisFromDatabase<TechnicalScores>(
    db,
    "techRequirements",
  );
  if (!result?.payload || result.error) return [];
  const byId = new Map(result.payload.items.map((s) => [s.id, s]));
  const rows: ScoreIndexRow[] = [];
  for (const item of confirmation.snapshot.coverage) {
    if (item.status === "not_applicable") continue;
    const score = byId.get(item.scoreId);
    if (!score) continue;
    if (item.status !== "mapped" || item.decision?.kind !== "chapter") {
      rows.push({
        id: randomUUID(),
        scoreId: score.id,
        scoreName: score.name,
        points: score.points,
        chapterId: null,
        chapterTitle: null,
        page: null,
        summary: null,
      });
      continue;
    }
    const chapterId = item.decision.chapterId;
    const chapter = chapters.find((c) => c.id === chapterId);
    const page: RulePageRef | null = chapter
      ? { kind: "pageref", chapterId }
      : null;
    rows.push({
      id: randomUUID(),
      scoreId: score.id,
      scoreName: score.name,
      points: score.points,
      chapterId,
      chapterTitle: chapterLabel(chapters, chapterId),
      page,
      summary: null,
    });
  }
  return rows;
}

/** 已采用正文的 paragraphs 已压平表格，优先从结构化正文读取每张表。 */
export function parseDeviationFromParagraphs(
  paragraphs: readonly string[],
  sourceSectionId: string,
  contentHtml?: string,
): DeviationRow[] {
  if (contentHtml)
    return sectionPreviewBlocks(contentHtml).flatMap((block) =>
      block.kind === "table"
        ? deviationRows(block.headings, block.rows, sourceSectionId)
        : [],
    );
  // 兼容仍保存 Markdown 管道表的旧正文。
  const lines = paragraphs
    .flatMap((p) => p.split("\n"))
    .map((line) => line.trim());
  const split = (line: string) =>
    line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
  const rows: DeviationRow[] = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    if (
      !lines[i].startsWith("|") ||
      !/^\|(?:\s*:?-+:?\s*\|)+$/.test(lines[i + 1])
    )
      continue;
    const header = split(lines[i]);
    const body: string[][] = [];
    i += 2;
    while (lines[i]?.startsWith("|") && lines[i].endsWith("|")) {
      if (lines[i + 1]?.match(/^\|(?:\s*:?-+:?\s*\|)+$/)) break;
      body.push(split(lines[i++]));
    }
    rows.push(...deviationRows(header, body, sourceSectionId));
    i--;
  }
  return rows;
}

function deviationRows(
  header: string[],
  body: string[][],
  sourceSectionId: string,
): DeviationRow[] {
  const reqIdx = header.findIndex((h) => /要求|评审/.test(h));
  const respIdx = header.findIndex((h) => /响应|应答/.test(h));
  const concIdx = header.findIndex((h) => /偏离|偏差|结论/.test(h));
  if (reqIdx < 0) return [];
  const rows: DeviationRow[] = [];
  for (const cells of body) {
    if (cells.length !== header.length) continue;
    const requirement = cells[reqIdx] ?? "";
    if (!requirement || /^-+$/.test(requirement)) continue;
    rows.push({
      id: randomUUID(),
      requirement,
      response: respIdx >= 0 ? (cells[respIdx] ?? null) : null,
      conclusion:
        concIdx >= 0 && cells[concIdx] ? cells[concIdx] : "【待复核】",
      note: null,
      sourceSectionId,
    });
  }
  return rows;
}

function buildDeviationRows(
  db: DatabaseSync,
  outline: ReturnType<typeof readOutlineSelectionFromDatabase>,
  chapters: readonly OutlineChapter[],
): DeviationRow[] {
  const period = readServicePeriodFromDatabase(db);
  if (period.confirmation) {
    const draftChapters = readDraftChapters(db, outline, period);
    const rows: DeviationRow[] = [];
    for (const chapter of draftChapters) {
      if (chapter.status !== "ready") continue;
      rows.push(
        ...parseDeviationFromParagraphs(
          chapter.paragraphs,
          chapter.id,
          chapter.contentHtml,
        ),
      );
    }
    if (rows.length) return rows;
  }
  // 无响应表时按评分项建空行，结论一律待复核。
  return buildScoreIndexRows(db, chapters).map((r) => ({
    id: randomUUID(),
    requirement: r.scoreName,
    response: null,
    conclusion: "【待复核】",
    note: null,
  }));
}

function mergeEditable(
  next: RuleTableResult,
  previous: RuleTableResult | null,
): RuleTableResult {
  if (!previous || previous.key !== next.key) return next;
  if (next.key === "score_index" && previous.key === "score_index") {
    const byScore = new Map(previous.rows.map((r) => [r.scoreId, r]));
    return {
      key: "score_index",
      rows: next.rows.map((row) => {
        const old = byScore.get(row.scoreId);
        return old?.summary != null && old.summary !== ""
          ? { ...row, id: old.id, summary: old.summary }
          : row;
      }),
    };
  }
  if (next.key === "deviation" && previous.key === "deviation") {
    // 同名要求按来源章节和出现次序一一匹配，防止刷新后多行共用同一个编号。
    const byReq = new Map<string, DeviationRow[]>();
    const key = (row: DeviationRow) =>
      JSON.stringify([row.sourceSectionId, row.requirement]);
    for (const row of previous.rows) {
      const matches = byReq.get(key(row)) ?? [];
      matches.push(row);
      byReq.set(key(row), matches);
    }
    return {
      key: "deviation",
      rows: next.rows.map((row) => {
        const old = byReq.get(key(row))?.shift();
        if (!old) return row;
        return {
          ...row,
          id: old.id,
          response: old.response ?? row.response,
          conclusion: old.conclusion || row.conclusion,
          note: old.note ?? row.note,
        };
      }),
    };
  }
  return next;
}

function readStored(db: DatabaseSync): RuleTable[] {
  if (!hasTable(db, "rule_table")) return [];
  const stale = new Set(staleOwners(db, "rule_table"));
  return (
    db
      .prepare(
        `SELECT id, chapter_node_id, table_key, config_json, result_json,
                status, version, updated_at
         FROM rule_table
         ORDER BY table_key ASC, updated_at ASC`,
      )
      .all() as Row[]
  ).map((row) => {
    const tableKey = String(row.table_key) as RuleTableKey;
    let status = String(row.status) as RuleTable["status"];
    const needsReview = stale.has(String(row.id));
    if (needsReview && status === "confirmed") status = "stale";
    return {
      id: String(row.id),
      chapterNodeId: String(row.chapter_node_id),
      tableKey,
      config: parseConfig(String(row.config_json)),
      result: parseResult(tableKey, String(row.result_json)),
      status,
      version: Number(row.version),
      updatedAt: String(row.updated_at),
      needsReview,
    };
  });
}

function titledRuleKeys(db: DatabaseSync): RuleTableKey[] {
  const outline = readOutlineSelectionFromDatabase(db);
  const chapters = outline.confirmation?.snapshot.chapters ?? [];
  return ruleTableHosts(chapters, false).map((item) => item.key);
}

function validate(tables: RuleTable[], mode: WorkMode): RuleTableIssue[] {
  const issues: RuleTableIssue[] = [];
  if (!tables.length) {
    if (mode !== "business")
      issues.push({
        kind: "outline_required",
        message: "请先确认一级目录与评分映射，再编制规则表。",
      });
    return issues;
  }
  for (const table of tables) {
    const label = table.tableKey === "score_index" ? "评分索引表" : "偏离表";
    if (table.needsReview || table.status === "stale")
      issues.push({
        kind: "stale",
        tableId: table.id,
        message: `「${label}」待复核：上游目录或评分已变化。`,
      });
    if (!table.result.rows.length)
      issues.push({
        kind: "empty_rows",
        tableId: table.id,
        message: `「${label}」还没有行，请重新编制或检查正文。`,
      });
    if (table.result.key === "score_index") {
      const missing = table.result.rows.filter((r) => !r.chapterId);
      if (missing.length)
        issues.push({
          kind: "unmapped_scores",
          tableId: table.id,
          message: `还有 ${missing.length} 项技术评分未映射到章节，索引表对应行缺页码引用。`,
        });
    }
    if (table.status !== "confirmed" && !table.needsReview)
      issues.push({
        kind: "unconfirmed",
        tableId: table.id,
        message: `「${label}」尚未确认。`,
      });
  }
  return issues;
}

function refineState(db: DatabaseSync): RuleTablesState {
  const tables = readStored(db);
  const mode = projectMode(db);
  const issues = validate(tables, mode);
  const structureBlock = issues.some((i) =>
    [
      "outline_required",
      "empty_rows",
      "unmapped_scores",
      "missing_chapter",
    ].includes(i.kind),
  );
  const needsConfirm = tables.some(
    (t) => t.status !== "confirmed" || t.needsReview,
  );
  const availability = ruleTablesAvailability({
    mode,
    tableCount: tables.length,
    titledKeys: titledRuleKeys(db),
  });
  return {
    tables,
    issues,
    canConfirm:
      availability.available &&
      tables.length > 0 &&
      !structureBlock &&
      needsConfirm,
    allConfirmed:
      availability.available &&
      tables.length > 0 &&
      tables.every((t) => t.status === "confirmed" && !t.needsReview),
    ...availability,
  };
}

function upsertTable(
  db: DatabaseSync,
  args: {
    id: string;
    chapterNodeId: string;
    key: RuleTableKey;
    config: RuleTableConfig;
    result: RuleTableResult;
    version: number;
    stamp: string;
  },
) {
  const pid = projectId(db);
  const existing = db
    .prepare("SELECT id FROM rule_table WHERE id=?")
    .get(args.id) as { id: string } | undefined;
  if (existing) {
    db.prepare(
      `UPDATE rule_table SET
         chapter_node_id=?, table_key=?, config_json=?, result_json=?,
         status='draft', version=?, updated_at=?
       WHERE id=?`,
    ).run(
      args.chapterNodeId,
      args.key,
      JSON.stringify(args.config),
      JSON.stringify(args.result),
      args.version,
      args.stamp,
      args.id,
    );
  } else {
    db.prepare(
      `INSERT INTO rule_table
         (id, project_id, chapter_node_id, table_key, config_json, result_json,
          status, version, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
    ).run(
      args.id,
      pid,
      args.chapterNodeId,
      args.key,
      JSON.stringify(args.config),
      JSON.stringify(args.result),
      args.version,
      args.stamp,
    );
  }
  replaceDependencies(
    db,
    { type: "rule_table", id: args.id },
    ruleUpstream(db),
  );
}

export function readRuleTables(folder: string): RuleTablesState {
  return withProject(folder, (db) => refineState(db));
}

export function buildRuleTables(folder: string): RuleTablesState {
  return withProject(folder, (db) => {
    if (!hasTable(db, "rule_table"))
      throw new Error("当前项目库版本过旧，请升级后再编制规则表。");
    const mode = projectMode(db);
    const inventMissing = mode !== "business";
    const outline = readOutlineSelectionFromDatabase(db);
    if (inventMissing && (!outline.confirmation || outline.needsReview))
      throw new Error("请先确认当前一级目录与评分映射。");
    const chapters = outline.confirmation?.snapshot.chapters ?? [];
    const targets = ruleTableHosts(chapters, inventMissing);
    const stamp = new Date().toISOString();
    const existing = readStored(db);
    const byKey = new Map(existing.map((t) => [t.tableKey, t]));
    const keepIds = new Set<string>();

    for (const { chapter, key } of targets) {
      const previous = byKey.get(key) ?? null;
      const raw: RuleTableResult =
        key === "score_index"
          ? { key, rows: buildScoreIndexRows(db, chapters) }
          : { key, rows: buildDeviationRows(db, outline, chapters) };
      const result = mergeEditable(raw, previous?.result ?? null);
      const id = previous?.id ?? randomUUID();
      keepIds.add(id);
      upsertTable(db, {
        id,
        chapterNodeId: chapter.id,
        key,
        config: { columns: [...builtinColumns(key)], source: "builtin" },
        result,
        version: (previous?.version ?? 0) + 1,
        stamp,
      });
    }

    for (const old of existing) {
      if (keepIds.has(old.id)) continue;
      dropDependencies(db, "rule_table", [old.id]);
      db.prepare("DELETE FROM rule_table WHERE id=?").run(old.id);
    }

    touchProject(db, stamp);
    return refineState(db);
  });
}

export function updateRuleTableCell(
  folder: string,
  input: UpdateRuleTableCellInput,
): RuleTablesState {
  return withProject(folder, (db) => {
    if (
      !input ||
      typeof input.tableId !== "string" ||
      typeof input.rowId !== "string" ||
      typeof input.column !== "string"
    )
      throw new Error("规则表改格参数无效。");
    const table = readStored(db).find((t) => t.id === input.tableId);
    if (!table) throw new Error("找不到该规则表。");
    if (!table.result.rows.some((row) => row.id === input.rowId))
      throw new Error("规则表行已变化，请刷新后重试。");
    if (!editableRuleColumns(table.tableKey).includes(input.column))
      throw new Error("该列由程序维护，不能手工改。");
    const value =
      input.value === null || input.value === undefined
        ? null
        : String(input.value).trim() || null;
    if (value && value.length > 2000)
      throw new Error("单元格内容过长（最多 2000 字）。");

    let result = table.result;
    if (result.key === "score_index" && input.column === "summary") {
      result = {
        key: "score_index",
        rows: result.rows.map((row) =>
          row.id === input.rowId ? { ...row, summary: value } : row,
        ),
      };
    } else if (result.key === "deviation") {
      result = {
        key: "deviation",
        rows: result.rows.map((row) => {
          if (row.id !== input.rowId) return row;
          if (input.column === "response") return { ...row, response: value };
          if (input.column === "conclusion")
            return { ...row, conclusion: value ?? "【待复核】" };
          if (input.column === "note") return { ...row, note: value };
          return row;
        }),
      };
    } else throw new Error("不支持修改该列。");

    const stamp = new Date().toISOString();
    db.prepare(
      `UPDATE rule_table SET result_json=?, status='draft', version=version+1, updated_at=?
       WHERE id=?`,
    ).run(JSON.stringify(result), stamp, table.id);
    // 人工改格后不再跟上游自动失效语义冲突：保留依赖，但状态回到 draft。
    touchProject(db, stamp);
    return refineState(db);
  });
}

export function confirmRuleTables(folder: string): RuleTablesState {
  return withProject(folder, (db) => {
    const state = refineState(db);
    if (!state.canConfirm) {
      const first = state.issues.find((i) => i.kind !== "unconfirmed");
      throw new Error(first?.message ?? "规则表尚不能确认，请先处理问题清单。");
    }
    const stamp = new Date().toISOString();
    const upstream = ruleUpstream(db);
    for (const table of state.tables) {
      db.prepare(
        `UPDATE rule_table SET status='confirmed', updated_at=? WHERE id=?`,
      ).run(stamp, table.id);
      replaceDependencies(db, { type: "rule_table", id: table.id }, upstream);
    }
    touchProject(db, stamp);
    return refineState(db);
  });
}

export function reviewRuleTable(
  folder: string,
  tableId: string,
): RuleTablesState {
  return withProject(folder, (db) => {
    if (typeof tableId !== "string") throw new Error("规则表编号无效。");
    const table = readStored(db).find((t) => t.id === tableId);
    if (!table) throw new Error("找不到该规则表。");
    rebaseOwnerDependencies(db, { type: "rule_table", id: tableId });
    const stamp = new Date().toISOString();
    db.prepare(
      `UPDATE rule_table SET status='confirmed', updated_at=? WHERE id=?`,
    ).run(stamp, tableId);
    touchProject(db, stamp);
    return refineState(db);
  });
}

function draftCells(tables: RuleTable[]): RuleTableDraftCell[] {
  const cells: RuleTableDraftCell[] = [];
  for (const table of tables) {
    if (table.result.key === "score_index") {
      for (const row of table.result.rows) {
        if (row.summary) continue;
        cells.push({
          tableId: table.id,
          rowId: row.id,
          column: "summary",
          context: `${row.scoreName}（${row.points}分）→ ${row.chapterTitle ?? "未映射"}`,
          hint: "一句话说明该评分项在投标文件中的响应位置",
        });
      }
    } else {
      for (const row of table.result.rows) {
        if (!row.note && (!row.response || /待填写|待复核/.test(row.response)))
          cells.push({
            tableId: table.id,
            rowId: row.id,
            column: row.response ? "note" : "response",
            context: row.requirement.slice(0, 120),
            hint: row.response
              ? "补充偏离说明，不要替用户改结论"
              : "根据要求起草响应摘要，结论仍标待复核",
          });
      }
    }
  }
  return cells;
}

function draftReviewKey(tables: RuleTable[], materialJson: string) {
  const versions = tables.map(({ id, version, status, needsReview }) => [
    id,
    version,
    status,
    needsReview,
  ]);
  return createHash("sha256")
    .update(JSON.stringify(versions))
    .update(materialJson)
    .digest("hex");
}

export function readRuleTableDraftMaterial(
  folder: string,
): RuleTableDraftMaterialReview {
  return withProject(folder, (db) => {
    const tables = readStored(db);
    if (!tables.length) throw new Error("请先编制规则表。");
    const cells = draftCells(tables);
    const material: RuleTableDraftMaterial = {
      format: "rule-table-draft:v1",
      cells,
    };
    const materialJson = JSON.stringify(material);
    const reviewKey = draftReviewKey(tables, materialJson);
    return {
      reviewKey,
      material,
      materialJson,
      bytes: Buffer.byteLength(materialJson, "utf8"),
    };
  });
}

/** 校验 AI 回复并写回叙述格；供 runner 在同一写事务内调用。 */
export function applyRuleTableDraftReply(
  db: DatabaseSync,
  reviewKey: string,
  reply: unknown,
): number {
  const tables = readStored(db);
  const cells = draftCells(tables);
  const materialJson = JSON.stringify({
    format: "rule-table-draft:v1",
    cells,
  } satisfies RuleTableDraftMaterial);
  const expected = draftReviewKey(tables, materialJson);
  if (reviewKey !== expected) throw new Error("规则表材料已过期，请重新预览。");
  if (
    !reply ||
    typeof reply !== "object" ||
    !("cells" in reply) ||
    !Array.isArray((reply as { cells: unknown }).cells)
  )
    throw new Error("模型回复格式无效。");
  const updates = (
    reply as {
      cells: {
        tableId: string;
        rowId: string;
        column: string;
        value: string;
      }[];
    }
  ).cells;
  const allowed = new Map(
    cells.map((c) => [`${c.tableId}\0${c.rowId}\0${c.column}`, c]),
  );
  if (updates.length !== cells.length)
    throw new Error("模型回复的单元格数量与发送材料不符。");
  let applied = 0;
  const stamp = new Date().toISOString();
  for (const item of updates) {
    if (
      !item ||
      typeof item.tableId !== "string" ||
      typeof item.rowId !== "string" ||
      typeof item.column !== "string" ||
      typeof item.value !== "string"
    )
      throw new Error("模型回复含非法单元格。");
    const key = `${item.tableId}\0${item.rowId}\0${item.column}`;
    if (!allowed.delete(key))
      throw new Error("模型回复含重复或材料外的单元格。");
    const value = item.value.trim();
    if (!value || value.length > 500)
      throw new Error("模型回复的单元格内容无效。");
    const table = tables.find((t) => t.id === item.tableId);
    if (!table) throw new Error("模型回复指向未知规则表。");
    let result = table.result;
    if (result.key === "score_index" && item.column === "summary") {
      result = {
        key: "score_index",
        rows: result.rows.map((row) =>
          row.id === item.rowId ? { ...row, summary: value } : row,
        ),
      };
    } else if (result.key === "deviation") {
      result = {
        key: "deviation",
        rows: result.rows.map((row) => {
          if (row.id !== item.rowId) return row;
          if (item.column === "response") return { ...row, response: value };
          if (item.column === "note") return { ...row, note: value };
          return row;
        }),
      };
    } else throw new Error("模型回复列不被接受。");
    table.result = result;
    db.prepare(
      `UPDATE rule_table SET result_json=?, status='draft', version=version+1, updated_at=?
       WHERE id=?`,
    ).run(JSON.stringify(result), stamp, table.id);
    applied += 1;
  }
  if (applied) touchProject(db, stamp);
  return applied;
}

/** 导出与预检用：已确认规则表列表。 */
export function listConfirmedRuleTables(db: DatabaseSync): RuleTable[] {
  return readStored(db).filter(
    (t) => t.status === "confirmed" && !t.needsReview,
  );
}
