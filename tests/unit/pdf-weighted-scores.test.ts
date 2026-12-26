import { expect, test } from "vitest";
import { weightedScores } from "../../apps/desktop/src/main/infra/content/pdf-weighted-scores";
import { ensureWeightedSections } from "../../apps/desktop/src/main/modules/outline/initial-outline";
import {
  chapterDraftFromCandidate,
  type InitialOutlineProposal,
} from "@chengtou/contracts";
const at = (text: string, x: number, y: number) => ({
  text,
  x,
  y,
  width: text.length * 10,
  height: 10,
});
const header = [
  at("技术文件评分标准表", 200, 720),
  at("序", 60, 695),
  at("评审子项目名称", 100, 690),
  at("评审内容和标准", 260, 690),
  at("评分（分）", 430, 680),
  at("权重", 505, 690),
];
function row(no: number, weight: number, y: number) {
  return [
    at(String(no), 61, y),
    at("测试工序", 84, y + 6),
    at(String(no), 84, y - 6),
    at("核对标准", 197, y),
    at("A" + no, 450, y + 6),
    at("(满分 100 分)", 426, y - 6),
    at("B", 502, y),
    at(String(no), 508, y - 1),
    at("=" + weight + "%", 516, y),
  ];
}
const end = at("评标委员会成员总评分", 62, 520);
test("单页、跨页按坐标恢复不同权重，保留原式", () => {
  const first = [...header, ...row(1, 35, 640)],
    second = [...row(2, 65, 570), end];
  const result = weightedScores(first, second);
  expect(result?.pages).toBe(2);
  expect(result?.rows[2]).toEqual([
    "2",
    "测试工序2",
    "核对标准",
    "A2(满分100分)",
    "B2=65%",
    "65",
  ]);
  expect(weightedScores([...first, ...second])?.rows).toEqual(result?.rows);
});
test("缺行、断号、权重不闭合或子项编号错位都不构造评分表", () => {
  const first = [...header, ...row(1, 40, 640)];
  for (const parts of [
    [],
    row(3, 60, 570),
    row(2, 59, 570),
    row(2, 60, 570).map((p) => (p.text === "A2" ? { ...p, text: "A1" } : p)),
  ])
    expect(weightedScores(first, [...parts, end])).toBeUndefined();
  expect(weightedScores(first, row(2, 60, 570))).toBeUndefined();
});
test("AI 合并多个评分时逐项补节，已独立的小节保留", () => {
  const chapter = chapterDraftFromCandidate({ id: "c", title: "施工组织设计" });
  chapter.sections = [
    { title: "已有小节", focus: "保留写作要点", scoreIds: ["a"], children: [] },
    { title: "合并项", scoreIds: ["b", "c"], children: [] },
  ];
  const proposal: InitialOutlineProposal = {
    excluded: [],
    chapters: [
      {
        chapter,
        reason: "测试",
        added: true,
        scores: ["a", "b", "c"].map((id) => ({
          id,
          name: "工序" + id,
          points: 10,
        })),
      },
    ],
  };
  ensureWeightedSections(proposal);
  expect(chapter.sections.map((s) => s.title)).toEqual([
    "已有小节",
    "工序b",
    "工序c",
  ]);
  expect(chapter.sections.map((s) => s.scoreIds)).toEqual([
    ["a"],
    ["b"],
    ["c"],
  ]);
});

test("一个评分拆成多节时保留不同要点，不让局部标题掩盖原评分", () => {
  const chapter = chapterDraftFromCandidate({ id: "c", title: "施工组织设计" });
  chapter.sections = ["进度管理", "文明施工"].map((title) => ({
    title,
    focus: title + "措施",
    scoreIds: ["a"],
    children: [],
  }));
  ensureWeightedSections({
    excluded: [],
    chapters: [
      {
        chapter,
        reason: "测试",
        added: true,
        scores: [
          { id: "a", name: "实施难点2：安全文明施工与工程管理；", points: 10 },
        ],
      },
    ],
  });
  expect(chapter.sections[0]).toMatchObject({
    title: "安全文明施工与工程管理",
    focus: "进度管理措施；文明施工措施",
  });
});
