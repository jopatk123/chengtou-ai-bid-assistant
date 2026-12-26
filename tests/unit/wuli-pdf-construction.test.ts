import { extractTechnicalScores } from "../../apps/desktop/src/main/modules/outline/technical-scores";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import {
  detectTenderKind,
  finalExportBlockers,
  type BusinessDraftSnapshot,
} from "@chengtou/contracts";
import { extractDelivery } from "../../apps/desktop/src/main/delivery";
import {
  loadPdfjs,
  extractPdfBlocks,
} from "../../apps/desktop/src/main/infra/content/pdf-blocks";
import { businessWarnings } from "../../apps/desktop/src/main/modules/business/full-book-snapshot";

const pdf = resolve("测试项目/五里高新园商办综合体项目.pdf");

async function samplePages(file: string) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(readFileSync(file)),
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const document = await task.promise;
  try {
    const texts: string[] = [];
    const pick = new Set<number>();
    for (let page = 1; page <= Math.min(40, document.numPages); page += 1)
      pick.add(page);
    for (
      let page = Math.max(1, document.numPages - 25);
      page <= document.numPages;
      page += 1
    )
      pick.add(page);
    for (const page of [...pick].sort((a, b) => a - b)) {
      const proxy = await document.getPage(page);
      const content = await proxy.getTextContent();
      texts.push(
        content.items
          .map((item) => ("str" in item ? String(item.str) : ""))
          .join(""),
      );
      proxy.cleanup();
    }
    return { numPages: document.numPages, texts };
  } finally {
    await document.cleanup();
    await task.destroy();
  }
}

test.skipIf(!existsSync(pdf))(
  "五里高新园 PDF 按施工标识别、抽出工期、定稿不拦品目号",
  async () => {
    const { numPages, texts } = await samplePages(pdf);
    expect(numPages).toBeGreaterThan(200);
    const compact = texts.join("\n");
    expect(detectTenderKind(texts)).toBe("construction");
    expect(compact.replace(/\s/g, "")).toMatch(/标准施工招标文件/);
    expect(compact.replace(/\s/g, "")).toMatch(
      /第八章投标文件格式|投标文件格式/,
    );
    const delivery = extractDelivery({
      revision: "wuli",
      name: "施工",
      scopeId: "1",
      addendumDecisions: [],
      files: [
        {
          id: "pdf",
          name: "五里高新园商办综合体项目.pdf",
          generation: 1,
          blocks: texts.map((text, ordinal) => ({
            ordinal,
            kind: "paragraph" as const,
            text,
          })),
        },
      ],
    });
    expect(delivery.some((field) => field.label === "工期")).toBe(true);
    expect(delivery.some((field) => /768/.test(field.value))).toBe(true);
    expect(
      businessWarnings(
        {
          version: 1,
          blankSha256: "x",
          chapters: [{ id: "c1", startBlock: 0, endBlock: 1 }],
          fields: [
            {
              id: "f1",
              form_lot: "1",
              form_item: "【待复核】",
              name: "品目号",
              status: "filled",
            },
          ],
          staleIds: [],
        } as BusinessDraftSnapshot,
        "construction",
      ).some(
        (warning) => "message" in warning && warning.message.includes("品目号"),
      ),
    ).toBe(false);
    expect(
      finalExportBlockers({ status: "fact_required" }, "construction"),
    ).toEqual(["请先确认当前工期。"]);
  },
  60_000,
);

test.skipIf(!existsSync(pdf))(
  "五里真实 PDF 跨页评分表保留来源、八类危大工程和百分制权重",
  async () => {
    const blocks = await extractPdfBlocks(readFileSync(pdf));
    const result = extractTechnicalScores({
      scopeId: "scope",
      revision: "r",
      name: "施工",
      addendumDecisions: [],
      files: [{ id: "file", name: "五里.pdf", generation: 1, blocks }],
    });
    expect(result.items).toHaveLength(11);
    expect(result.items.map((item) => item.points)).toEqual([
      10, 10, 10, 10, 10, 10, 10, 5, 5, 10, 10,
    ]);
    expect(
      result.items.filter((i) => i.name.startsWith("危大工程清单")),
    ).toHaveLength(8);
    expect(result.items[9].name).toContain("装配式建筑混凝土预制构件安装工程");
    expect(result.items[10].criterion).toContain("绿色建筑等级要求");
    const source = result.sources[result.items[0].sourceKey];
    expect([source.block.page, source.block.pageEnd]).toEqual([36, 37]);
    expect(
      blocks.some((b) => b.text.includes("技术文件页数原则上不超过")),
    ).toBe(true);
  },
  60000,
);
