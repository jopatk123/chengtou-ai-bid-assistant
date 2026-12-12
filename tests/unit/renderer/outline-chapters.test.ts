import { describe, expect, test } from "vitest";
import type { OutlineDraftChapter } from "@chengtou/contracts";
import {
  allowedModes,
  appendChapter,
  moveChapter,
  removeChapter,
  renameChapter,
  reorderChapter,
  setChapterAttribute,
  setChapterMode,
  setChapterNote,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/outline/outline-chapters";

function chapter(
  id: string,
  title = id,
  overrides: Partial<OutlineDraftChapter> = {},
): OutlineDraftChapter {
  return {
    id,
    title,
    contentMode: "ai",
    attribute: "general",
    ...overrides,
  };
}

const three = [chapter("a"), chapter("b"), chapter("c")];

describe("一级目录编辑", () => {
  test("改名和调序都不改变章节 ID", () => {
    const renamed = renameChapter(three, 1, "新的标题");
    expect(renamed.map(({ id }) => id)).toEqual(["a", "b", "c"]);
    const moved = moveChapter(renamed, 1, -1);
    expect(moved.map(({ id, title }) => [id, title])).toEqual([
      ["b", "新的标题"],
      ["a", "a"],
      ["c", "c"],
    ]);
  });

  test("移动越界时原样返回", () => {
    expect(moveChapter(three, 0, -1)).toBe(three);
    expect(moveChapter(three, 2, 1)).toBe(three);
    expect(reorderChapter(three, 0, 0)).toBe(three);
  });

  test("拖动排序把节点插到目标位置", () => {
    expect(reorderChapter(three, 2, 0).map(({ id }) => id)).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(reorderChapter(three, 0, 2).map(({ id }) => id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  test("换属性时非法内容模式落到新属性的默认值", () => {
    const [toc] = setChapterAttribute(three, 0, "toc");
    expect(toc).toMatchObject({ attribute: "toc", contentMode: "toc" });
    // 目录不能配 AI 写作；改属性不改 ID。
    expect(toc.id).toBe("a");
    const [pricing] = setChapterAttribute(three, 0, "pricing");
    expect(pricing.contentMode).toBe("rule");
  });

  test("不接受与属性冲突的内容模式", () => {
    const business = [
      chapter("a", "a", { attribute: "business", contentMode: "template" }),
    ];
    expect(setChapterMode(business, 0, "ai")).toBe(business);
    expect(setChapterMode(business, 0, "manual")[0].contentMode).toBe("manual");
  });

  test("写作要求可写可清，空白视为清除", () => {
    const withNote = setChapterNote(three, 0, "  突出运维经验  ");
    expect(withNote[0].note).toBe("突出运维经验");
    const cleared = setChapterNote(withNote, 0, "   ");
    expect(cleared[0].note).toBeUndefined();
  });

  test("移出与新增只动数组，不影响其他章节", () => {
    expect(removeChapter(three, 1).map(({ id }) => id)).toEqual(["a", "c"]);
    expect(appendChapter(three, chapter("d")).map(({ id }) => id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  test("属性决定可选内容模式", () => {
    expect(allowedModes("toc")).toEqual(["toc"]);
    expect(allowedModes("pricing")).toEqual(["rule", "template", "manual"]);
    expect(allowedModes("technical")).toEqual(["ai", "manual", "other"]);
  });
});
