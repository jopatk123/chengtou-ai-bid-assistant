import { expect, test } from "vitest";
import {
  sectionFigureSignatures,
  sectionPreviewBlocks,
  sectionPreviewParagraphs,
} from "../../apps/desktop/src/main/infra/content/section-html-blocks";

const assetId = "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";
const block = (html: string) => "<!-- yibiao:block -->\n" + html;

test("读取配图预览块：生成方式、版式、提示词、图片说明、图注和资源编号", () => {
  const html = block(
    '<figure id="route" data-yb-generation="ai_image" data-yb-size="tall" data-yb-fit="cover">' +
      '<template data-yb-role="prompt">厂区鸟瞰 &lt;示意&gt;</template>' +
      `<img alt="厂区鸟瞰 &amp; 管网" data-yb-asset-ref="${assetId}">` +
      "<figcaption>图 1 <strong>厂区</strong>鸟瞰</figcaption></figure>",
  );
  const blocks = sectionPreviewBlocks(html);
  expect(blocks).toEqual([
    {
      kind: "figure",
      generation: "ai_image",
      size: "tall",
      fit: "cover",
      alt: "厂区鸟瞰 & 管网",
      caption: "图 1 厂区鸟瞰",
      prompt: "厂区鸟瞰 <示意>",
      assetId,
    },
  ]);
  expect(sectionPreviewParagraphs(blocks)).toEqual(["图 1 厂区鸟瞰"]);
  expect(sectionFigureSignatures(blocks)).toEqual([JSON.stringify(blocks[0])]);
});

test("尚未绑定资源或没有图注的配图不贡献正文段落", () => {
  const html = block(
    '<figure id="route" data-yb-generation="original" data-yb-size="square" data-yb-fit="contain">' +
      '<template data-yb-role="prompt">原方案平面图</template>' +
      '<img alt="原方案平面图">' +
      "<figcaption></figcaption></figure>",
  );
  const blocks = sectionPreviewBlocks(html);
  expect(blocks).toMatchObject([
    {
      kind: "figure",
      assetId: null,
      alt: "原方案平面图",
      caption: "",
      prompt: "原方案平面图",
    },
  ]);
  expect(sectionPreviewParagraphs(blocks)).toEqual([]);
});

test("段落、列表和表格的预览块按正文顺序展开", () => {
  const html = [
    block('<p id="intro">首段<br>换行</p>'),
    block('<ol id="steps" start="3"><li>登记</li><li>复核</li></ol>'),
    block(
      '<table id="records" data-yb-preset="headerRow"><caption>记录表</caption>' +
        '<thead><tr><th scope="col">环节</th><th scope="col">内容</th></tr></thead>' +
        "<tbody><tr><td>巡检</td><td>核对</td></tr></tbody></table>",
    ),
  ].join("\n\n");
  const blocks = sectionPreviewBlocks(html);
  expect(blocks).toEqual([
    { kind: "paragraph", text: "首段\n换行" },
    { kind: "list", start: 3, items: ["登记", "复核"] },
    {
      kind: "table",
      caption: "记录表",
      headings: ["环节", "内容"],
      rows: [["巡检", "核对"]],
    },
  ]);
  expect(sectionPreviewParagraphs(blocks)).toEqual([
    "首段\n换行",
    "登记",
    "复核",
    "记录表",
    "环节 内容",
    "巡检 核对",
  ]);
  expect(sectionFigureSignatures(blocks)).toEqual([]);
});
