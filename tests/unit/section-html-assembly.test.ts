import { expect, test } from "vitest";
import { assertUniqueBlockIds } from "../../apps/desktop/src/main/infra/content/section-html-assembly";

const block = (id: string, text: string) =>
  `<!-- yibiao:block -->\n<p id="${id}">${text}</p>`;

test("跨节区块 ID 不重复时通过组装核对", () => {
  expect(() =>
    assertUniqueBlockIds([
      {
        id: "a",
        title: "甲",
        html: block("s1-b1", "一") + "\n\n" + block("s1-b2", "二"),
      },
      { id: "b", title: "乙", html: block("s2-b1", "三") },
    ]),
  ).not.toThrow();
  expect(() => assertUniqueBlockIds([])).not.toThrow();
});

test("跨节区块 ID 重复时拒绝并指出两个小节", () => {
  expect(() =>
    assertUniqueBlockIds([
      { id: "a", title: "甲", html: block("dup-b1", "一") },
      { id: "b", title: "乙", html: block("dup-b1", "二") },
    ]),
  ).toThrow("区块 id「dup-b1」在「甲」和「乙」中重复，无法组装。");
});

test("任一小节未通过校验时拒绝整份组装", () => {
  expect(() =>
    assertUniqueBlockIds([
      { id: "a", title: "甲", html: block("s1-b1", "一") },
      { id: "b", title: "乙", html: '<p id="s2-b1">缺少块标记</p>' },
    ]),
  ).toThrow("「乙」的正文未通过校验");
});
