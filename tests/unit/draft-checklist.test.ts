import { expect, test } from "vitest";
import { draftChecklist } from "../../apps/desktop/src/main/modules/export/draft-checklist";
import { convertModelSectionMarkdown } from "../../apps/desktop/src/main/modules/writing/model-section-markdown";
test("清单分列、按连续行压缩，保留核对原因，不读过期正文", () => {
  const body = convertModelSectionMarkdown(
    "test",
    [
      "【待填写：时间】和【待填写：时间】",
      "",
      "表：服务表",
      "|事项|响应|说明|",
      "|---|---|---|",
      "|甲|【待填写】|【待复核】|",
      "|乙|【待填写】|【待复核】|",
      "|丙|【待复核：签章】|【待复核】|",
      "|丁|【待填写】|【待复核】|",
    ].join("\n"),
  );
  if (!body.ok) throw Error("转换失败");
  const groups = draftChecklist({
    status: "no_current_body",
    chapters: [
      {
        status: "ready",
        title: "服务",
        id: "a",
        adoptedId: "b",
        source: { fileId: "file", generation: 1, ordinal: 2, label: "来源" },
        paragraphs: [],
        contentHtml: body.html,
      },
      { status: "stale", title: "人员", id: "c" },
    ],
  });
  expect(groups[0].tasks).toEqual([
    "正文 · 待填写：时间 · 第 1 块",
    "表 1 / 响应 · 待填写 · 第 1–2、4 行",
    "表 1 / 说明 · 待复核 · 第 1–4 行",
    "表 1 / 响应 · 待复核：签章 · 第 3 行",
  ]);
  expect(groups[1].tasks).toEqual(["复核已采用正文"]);
});

test("目录标题和正文分别定位，避免跳错编辑器", () => {
  const groups = draftChecklist({
    status: "no_current_body",
    chapters: [{ id: "a", title: "【待填写】", status: "missing" }],
  });
  expect(groups.map((g) => [g.step, g.tasks])).toEqual([
    ["outline", ["核对目录标题"]],
    ["writing", ["补充正文"]],
  ]);
});

test("模型在待填写后直接写明原因时也收进清单", () => {
  const groups = draftChecklist({
    status: "no_current_body",
    chapters: [
      {
        id: "x",
        title: "安全措施",
        status: "ready",
        adoptedId: "a",
        paragraphs: ["【待填写具体落实安排】及【待核实:证件】"],
        source: { fileId: "pdf", generation: 1, ordinal: 1, label: "来源" },
      },
    ],
  });
  expect(groups[0].tasks).toEqual([
    "正文 · 待填写具体落实安排 · 第 1 块",
    "正文 · 待核实:证件 · 第 1 块",
  ]);
});
