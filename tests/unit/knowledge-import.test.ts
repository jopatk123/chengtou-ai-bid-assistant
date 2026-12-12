import { describe, expect, test } from "vitest";
import { chunkKnowledgeBlocks } from "../../apps/desktop/src/main/modules/library/knowledge-import";

describe("知识库分块", () => {
  test("按标题归组并保留来源范围", () => {
    const chunks = chunkKnowledgeBlocks([
      {
        ordinal: 1,
        kind: "heading",
        text: "智慧照明",
        level: 1,
        start: 1,
        end: 1,
        unit: "行",
      },
      {
        ordinal: 2,
        kind: "paragraph",
        text: "单灯控制器采用 NB-IoT 通信。",
        level: null,
        start: 2,
        end: 2,
        unit: "行",
      },
      {
        ordinal: 3,
        kind: "paragraph",
        text: "平台支持远程调光和故障告警。",
        level: null,
        start: 3,
        end: 4,
        unit: "行",
      },
      {
        ordinal: 4,
        kind: "heading",
        text: "运维服务",
        level: 1,
        start: 5,
        end: 5,
        unit: "行",
      },
      {
        ordinal: 5,
        kind: "paragraph",
        text: "建立巡检和抢修队伍。",
        level: null,
        start: 6,
        end: 6,
        unit: "行",
      },
    ]);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({
      heading: "智慧照明",
      headingLevel: 1,
      location: "第 2–4 行",
    });
    expect(chunks[0].text).toContain("NB-IoT");
    expect(chunks[1]).toMatchObject({
      heading: "运维服务",
      location: "第 6 行",
    });
  });

  test("超长段落拆块后仍指向同一来源", () => {
    const text = "运维".repeat(900);
    const chunks = chunkKnowledgeBlocks([
      {
        ordinal: 1,
        kind: "paragraph",
        text,
        level: null,
        start: 8,
        end: 9,
        unit: "行",
      },
    ]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.location === "第 8–9 行")).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join("")).toBe(text);
  });

  test("只有标题没有正文时不产生空分块", () => {
    expect(
      chunkKnowledgeBlocks([
        {
          ordinal: 1,
          kind: "heading",
          text: "空章节",
          level: 1,
          start: 1,
          end: 1,
          unit: "段",
        },
      ]),
    ).toEqual([]);
  });
});

test("拆块边界不串行，长段后的短段有独立出处，保留完整字符", () => {
  const long = "长".repeat(1199) + "𠮷吉";
  const chunks = chunkKnowledgeBlocks(
    ["前文", long, "后文", "段".repeat(1200)].map((text, i) => ({
      ordinal: i + 1,
      kind: "paragraph" as const,
      text,
      level: null,
      start: i + 1,
      end: i + 1,
      unit: "行" as const,
    })),
  );
  expect(chunks.map(({ location }) => location)).toEqual([
    "第 1 行",
    "第 2 行",
    "第 2 行",
    "第 3 行",
    "第 4 行",
  ]);
  expect(chunks[2].text).toBe("𠮷吉");
});
