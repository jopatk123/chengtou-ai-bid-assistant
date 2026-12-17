import { expect, test } from "vitest";
import {
  rankReferences,
  suggestDiagram,
} from "../../apps/desktop/src/main/modules/writing/writing-recommendations";
test("知识推荐忽略通用表述，按业务词重合数排序", () => {
  expect(
    rankReferences(
      ["应急服务方案", "巡检评分"],
      [
        { id: "a", title: "技术服务方案" },
        { id: "b", title: "巡检作业指导书" },
        { id: "c", title: "应急巡检记录" },
      ],
    ),
  ).toEqual(["c", "b"]);
  expect(suggestDiagram("项目组织架构")).toBe(true);
  expect(suggestDiagram("培训计划")).toBe(false);
});
