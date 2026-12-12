import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/project-sources";
import { SOURCE_STAGING_NAME } from "../../apps/desktop/src/main/source-format";

test("导入保留原始字节，同内容改名去重，重开清理未登记原件", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-source-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("技术标");
    const folder = store.projectFolder(id);
    const originals = join(folder, "sources/originals");
    const source = resolve("resources/fixtures/tender.docx");
    const renamed = join(root, "另一份.DOCX");
    copyFileSync(source, renamed);
    expect((await importSource(folder, source)).result).toBe("imported");
    expect((await importSource(folder, renamed)).result).toBe("duplicate");
    rmSync(renamed);
    await expect(importSource(folder, renamed)).rejects.toThrow();
    writeFileSync(join(originals, SOURCE_STAGING_NAME), "未完成");
    writeFileSync(
      join(originals, "12345678-1234-1234-1234-123456789012.docx"),
      "未提交",
    );
    expect(store.open(id)?.steps.import).toBe("in_progress");
    const records = store.sources(id);
    expect(records).toHaveLength(1);
    expect(records[0].name).toBe("tender.docx");
    const saved = records[0].id + ".docx";
    expect(readdirSync(originals)).toEqual([saved]);
    expect(readFileSync(join(originals, saved))).toEqual(readFileSync(source));
    if (process.platform !== "win32")
      expect(statSync(join(originals, saved)).mode & 0o777).toBe(0o400);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
