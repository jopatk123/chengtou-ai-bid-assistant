import { writeFile } from "node:fs/promises";

/** 导出日志的大小上限；超出时不写文件，避免把任务列表整份灌进磁盘。 */
const MAX_TASK_LOG_BYTES = 8 * 1024 * 1024;

/** 默认文件名带导出时刻，同一天多次导出不会互相覆盖。 */
export function taskLogFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `任务日志-${stamp}.txt`;
}

/** 日志内容来自渲染层，保存位置由用户选定；这里只校验内容并写入该位置。 */
export async function writeTaskLogFile(
  path: string,
  contents: unknown,
): Promise<void> {
  if (typeof contents !== "string") throw new Error("日志内容无效。");
  if (Buffer.byteLength(contents, "utf8") > MAX_TASK_LOG_BYTES)
    throw new Error("日志内容超过导出上限，未写入文件。");
  await writeFile(path, contents, { encoding: "utf8", mode: 0o600 });
}
