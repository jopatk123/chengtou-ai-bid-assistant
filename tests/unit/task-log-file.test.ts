import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  taskLogFileName,
  writeTaskLogFile,
} from "../../apps/desktop/src/main/modules/writing/task-log-file";

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "task-log-"));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("任务日志文件（FR-TSK-05）", () => {
  it("按 UTF-8 写入用户选定的位置", async () => {
    const path = join(folder, "日志.txt");
    await writeTaskLogFile(path, "任务日志\n项目：测试项目\n");
    expect(await readFile(path, "utf8")).toBe("任务日志\n项目：测试项目\n");
  });

  it("内容不是文本时不写文件", async () => {
    const path = join(folder, "日志.txt");
    await expect(writeTaskLogFile(path, { contents: "x" })).rejects.toThrow(
      "日志内容无效。",
    );
    await expect(readFile(path, "utf8")).rejects.toThrow();
  });

  it("内容超过上限时不写文件", async () => {
    const path = join(folder, "日志.txt");
    await expect(
      writeTaskLogFile(path, "a".repeat(8 * 1024 * 1024 + 1)),
    ).rejects.toThrow("日志内容超过导出上限，未写入文件。");
    await expect(readFile(path, "utf8")).rejects.toThrow();
  });

  it("默认文件名带导出时刻", () => {
    expect(taskLogFileName(new Date(2026, 11, 11, 10, 30, 5))).toBe(
      "任务日志-20261211-103005.txt",
    );
  });
});
