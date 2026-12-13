import { convertSectionMarkdown } from "../../apps/desktop/src/main/infra/content/section-markdown";
import { describe, expect, it } from "vitest";
import {
  builtinColumns,
  editableRuleColumns,
  inferRuleTableKey,
} from "@chengtou/contracts";
import { parseDeviationFromParagraphs } from "../../apps/desktop/src/main/modules/business/business-rule-tables";
import {
  missingRulePageTargets,
  ruleTableWordXml,
} from "../../apps/desktop/src/main/modules/business/rule-table-word-ml";
import type { RuleTable } from "@chengtou/contracts";

describe("rule-table contracts", () => {
  it("从标题识别表类型", () => {
    expect(inferRuleTableKey("评分索引表")).toBe("score_index");
    expect(inferRuleTableKey("技术偏离表")).toBe("deviation");
    expect(inferRuleTableKey("投标函")).toBeNull();
  });

  it("内置列与可编辑列", () => {
    expect(builtinColumns("score_index")).toContain("page");
    expect(editableRuleColumns("score_index")).toEqual(["summary"]);
    expect(editableRuleColumns("deviation")).toContain("conclusion");
  });
});

describe("parseDeviationFromParagraphs", () => {
  it("从采用后的结构化正文提取响应，跳过无关表格并按各自的列序读取", () => {
    const markdown = [
      "表：人员",
      "| 姓名 | 岗位 |",
      "| --- | --- |",
      "| 李四 | 经理 |",
      "",
      "表：响应",
      "| 投标响应 | 技术和服务要求 | 是否偏离 |",
      "| --- | --- | --- |",
      "| 每日巡检 | 运维服务 | 无偏离 |",
    ].join("\n");
    const converted = convertSectionMarkdown(markdown, "test");
    if (!converted.ok) throw new Error(converted.issue.message);
    for (const rows of [
      parseDeviationFromParagraphs(["已压平"], "sec", converted.html),
      parseDeviationFromParagraphs([markdown], "sec"),
    ]) {
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        requirement: "运维服务",
        response: "每日巡检",
        conclusion: "无偏离",
      });
    }
  });

  it("从 Markdown 响应表抽出偏离行", () => {
    const paragraphs = [
      [
        "| 技术和服务要求 | 投标响应 | 是否偏离及说明 |",
        "| --- | --- | --- |",
        "| 提供运维服务 | 依据「团队」：已配置【待复核：确认人员安排】 | 【待复核】 |",
      ].join("\n"),
    ];
    const rows = parseDeviationFromParagraphs(paragraphs, "sec-1");
    expect(rows).toHaveLength(1);
    expect(rows[0].requirement).toContain("运维");
    expect(rows[0].conclusion).toContain("待复核");
    expect(rows[0].sourceSectionId).toBe("sec-1");
  });
});

describe("ruleTableWordXml", () => {
  it("评分索引页码列写 PAGEREF 域", () => {
    const table: RuleTable = {
      id: "t1",
      chapterNodeId: "ch1",
      tableKey: "score_index",
      config: {
        columns: [...builtinColumns("score_index")],
        source: "builtin",
      },
      result: {
        key: "score_index",
        rows: [
          {
            id: "r1",
            scoreId: "s1",
            scoreName: "技术方案",
            points: 10,
            chapterId: "ch-tech",
            chapterTitle: "1 技术方案",
            page: { kind: "pageref", chapterId: "ch-tech" },
            summary: "见技术方案章",
          },
        ],
      },
      status: "confirmed",
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      needsReview: false,
    };
    const xml = ruleTableWordXml(table, new Map([["ch-tech", "ch_1_ch_tech"]]));
    expect(xml).toContain("PAGEREF ch_1_ch_tech");
    expect(xml).toContain('w:dirty="true"');
    expect(xml).toContain("技术方案");
  });

  it("页码目标不在导出范围时列出", () => {
    const table: RuleTable = {
      id: "t1",
      chapterNodeId: "ch1",
      tableKey: "score_index",
      config: {
        columns: [...builtinColumns("score_index")],
        source: "builtin",
      },
      result: {
        key: "score_index",
        rows: [
          {
            id: "r1",
            scoreId: "s1",
            scoreName: "实施方案",
            points: 5,
            chapterId: "missing",
            chapterTitle: "缺章",
            page: { kind: "pageref", chapterId: "missing" },
            summary: null,
          },
        ],
      },
      status: "confirmed",
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      needsReview: false,
    };
    expect(missingRulePageTargets([table], new Set(["other"]))).toHaveLength(1);
  });
});
