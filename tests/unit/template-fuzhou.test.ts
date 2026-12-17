import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import {
  extractBlocks,
  extractTemplateBlocks,
} from "../../apps/desktop/src/main/infra/content/docx-blocks";
import {
  findBidFormatRange,
  sliceDocxByBlocks,
} from "../../apps/desktop/src/main/modules/template/template-docx-slice";
import { scanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-scan";
import { chaptersFromBlocks } from "../../apps/desktop/src/main/modules/template/template-chapters";
import { renderBusinessDraft } from "../../apps/desktop/src/main/modules/business/business-fill-docx";

const file =
  existsSync("测试项目") &&
  readdirSync("测试项目").find(
    (f) =>
      f.includes("福州海关缉私局海水上新型洞察感知技术服务项目招标文件") &&
      f.endsWith(".docx") &&
      !f.startsWith("~"),
  );
test.skipIf(!file)(
  "福州海关原件抽章后识别表单、保留签章并验证回填位置",
  async () => {
    const original = readFileSync("测试项目/" + file);
    const range = findBidFormatRange(await extractBlocks(original))!;
    const blank = await sliceDocxByBlocks(
      original,
      range.startBlock,
      range.endBlock,
    );
    const blocks = await extractTemplateBlocks(blank);
    const chapters = chaptersFromBlocks(blocks, "底稿").map((c, i) => ({
      ...c,
      id: String(i),
    }));
    expect(chapters.map((c) => c.title)).toContain("二-1单位授权书（若有）");
    const fields = scanTemplateFields(blocks, chapters);
    expect(fields.filter((f) => f.signature)).toHaveLength(29);
    expect(
      fields.some(
        (f) => f.name.includes("※注意") || f.name.includes("涉及投标人"),
      ),
    ).toBe(false);
    const result = await renderBusinessDraft(
      blank,
      fields.map((f, i) => ({
        id: String(i),
        chapter_id: f.chapterId,
        name: f.name,
        context: f.context,
        signature: Number(f.signature),
        kind: f.kind,
        status: "filled",
        value_json: '"回填测试"',
      })),
      chapters,
    );
    const attachments = fields.filter((f) => f.kind === "attachment");
    expect(attachments.map((f) => f.name)).toContain(
      "单位负责人、投标人代表的身份证正反面复印件",
    );
    expect(result.skipped).toHaveLength(29 + attachments.length);
    expect(result.filled).toBe(fields.length - result.skipped.length);
    const output = await extractTemplateBlocks(result.output);
    expect(
      output.some((block) =>
        block.text
          .replace(/\s/g, "")
          .includes("关于回填测试项目（项目编号：回填测试）"),
      ),
    ).toBe(true);
  },
);
