import { prepareWritingProject } from "./support/writing-project";
import { expect, test } from "vitest";
import {
  BUSINESS_RULE_TABLE_UNAVAILABLE,
  buildRuleTables,
  readRuleTableDraftMaterial,
  applyRuleTableDraftReply,
  confirmRuleTables,
  readRuleTables,
  updateRuleTableCell,
} from "../../apps/desktop/src/main/modules/business/business-rule-tables";
import { withProject } from "../../apps/desktop/src/main/infra/db/project-transaction";
import { currentDependencyVersion } from "../../apps/desktop/src/main/modules/dependencies/dependency";
import { saveOutlineDraft } from "../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { draftChapters, prepareOutlineBasis } from "./support/outline";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

test("规则表按评分映射建行，改格后可确认", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const chapters = [
      ...draftChapters(basis.candidates.slice(0, 1)),
      {
        id: "manual:00000000-0000-4000-8000-000000000001",
        title: "评分索引表",
        contentMode: "rule" as const,
        attribute: "general" as const,
      },
      {
        id: "manual:00000000-0000-4000-8000-000000000002",
        title: "偏离表",
        contentMode: "rule" as const,
        attribute: "general" as const,
      },
    ];
    saveOutlineDraft(basis.folder, {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters,
    });
    const mappings = readOutlineScoreMappings(basis.folder)!;
    for (const item of mappings.items) {
      saveOutlineScoreMapping(basis.folder, {
        basisKey: mappings.basisKey,
        scoreId: item.scoreId,
        decision: { kind: "chapter", chapterId: chapters[0].id },
      });
    }
    const selection = readOutlineSelection(basis.folder);
    confirmOutlineSelection(basis.folder, selection.review!.reviewKey);

    const built = buildRuleTables(basis.folder);
    expect(built.available).toBe(true);
    expect(built.tables.map((t) => t.tableKey).sort()).toEqual([
      "deviation",
      "score_index",
    ]);
    const index = built.tables.find((t) => t.tableKey === "score_index")!;
    expect(index.result.key).toBe("score_index");
    if (index.result.key !== "score_index") throw new Error("unreachable");
    expect(index.result.rows.length).toBeGreaterThan(0);
    expect(index.result.rows.every((r) => r.page?.kind === "pageref")).toBe(
      true,
    );

    const edited = updateRuleTableCell(basis.folder, {
      tableId: index.id,
      rowId: index.result.rows[0].id,
      column: "summary",
      value: "见技术方案章",
    });
    const editedIndex = edited.tables.find(
      (t) => t.tableKey === "score_index",
    )!;
    expect(editedIndex.result.key).toBe("score_index");
    if (editedIndex.result.key !== "score_index")
      throw new Error("unreachable");
    expect(editedIndex.result.rows[0].summary).toBe("见技术方案章");
    expect(edited.canConfirm).toBe(true);

    const confirmed = confirmRuleTables(basis.folder);
    expect(confirmed.allConfirmed).toBe(true);

    const rebuilt = buildRuleTables(basis.folder);
    const again = rebuilt.tables.find((t) => t.tableKey === "score_index")!;
    expect(again.result.key).toBe("score_index");
    if (again.result.key !== "score_index") throw new Error("unreachable");
    expect(again.result.rows[0].summary).toBe("见技术方案章");

    withProject(basis.folder, (db) => {
      expect(
        currentDependencyVersion(db, { type: "outline", id: "selection" }),
      ).toBeGreaterThan(0);
      expect(
        currentDependencyVersion(db, {
          type: "score",
          id: "techRequirements",
        }),
      ).toBe(1);
    });
  } finally {
    basis.cleanup();
  }
});

test("无目录确认时编制被拒绝", () => {
  const root = mkdtempSync(join(tmpdir(), "bid-rule-tables-empty-"));
  const store = new ProjectStore(root);
  const { id } = store.create("空规则表", undefined, "full");
  const folder = join(root, id);
  try {
    expect(() => buildRuleTables(folder)).toThrow(/确认当前一级目录/);
    const empty = readRuleTables(folder);
    expect(empty.tables).toEqual([]);
    expect(empty.available).toBe(true);
    expect(empty.issues.some((i) => i.kind === "outline_required")).toBe(true);
    const db = new DatabaseSync(join(folder, "project.db"), {
      readOnly: true,
    });
    try {
      expect(
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='rule_table'",
          )
          .get(),
      ).toBeTruthy();
    } finally {
      db.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("规则表起草拒绝漏格、重复格和确认后迟到的回复，失败时整批回滚", async () => {
  const project = await prepareWritingProject();
  const { folder } = project;
  try {
    const before = buildRuleTables(folder);
    const preview = readRuleTableDraftMaterial(folder);
    const cells = preview.material.cells.map(({ tableId, rowId, column }) => ({
      tableId,
      rowId,
      column,
      value: "已列入巡检安排",
    }));
    expect(cells.length).toBeGreaterThan(1);
    const apply = (reply: typeof cells) =>
      withProject(folder, (db) =>
        applyRuleTableDraftReply(db, preview.reviewKey, { cells: reply }),
      );
    expect(() => apply(cells.slice(1))).toThrow("数量");
    expect(() => apply([...cells.slice(0, -1), cells[0]])).toThrow("重复");
    expect(readRuleTables(folder)).toEqual(before);
    expect(() =>
      updateRuleTableCell(folder, {
        ...cells[0],
        rowId: "removed",
        column: "summary",
      }),
    ).toThrow("行已变化");
    const confirmed = confirmRuleTables(folder);
    expect(() => apply(cells)).toThrow("已过期");
    expect(readRuleTables(folder)).toEqual(confirmed);
    const current = readRuleTableDraftMaterial(folder);
    expect(
      withProject(folder, (db) =>
        applyRuleTableDraftReply(db, current.reviewKey, { cells }),
      ),
    ).toBe(cells.length);
    expect(readRuleTables(folder).allConfirmed).toBe(false);
  } finally {
    project.cleanup();
  }
});

test("独立商务标无目录时不自动编制规则表，编制不抛错也不建表", () => {
  const root = mkdtempSync(join(tmpdir(), "bid-rule-tables-business-"));
  const store = new ProjectStore(root);
  const { id } = store.create("空商务规则表", undefined, "business");
  const folder = join(root, id);
  try {
    const unread = readRuleTables(folder);
    expect(unread.tables).toEqual([]);
    expect(unread.available).toBe(false);
    expect(unread.unavailable).toBe(BUSINESS_RULE_TABLE_UNAVAILABLE);
    expect(unread.unavailable).toContain("人工核对");
    expect(unread.unavailable).not.toContain("不适用");
    expect(unread.issues).toEqual([]);
    const built = buildRuleTables(folder);
    expect(built.tables).toEqual([]);
    expect(built.available).toBe(false);
    expect(built.issues.map((i) => i.kind)).not.toContain("outline_required");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("完整标无对应标题仍回退建表，切到独立商务标后不再编造映射", async () => {
  const project = await prepareWritingProject();
  try {
    const invented = buildRuleTables(project.folder);
    expect(invented.available).toBe(true);
    expect(invented.tables.map((t) => t.tableKey).sort()).toEqual([
      "deviation",
      "score_index",
    ]);

    new ProjectStore(project.root).switchMode(project.id, "business");
    expect(readRuleTables(project.folder).tables).toHaveLength(2);

    const rebuilt = buildRuleTables(project.folder);
    expect(rebuilt.tables).toEqual([]);
    expect(rebuilt.available).toBe(false);
    expect(rebuilt.unavailable).toBe(BUSINESS_RULE_TABLE_UNAVAILABLE);
    expect(rebuilt.issues.map((i) => i.kind)).not.toContain("outline_required");
  } finally {
    project.cleanup();
  }
});

test("独立商务标只按标题建已有规则表，不编造缺失的偏离表", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const chapters = [
      ...draftChapters(basis.candidates.slice(0, 1)),
      {
        id: "manual:00000000-0000-4000-8000-000000000001",
        title: "评分索引表",
        contentMode: "rule" as const,
        attribute: "general" as const,
      },
    ];
    saveOutlineDraft(basis.folder, {
      scopeVersion: basis.version,
      analysisConfirmedAt: basis.confirmedAt,
      analysisRevision: basis.analysisRevision,
      expectedVersion: 0,
      chapters,
    });
    const mappings = readOutlineScoreMappings(basis.folder)!;
    for (const item of mappings.items) {
      saveOutlineScoreMapping(basis.folder, {
        basisKey: mappings.basisKey,
        scoreId: item.scoreId,
        decision: { kind: "chapter", chapterId: chapters[0].id },
      });
    }
    const selection = readOutlineSelection(basis.folder);
    confirmOutlineSelection(basis.folder, selection.review!.reviewKey);
    basis.store.switchMode(basis.id, "business");

    const built = buildRuleTables(basis.folder);
    expect(built.available).toBe(true);
    expect(built.tables.map((t) => t.tableKey)).toEqual(["score_index"]);
    const index = built.tables[0];
    expect(index.result.key).toBe("score_index");
    if (index.result.key !== "score_index") throw new Error("unreachable");
    expect(index.result.rows.length).toBeGreaterThan(0);
    expect(
      index.result.rows.every((row) => row.chapterId === chapters[0].id),
    ).toBe(true);
  } finally {
    basis.cleanup();
  }
});
