import { randomUUID } from "node:crypto";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 清单只记编号、名称和模式；创建、重命名和复制都要让它与数据库一致。 */
export function writeManifest(
  folder: string,
  id: string,
  name: string,
  mode: string,
) {
  const temporary = join(folder, `manifest-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify({ id, name, mode }, null, 2), {
      flag: "wx",
    });
    renameSync(temporary, join(folder, "manifest.json"));
  } finally {
    rmSync(temporary, { force: true });
  }
}
