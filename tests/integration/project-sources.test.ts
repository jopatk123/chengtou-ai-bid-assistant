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
import { SINGLE_SCOPE_ID } from "@chengtou/contracts";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import { removeSource } from "../../apps/desktop/src/main/modules/ingest/source-removal";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { SOURCE_STAGING_NAME } from "../../apps/desktop/src/main/modules/ingest/source-format";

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

test("移除扫描件可继续锁定范围，移除已确认文件保留历史并支持恢复", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-remove-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("多文件");
    const folder = store.projectFolder(id);
    const tender = resolve("resources/fixtures/tender.xlsx");
    const { sourceId } = await importSource(folder, tender);
    const scanned = await importSource(
      folder,
      resolve("resources/fixtures/scanned.pdf"),
    );
    await convertSource(folder, sourceId);
    await convertSource(folder, scanned.sourceId);
    expect(projectScopes(folder).ready).toBe(false);
    expect(() => removeSource(folder, scanned.sourceId, false)).toThrow("确认");
    removeSource(folder, scanned.sourceId, true);
    await expect(convertSource(folder, scanned.sourceId)).rejects.toThrow(
      "不存在",
    );
    const opts = projectScopes(folder);
    expect(opts.ready).toBe(true);
    confirmScope(folder, opts.revision, SINGLE_SCOPE_ID);
    const preview = previewRange(folder);
    expect(preview.copy.files.map((f) => f.id)).toEqual([sourceId]);
    confirmRange(folder, preview.token);
    removeSource(folder, sourceId, true);
    expect(store.open(id)?.steps.import).toBe("stale");
    expect(store.sources(id)).toEqual([]);
    expect(projectScopes(folder).ready).toBe(false);
    expect(
      readFileSync(join(folder, "sources/working/scope-1.md"), "utf8"),
    ).toContain("巡检方案");
    expect(
      readFileSync(join(folder, "sources/originals", sourceId + ".xlsx")),
    ).toEqual(readFileSync(tender));
    expect(await importSource(folder, tender)).toEqual({
      sourceId,
      result: "imported",
    });
    expect(store.sources(id)[0].blocks).toEqual(preview.copy.files[0].blocks);
    expect((await importSource(folder, tender)).result).toBe("duplicate");
    const numbered = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, numbered.sourceId);
    expect(projectScopes(folder).single).toBe(false);
    removeSource(folder, numbered.sourceId, true);
    expect(projectScopes(folder).single).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
