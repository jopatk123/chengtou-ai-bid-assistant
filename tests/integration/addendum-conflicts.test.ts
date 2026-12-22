import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import type { SourceBlock } from "@chengtou/contracts";
import {
  decideAddendumConflict,
  listAddendumConflicts,
} from "../../apps/desktop/src/main/modules/analysis/addendum-conflicts";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  importSource,
  setSourceRole,
} from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";

test("补遗条款逐条确认后工作副本按决议取舍，未确认时不能锁定范围", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-addendum-"));
  try {
    const store = new ProjectStore(root);
    const project = store.create("补遗对照");
    const folder = store.projectFolder(project.id);
    const tender = await importSource(
      folder,
      resolve("resources/fixtures/tender.docx"),
    );
    await convertSource(folder, tender.sourceId);
    const addendum = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, addendum.sourceId);
    setSourceRole(folder, addendum.sourceId, "addendum");

    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      const add = (sourceId: string, block: SourceBlock) =>
        db
          .prepare("INSERT INTO source_block VALUES (?,1,?,?)")
          .run(sourceId, block.ordinal, JSON.stringify(block));
      add(tender.sourceId, {
        ordinal: 10,
        kind: "paragraph",
        text: "4.2.4 车辆配置：抢修车辆不少于 2 辆。",
      });
      add(tender.sourceId, {
        ordinal: 11,
        kind: "paragraph",
        text: "第四条 投标保证金：人民币 5 万元。",
      });
      add(addendum.sourceId, {
        ordinal: 10,
        kind: "paragraph",
        text: "4.2.4 车辆配置：删除「抢修车辆不少于 2 辆」，其余不变。",
      });
      add(addendum.sourceId, {
        ordinal: 11,
        kind: "paragraph",
        text: "第四条 投标保证金调整为人民币 3 万元。",
      });
      add(addendum.sourceId, {
        ordinal: 12,
        kind: "paragraph",
        text: "新增：投标人须提供近三年同类业绩证明。",
      });
      // 既没有条款号也没有改动关键词的段落，以及补遗自身的章节标题，都不算条款。
      add(addendum.sourceId, {
        ordinal: 13,
        kind: "paragraph",
        text: "本补遗自发布之日起生效。",
      });
      add(addendum.sourceId, {
        ordinal: 14,
        kind: "heading",
        level: 1,
        text: "一、修改内容",
      });
    } finally {
      db.close();
    }

    const key = (ordinal: number) => `${addendum.sourceId}:1:${ordinal}`;
    expect(
      listAddendumConflicts(folder).map((conflict) => [
        conflict.key,
        conflict.kind,
        conflict.clause,
        conflict.original?.fileId,
        conflict.original?.ordinal,
        conflict.decision,
      ]),
    ).toEqual([
      [key(10), "repeal", "4.2.4", tender.sourceId, 10, "pending"],
      [key(11), "modify", "四", tender.sourceId, 11, "pending"],
      [key(12), "add", undefined, undefined, undefined, "pending"],
    ]);

    const options = projectScopes(folder);
    confirmScope(folder, options.revision, options.candidates[1].id);
    const undecided = previewRange(folder);
    expect(undecided.pendingAddenda).toBe(3);
    expect(() => confirmRange(folder, undecided.token)).toThrow(
      "还有 3 条补遗条款待确认",
    );

    expect(() =>
      decideAddendumConflict(folder, key(10), "other" as never),
    ).toThrow("补遗决议无效");
    expect(() =>
      decideAddendumConflict(folder, "missing:1:1", "adopt_revised"),
    ).toThrow("补遗条款不存在或已变化");

    decideAddendumConflict(folder, key(10), "adopt_revised");
    decideAddendumConflict(folder, key(11), "adopt_revised");
    decideAddendumConflict(folder, key(12), "keep_original");
    const preview = previewRange(folder);
    expect(preview.pendingAddenda).toBe(0);
    expect(preview.copy.addendumDecisions).toEqual([
      { key: key(10), decision: "adopt_revised" },
      { key: key(11), decision: "adopt_revised" },
      { key: key(12), decision: "keep_original" },
    ]);
    const ordinals = (sourceId: string) =>
      preview.copy.files
        .find((file) => file.id === sourceId)
        ?.blocks.map((block) => block.ordinal);
    // 以补遗为准的两条去掉原文条款；保留原文的一条去掉补遗条款。
    expect(ordinals(tender.sourceId)).toEqual([0, 1, 2, 3]);
    expect(ordinals(addendum.sourceId)).toEqual([2, 3, 10, 11, 13, 14]);

    expect(confirmRange(folder, preview.token)).toBe(1);
    expect(store.open(project.id)?.steps.import).toBe("completed");
    const markdown = readFileSync(
      join(folder, "sources/working/scope-1.md"),
      "utf8",
    );
    expect(markdown).toContain(`${addendum.sourceId} / 1 / 10`);
    expect(markdown).not.toContain(`${tender.sourceId} / 1 / 10`);
    expect(markdown).not.toContain(`${addendum.sourceId} / 1 / 12`);

    // 重复记录同一决议不改动已锁定范围；改决议后须重新核对。
    decideAddendumConflict(folder, key(10), "adopt_revised");
    expect(store.open(project.id)?.steps.import).toBe("completed");
    decideAddendumConflict(folder, key(12), "adopt_revised");
    expect(store.open(project.id)?.steps.import).toBe("stale");
    expect(() => confirmRange(folder, preview.token)).toThrow();

    // 角色变化后该文件的旧决议作废，改回补遗须重新逐条确认。
    setSourceRole(folder, addendum.sourceId, "tender");
    expect(listAddendumConflicts(folder)).toEqual([]);
    setSourceRole(folder, addendum.sourceId, "addendum");
    expect(
      listAddendumConflicts(folder).map(({ decision }) => decision),
    ).toEqual(["pending", "pending", "pending"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
