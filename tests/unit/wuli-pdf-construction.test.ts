import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import {
  detectTenderKind,
  finalExportBlockers,
  type BusinessDraftSnapshot,
} from "@chengtou/contracts";
import { extractDelivery } from "../../apps/desktop/src/main/delivery";
import { loadPdfjs } from "../../apps/desktop/src/main/infra/content/pdf-blocks";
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
