import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import type { OpenXmlListBlocks } from "@chengtou/contracts";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  OpenXmlEnvironmentError,
  OpenXmlService,
} from "../../apps/desktop/src/main/infra/openxml/service";
import { locateHelper } from "../../apps/desktop/src/main/infra/openxml/helper-binary";

const helper = locateHelper();
/** 没有助手二进制（未装 .NET SDK 或未构建）时跳过真实助手用例。 */
const describeHelper = helper ? test : test.skip;

describeHelper("助手健康检查报告协议、运行时与工作区", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-openxml-"));
  const service = new OpenXmlService(root);
  try {
    const ping = await service.ping({ timeoutMs: 30_000 });
    expect(ping).toMatchObject({ protocol: 1, workspace: root });
    expect(ping.runtime).toContain(".NET");
    expect(ping.version).not.toBe("0.0.0");
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

describeHelper("list-blocks 按文档顺序读出段落与表格", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-openxml-"));
  const store = new ProjectStore(root);
  const { id } = store.create("助手测试");
  const folder = store.projectFolder(id);
  mkdirSync(join(folder, "sources/originals"), { recursive: true });
  copyFileSync(
    resolve("resources/fixtures/tender.docx"),
    join(folder, "sources/originals/t.docx"),
  );
  const service = new OpenXmlService(folder);
  try {
    const outcome = await service.listBlocks("sources/originals/t.docx");
    if (!outcome.ok) throw new Error(outcome.error.message);
    const data = outcome.data as OpenXmlListBlocks;
    expect(data.count).toBeGreaterThan(0);
    expect(data.blocks.map(({ index }) => index)).toEqual(
      data.blocks.map((_, index) => index),
    );
    const heading = data.blocks.find(({ level }) => level === 1);
    expect(heading?.text).toContain("巡检要求");
    const table = data.blocks.find(({ kind }) => kind === "table");
    expect(table).toMatchObject({ rows: 2, cells: 2 });
    // 成功任务目录在返回后清理；父目录留着无妨，但不能有待恢复的任务。
    expect(readdirSync(join(folder, "openxml-jobs"))).toEqual([]);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

describeHelper(
  "extract-range 抽出指定块，write-text 改段落并保留样式",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "bid-openxml-"));
    const store = new ProjectStore(root);
    const { id } = store.create("助手抽章");
    const folder = store.projectFolder(id);
    mkdirSync(join(folder, "sources/originals"), { recursive: true });
    copyFileSync(
      resolve("resources/fixtures/tender.docx"),
      join(folder, "sources/originals/t.docx"),
    );
    const service = new OpenXmlService(folder);
    try {
      const listed = await service.listBlocks("sources/originals/t.docx");
      if (!listed.ok) throw new Error(listed.error.message);
      const heading = listed.data.blocks.find((block) => block.level === 1);
      expect(heading).toBeTruthy();
      const extracted = await service.extractRange(
        "sources/originals/t.docx",
        heading!.index,
        heading!.index + 1,
        "sources/originals/chapter.docx",
      );
      if (!extracted.ok) throw new Error(extracted.error.message);
      expect(extracted.data.output).toBe("sources/originals/chapter.docx");
      const chapter = await service.listBlocks(
        "sources/originals/chapter.docx",
      );
      if (!chapter.ok) throw new Error(chapter.error.message);
      expect(chapter.data.blocks[0]?.text).toContain("巡检要求");
      const written = await service.writeText(
        "sources/originals/chapter.docx",
        0,
        "抽章后的标题",
        "sources/originals/written.docx",
      );
      if (!written.ok) throw new Error(written.error.message);
      const after = await service.listBlocks("sources/originals/written.docx");
      if (!after.ok) throw new Error(after.error.message);
      expect(after.data.blocks[0]?.text).toBe("抽章后的标题");
    } finally {
      await service.close();
      rmSync(root, { recursive: true, force: true });
    }
  },
);

describeHelper("越界路径被拒绝，失败现场留在 failures 目录", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-openxml-"));
  const service = new OpenXmlService(root);
  try {
    const outcome = await service.listBlocks("../outside.docx");
    expect(outcome).toMatchObject({
      ok: false,
      error: { kind: "business", code: "OPENXML_JOB_FAILED" },
    });
    if (outcome.ok) throw new Error("应当失败");
    expect(outcome.error.message).toContain("项目");
    const failures = join(root, "failures");
    expect(existsSync(failures)).toBe(true);
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("缺少助手时给出可操作的构建提示，而不是崩溃", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-openxml-"));
  const service = new OpenXmlService(root, null);
  try {
    await expect(service.ping()).rejects.toThrow(OpenXmlEnvironmentError);
    await expect(service.ping()).rejects.toThrow("build-helper");
  } finally {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  }
});
