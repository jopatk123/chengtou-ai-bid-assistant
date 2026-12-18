import { convertSectionMarkdown } from "../../apps/desktop/src/main/infra/content/section-markdown";
import { describe, expect, it } from "vitest";
import type { OutlineChapter } from "@chengtou/contracts";
import {
  builtinColumns,
  editableRuleColumns,
  inferRuleTableKey,
} from "@chengtou/contracts";
import {
  BUSINESS_RULE_TABLE_UNAVAILABLE,
  MISSING_RULE_TABLES_MESSAGE,
  emptyRuleTablesExportMessage,
  parseDeviationFromParagraphs,
  ruleTableHosts,
  ruleTablesAvailability,
} from "../../apps/desktop/src/main/modules/business/business-rule-tables";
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

function chapter(
  id: string,
  title: string,
  extra: Partial<OutlineChapter> = {},
): OutlineChapter {
  return {
    id,
    title,
    contentMode: extra.contentMode ?? "ai",
    attribute: extra.attribute ?? "general",
  };
}

describe("ruleTableHosts", () => {
  it("完整标无对应标题时回退到规则章和技术章", () => {
    const chapters = [
      chapter("biz", "投标函", { attribute: "business" }),
      chapter("rule", "附表", { contentMode: "rule" }),
      chapter("tech", "技术方案", { attribute: "technical" }),
    ];
    expect(ruleTableHosts(chapters, true)).toEqual([
      { chapter: chapters[1], key: "score_index" },
      { chapter: chapters[2], key: "deviation" },
    ]);
  });

  it("独立商务标只认标题，缺少章节时不编造映射", () => {
    const chapters = [
      chapter("biz", "投标函", { attribute: "business" }),
      chapter("index", "评分索引表", { contentMode: "rule" }),
      chapter("tech", "技术方案", { attribute: "technical" }),
    ];
    expect(ruleTableHosts(chapters, false)).toEqual([
      { chapter: chapters[1], key: "score_index" },
    ]);
    expect(ruleTableHosts(chapters.slice(0, 1), false)).toEqual([]);
  });
});

describe("ruleTablesAvailability", () => {
  it("独立商务标无对应章节且无已存表时不可用，文案提醒人工核对而不断言不适用", () => {
    expect(
      ruleTablesAvailability({
        mode: "business",
        tableCount: 0,
        titledKeys: [],
      }),
    ).toEqual({
      available: false,
      unavailable: BUSINESS_RULE_TABLE_UNAVAILABLE,
    });
    expect(BUSINESS_RULE_TABLE_UNAVAILABLE).toContain("人工核对");
    expect(BUSINESS_RULE_TABLE_UNAVAILABLE).not.toContain("不适用");
    expect(
      ruleTablesAvailability({
        mode: "business",
        tableCount: 0,
        titledKeys: ["score_index"],
      }).available,
    ).toBe(true);
    expect(
      ruleTablesAvailability({
        mode: "full",
        tableCount: 0,
        titledKeys: [],
      }),
    ).toEqual({ available: true });
  });
});

describe("emptyRuleTablesExportMessage", () => {
  it("独立商务标无技术目录时提醒人工核对，不要求去编制评分索引", () => {
    expect(
      emptyRuleTablesExportMessage({
        mode: "business",
        tableCount: 0,
        titledKeys: [],
      }),
    ).toBe(BUSINESS_RULE_TABLE_UNAVAILABLE);
    expect(
      emptyRuleTablesExportMessage({
        mode: "business",
        tableCount: 0,
        titledKeys: ["deviation"],
      }),
    ).toBe(MISSING_RULE_TABLES_MESSAGE);
    expect(
      emptyRuleTablesExportMessage({
        mode: "full",
        tableCount: 0,
        titledKeys: [],
      }),
    ).toBe(MISSING_RULE_TABLES_MESSAGE);
    expect(
      emptyRuleTablesExportMessage({
        mode: "technical",
        tableCount: 0,
        titledKeys: [],
      }),
    ).toBeUndefined();
    expect(
      emptyRuleTablesExportMessage({
        mode: "business",
        tableCount: 1,
        titledKeys: [],
      }),
    ).toBeUndefined();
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
