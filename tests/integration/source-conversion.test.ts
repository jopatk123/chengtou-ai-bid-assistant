import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";

test("待转换原件从第 0 块顺序发布，重开和重复转换保持编号与代次", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-blocks-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("原文");
    const folder = store.projectFolder(id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/tender.docx"),
    );
    const dir = join(folder, "sources/normalized", sourceId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "1.md"), "未提交");
    store.open(id);
    expect(readdirSync(dir)).toEqual([]);
    expect(store.sources(id)[0].status).toBe("pending");
    await Promise.all([
      convertSource(folder, sourceId),
      convertSource(folder, sourceId),
    ]);
    store.open(id);
    const [source] = store.sources(id);
    expect(source.generation).toBe(1);
    expect(source.blocks.map(({ ordinal, kind }) => [ordinal, kind])).toEqual([
      [0, "heading"],
      [1, "paragraph"],
      [2, "table"],
      [3, "paragraph"],
    ]);
    expect(source.blocks[0].level).toBe(1);
    expect(source.blocks[2].rows?.[1]).toEqual(["主机|备用", "每周"]);
    expect(readFileSync(join(dir, "1.md"), "utf8")).toContain("主机\\|备用");
    await convertSource(folder, sourceId);
    expect(store.sources(id)).toEqual([source]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("损坏文件保留原件和失败原因，重复转换不会发布空代次", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-invalid-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("原文");
    const folder = store.projectFolder(id);
    const bad = join(root, "损坏.docx");
    writeFileSync(bad, "invalid");
    const { sourceId } = await importSource(folder, bad);
    await convertSource(folder, sourceId);
    await convertSource(folder, sourceId);
    store.open(id);
    expect(store.sources(id)[0]).toMatchObject({
      status: "failed",
      generation: 0,
      blocks: [],
      error: expect.stringContaining("Word"),
    });
    expect(
      readFileSync(
        join(folder, "sources/originals", sourceId + ".docx"),
        "utf8",
      ),
    ).toBe("invalid");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
