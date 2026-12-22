import { expect, test } from "vitest";
import {
  draftTocAnchors,
  tocParagraphs,
  verifyDraftToc,
} from "../../apps/desktop/src/main/modules/export/draft-toc";

test("书签名清洗成 Word 允许的字符，截断到 40 个字符且互不重复", () => {
  const anchors = draftTocAnchors([
    { id: "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f" },
    { id: "章节/一" },
    { id: "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f" },
    { id: "x".repeat(80) },
  ]);
  expect(anchors.map(({ id }) => id)).toEqual([1, 2, 3, 4]);
  const names = anchors.map(({ name }) => name);
  expect(names[1]).toBe("ch_2_____");
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) {
    expect(name).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,39}$/);
  }
  // 同一份章节每次得到相同的书签名。
  expect(draftTocAnchors([{ id: "章节/一" }])).toEqual([
    { id: 1, name: "ch_1_____" },
  ]);
});

const anchors = draftTocAnchors([{ id: "chapter-1" }]);

const tocField =
  '<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  "<w:r><w:t>目录</w:t></w:r>" +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';

const pageRef = (name: string) =>
  '<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
  `<w:r><w:instrText xml:space="preserve"> PAGEREF ${name} </w:instrText></w:r>` +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  "<w:r><w:t>待更新</w:t></w:r>" +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';

const heading = (name = "ch_1_chapter_1", id = "1") =>
  `<w:p><w:bookmarkStart w:id="${id}" w:name="${name}"/><w:r><w:t>第一章</w:t></w:r><w:bookmarkEnd w:id="${id}"/></w:p>`;

const document = (body: string) =>
  `<w:document><w:body>${body}</w:body></w:document>`;

test("目录页段落含目录标题、目录域和正文起始页的页码引用", () => {
  const paragraphs = tocParagraphs(anchors);
  expect(paragraphs).toContain('<w:pStyle w:val="TocTitle"/>');
  expect(paragraphs).toContain(" TOC ");
  expect(paragraphs).toContain(" PAGEREF ch_1_chapter_1 ");
  expect(tocParagraphs([])).not.toContain("PAGEREF");
});

test("组装结果里的书签与域关联正确时通过复查", () => {
  expect(() =>
    verifyDraftToc(
      document(tocField + pageRef("ch_1_chapter_1") + heading()),
      anchors,
    ),
  ).not.toThrow();
});

test.each([
  [
    "书签没有结束标记",
    tocField + '<w:p><w:bookmarkStart w:id="1" w:name="ch_1_chapter_1"/></w:p>',
    "起止标记不配对",
  ],
  [
    "书签名重复",
    tocField + heading() + heading("ch_1_chapter_1", "2"),
    "书签名重复",
  ],
  ["章节书签缺失", tocField, "章节书签 ch_1_chapter_1 缺失"],
  [
    "域没有结束标记",
    tocField.replace('<w:r><w:fldChar w:fldCharType="end"/></w:r>', "") +
      heading(),
    "域没有结束标记",
  ],
  ["没有目录域", pageRef("ch_1_chapter_1") + heading(), "目录域缺失或重复"],
  ["目录域重复", tocField + tocField + heading(), "目录域缺失或重复"],
  [
    "页码引用指向不存在的书签",
    tocField + pageRef("ch_9_missing") + heading(),
    "页码引用指向不存在的书签 ch_9_missing",
  ],
])("复查拒绝%s的正文", (_, body, reason) => {
  expect(() => verifyDraftToc(document(body), anchors)).toThrow(reason);
});

test("拒绝缺失、重复或指向第二章的正文起始页引用", () => {
  const two = draftTocAnchors([{ id: "first" }, { id: "second" }]);
  const chapters = heading(two[0].name) + heading(two[1].name, "2");
  for (const ref of [
    "",
    pageRef(two[0].name).repeat(2),
    pageRef(two[1].name),
  ]) {
    expect(() =>
      verifyDraftToc(document(tocField + ref + chapters), two),
    ).toThrow("只能引用首章一次");
  }
});

test("拒绝书签倒序闭合、独立域指令或没有分隔符的目录域", () => {
  const ref = pageRef(anchors[0].name);
  const reversed =
    '<w:bookmarkEnd w:id="1"/><w:bookmarkStart w:id="1" w:name="ch_1_chapter_1"/>';
  expect(() =>
    verifyDraftToc(document(tocField + ref + reversed), anchors),
  ).toThrow("不配对");
  for (const bad of [
    "<w:instrText>TOC</w:instrText>",
    tocField.replace('<w:fldChar w:fldCharType="separate"/>', ""),
  ]) {
    expect(() =>
      verifyDraftToc(document(bad + ref + heading()), anchors),
    ).toThrow("域");
  }
});
