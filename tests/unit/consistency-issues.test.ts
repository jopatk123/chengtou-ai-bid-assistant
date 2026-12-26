import { expect, test } from "vitest";
import { collectConsistencyIssues } from "../../apps/desktop/src/main/modules/writing/consistency-issues";

const section = (
  chapterId: string,
  title: string,
  paragraphs: string[],
  number = "1.1",
) => ({ chapterId, number, title, paragraphs });

test("台账有该主体时与台账比对，并定位到小节", () => {
  const issues = collectConsistencyIssues(
    [
      section("a", "甲", ["采购人：甲公司"]),
      section("b", "乙", ["采购人：乙公司，联系电话：0571-87654321"]),
    ],
    [
      { subject: "采购人", expected: "甲公司", origin: "analysis" },
      { subject: "联系电话", expected: "0571-12345678", origin: "analysis" },
    ],
  );
  expect(issues).toHaveLength(2);
  expect(issues[0]).toMatchObject({
    subject: "采购人",
    expected: "甲公司",
    expectedOrigin: "analysis",
    found: "乙公司",
    chapterId: "b",
    number: "1.1",
    title: "乙",
    excerpt: "采购人：乙公司",
  });
  expect(issues[0].expectedChapterId).toBeUndefined();
  expect(issues[1]).toMatchObject({
    subject: "联系电话",
    found: "0571-87654321",
    chapterId: "b",
  });
});

test("台账缺该主体时与先出现的正文表述比对", () => {
  const issues = collectConsistencyIssues(
    [
      section("a", "甲", ["服务期限：30日历天"]),
      section("b", "乙", ["服务期限：45日历天"]),
      section("c", "丙", ["服务期限：30日历天"]),
    ],
    [],
  );
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatchObject({
    subject: "服务期限",
    expected: "30日历天",
    expectedOrigin: "section",
    expectedChapterId: "a",
    found: "45日历天",
    chapterId: "b",
  });
});

test("正文与台账口径一致时不列冲突", () => {
  expect(
    collectConsistencyIssues(
      [section("a", "甲", ["本项目服务期限：合同签订后30日内。"])],
      [
        {
          subject: "服务期限",
          expected: "合同签订后30日内",
          origin: "fact",
        },
      ],
    ),
  ).toEqual([]);
});

test("施工正文写工期时与服务期限台账比对", () => {
  expect(
    collectConsistencyIssues(
      [section("a", "基坑", ["工期：768日历天"])],
      [
        {
          subject: "服务期限",
          expected: "768日历天",
          origin: "fact",
        },
      ],
    ),
  ).toEqual([]);
  expect(
    collectConsistencyIssues(
      [section("a", "基坑", ["工期：960日历天"])],
      [
        {
          subject: "服务期限",
          expected: "768日历天",
          origin: "fact",
        },
      ],
    ),
  ).toMatchObject([{ subject: "服务期限", found: "960日历天" }]);
});

test("冲突编号由主体、章节和两个表述决定", () => {
  const ledger = [
    { subject: "采购人", expected: "甲公司", origin: "analysis" },
  ] as const;
  const sections = [section("a", "甲", ["采购人：乙公司"])];
  const [first] = collectConsistencyIssues(sections, ledger);
  const [second] = collectConsistencyIssues(sections, ledger);
  expect(first.id).toBe(second.id);
  expect(first.id).toMatch(/^[a-f0-9]{16}$/);
});
