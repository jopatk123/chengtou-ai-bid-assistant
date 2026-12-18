import { copyFile, link, lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { DraftExportMode } from "@chengtou/contracts";

export function deliveryName(
  project: string,
  workMode: string,
  mode: DraftExportMode,
) {
  const base = Array.from(
    project
      .replace(/[<>:"/\\|?*]/gu, "_")
      .replace(/\p{Cc}/gu, "")
      .trim(),
  )
    .slice(0, 50)
    .join("");
  const kind =
    workMode === "full"
      ? "投标文件"
      : workMode === "business"
        ? "商务标"
        : "技术标";
  return base + kind + (mode === "draft" ? "（草稿）" : "") + ".docx";
}

// 每个快照独立存放交付件。先复制到临时文件，再原子发布，避免覆盖 WPS 已保存的修改。
export async function ensureDelivery(
  archive: string,
  id: string,
  name: string,
) {
  const root = join(dirname(archive), "交付");
  const directory = join(root, id);
  for (const path of [root, directory]) {
    await mkdir(path).catch((error) => {
      if (error.code !== "EEXIST") throw error;
    });
    if (!(await lstat(path)).isDirectory()) throw Error("交付目录不可用。");
  }
  const target = join(directory, name);
  const existing = await lstat(target).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!existing) {
    const temp = await mkdtemp(join(directory, ".copy-"));
    try {
      const stage = join(temp, "copy.docx");
      await copyFile(archive, stage);
      await link(stage, target).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
  if (!(await lstat(target)).isFile()) throw Error("交付件路径已被占用。");
  return target;
}
