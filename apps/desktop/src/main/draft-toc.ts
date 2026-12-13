import type { DraftExportChapter } from "@chengtou/contracts";
import { wordField, wordParagraph, wordRun } from "./draft-word-ml";
import { attr, parseXml, type XmlNode } from "./infra/openxml/xml-node";

/** 目录域：按三级标题生成可点击的目录，页码由办公软件更新域得到（架构 §10.4 路线 A）。 */
const TOC_CODE = 'TOC \\o "1-3" \\h \\z \\u';
const TOC_CACHED = "【目录待更新】请在 WPS 中全选后按 F9 更新域。";
/** 目录可用菜单单独更新，页码引用只能按 F9 更新，缓存值写明做法。 */
const PAGE_REF_CACHED = "待按 F9 更新";

/** Word 的书签名不超过 40 个字符，只含字母、数字和下划线，并以字母开头。 */
const MAX_BOOKMARK_NAME = 40;

export interface DraftTocAnchor {
  /** 文档内唯一的书签编号，起止标记按它配对。 */
  id: number;
  name: string;
}

/**
 * 每个章节标题一个书签。序号在前保证截断后仍然唯一，章节编号清洗掉
 * 书签名不允许的字符；同一快照的编号和名称每次相同。
 */
export function draftTocAnchors(
  chapters: readonly Pick<DraftExportChapter, "id">[],
): DraftTocAnchor[] {
  return chapters.map((chapter, index) => {
    const prefix = `ch_${index + 1}_`;
    const cleaned = chapter.id.replace(/[^A-Za-z0-9_]/g, "_");
    return {
      id: index + 1,
      name:
        prefix +
        cleaned.slice(0, Math.max(0, MAX_BOOKMARK_NAME - prefix.length)),
    };
  });
}

/** 目录页：目录标题、目录域和正文起始页的页码引用；没有章节时不写页码引用。 */
export function tocParagraphs(
  anchors: readonly DraftTocAnchor[],
  startPage?: number,
): string {
  const blocks = [
    wordParagraph(wordRun("目录"), "TocTitle"),
    wordParagraph(wordField(TOC_CODE, TOC_CACHED)),
  ];
  const [first] = anchors;
  if (first) {
    blocks.push(
      wordParagraph(
        wordRun("正文起始页：") +
          wordField(
            `PAGEREF ${first.name}`,
            startPage?.toString() ?? PAGE_REF_CACHED,
          ),
      ),
    );
  }
  return blocks.join("");
}

/**
 * 组装后复查正文里的书签与域（架构 §10.4）：书签起止配对且名称唯一，
 * 每个章节都有书签，域成对，目录域恰好一个，页码引用都指向已有书签。
 * 有出入说明组装逻辑有问题，宁可不写出文件也不能发布页码引用失效的导出件。
 */
export function verifyDraftToc(
  document: string,
  anchors: readonly DraftTocAnchor[],
): void {
  const root = parseXml(document);
  const failure = (reason: string) =>
    new Error(`目录与书签组装校验失败：${reason}`);

  // 生成器只写不嵌套的章节书签和复杂域。按实际顺序检查，防止起止数量相同却错配。
  const names = new Set<string>();
  const ids = new Set<string>();
  const codes: string[] = [];
  let frontCodeCount = 0;
  let bookmark: string | undefined;
  let field: "instruction" | "result" | undefined;
  let instruction = "";
  function visit(node: XmlNode) {
    if (node.name === "w:bookmarkStart") {
      const name = attr(node, "w:name");
      const id = attr(node, "w:id");
      if (!name || names.has(name)) throw failure("书签名重复或缺失");
      if (!id || bookmark || ids.has(id)) throw failure("书签起止标记不配对");
      const expected = anchors[names.size];
      if (!expected || expected.name !== name || String(expected.id) !== id)
        throw failure("章节书签编号或顺序不符");
      names.add(name);
      ids.add(id);
      bookmark = id;
    } else if (node.name === "w:bookmarkEnd") {
      if (!bookmark || bookmark !== attr(node, "w:id"))
        throw failure("书签起止标记不配对");
      bookmark = undefined;
    } else if (node.name === "w:fldChar") {
      const type = attr(node, "w:fldCharType");
      if (type === "begin" && !field) {
        field = "instruction";
        instruction = "";
      } else if (
        type === "separate" &&
        field === "instruction" &&
        instruction.trim()
      ) {
        field = "result";
      } else if (type === "end" && field === "result") {
        codes.push(instruction.trim());
        if (!names.size) frontCodeCount++;
        field = undefined;
      } else throw failure("域起止标记不配对");
    } else if (node.name === "w:instrText") {
      if (field !== "instruction") throw failure("域指令位置不正确");
      instruction += node.text;
    }
    for (const item of node.children) visit(item);
  }
  visit(root);
  if (bookmark) throw failure("书签起止标记不配对");
  if (names.size !== anchors.length)
    throw failure("章节书签 " + anchors[names.size].name + " 缺失");
  if (field) throw failure("域没有结束标记");
  if (codes.filter((code) => code === TOC_CODE).length !== 1)
    throw failure("目录域缺失或重复");
  const targets = codes
    .filter((code) => /^PAGEREF\b/.test(code))
    .map((code) => code.split(/\s+/)[1]);
  for (const target of targets) {
    if (!names.has(target)) throw failure("页码引用指向不存在的书签 " + target);
  }
  // 正文规则表可多次引用任意章节，只有目录页必须恰好引用首章一次。
  const frontTargets = codes
    .slice(0, frontCodeCount)
    .filter((code) => /^PAGEREF\b/.test(code));
  if (
    frontTargets.length !== (anchors.length ? 1 : 0) ||
    frontTargets[0]?.split(/\s+/)[1] !== anchors[0]?.name
  )
    throw failure("正文起始页必须且只能引用首章一次");
}
