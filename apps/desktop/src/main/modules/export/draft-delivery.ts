import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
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
  exportsDir = dirname(archive),
) {
  const root = join(exportsDir, "交付");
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

// 商务底稿会在重新生成时重写，交付件按模板版本和内容隔离。
export async function businessDeliveryPath(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  let version: number;
  let name: string;
  try {
    const row = db
      .prepare("SELECT version FROM template ORDER BY version DESC LIMIT 1")
      .get();
    if (!row) throw Error("请先导入商务模板。");
    version = Number(row.version);
    name = String(db.prepare("SELECT name FROM project").get()?.name ?? "");
  } finally {
    db.close();
  }
  const archive = join(folder, "template", "v" + version, "filled.docx");
  const digest = createHash("sha256")
    .update(await readFile(archive))
    .digest("hex");
  const directory = join(folder, "exports");
  if (!(await lstat(directory)).isDirectory())
    throw Error("项目导出目录不可用。");
  return ensureDelivery(
    archive,
    "商务-v" + version + "-" + digest.slice(0, 20),
    deliveryName(name, "business", "draft"),
    directory,
  );
}
