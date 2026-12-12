import type { DatabaseSync } from "node:sqlite";

/**
 * 导出快照是否锁定了这个资源文件（功能需求 §6.2）：被锁定的文件在替换、
 * 生成失败和删除时都保留，快照才能按当时的图片重导。
 */
export function snapshotLocksAssetFile(
  db: DatabaseSync,
  filePath: string,
): boolean {
  // 快照按 JSON 字符串存相对路径；路径里的字符不会被 JSON 转义，两侧加引号以免前缀误判。
  return (
    db
      .prepare(
        "SELECT 1 FROM draft_export_snapshot WHERE instr(snapshot_json, ?) > 0 LIMIT 1",
      )
      .get(`"${filePath}"`) !== undefined
  );
}
