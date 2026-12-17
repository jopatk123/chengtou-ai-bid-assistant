import { expect, test } from "vitest";
import { candidateWarnings } from "../../apps/desktop/src/main/modules/writing/candidate-review";
import type { SectionModelMaterialData } from "@chengtou/contracts";
test("篇幅、占位符、评分出处及响应表分别核对", () => {
  const plan: SectionModelMaterialData["plan"] = {
    targetWords: 100,
    wantsTable: false,
    wantsImage: false,
    figureMethods: [],
    figureQuota: 0,
    focus: "实施",
  };
  const body = {
    html: '<!-- yibiao:block -->\n<p id="p1">' + "实".repeat(100) + "</p>",
    citations: [],
  };
  expect(candidateWarnings(body, { plan, criteria: [] })).toEqual([]);
  expect(
    candidateWarnings(
      { ...body, html: '<!-- yibiao:block -->\n<p id="p1">【待填写】</p>' },
      {
        plan,
        criteria: [
          { sourceId: "source-2", name: "进度", points: 3, criterion: "进度" },
        ],
      },
    ),
  ).toHaveLength(3);
  expect(
    candidateWarnings(body, { plan, criteria: [], responseColumns: ["要求"] }),
  ).toEqual(["逐项核对响应表"]);
});
