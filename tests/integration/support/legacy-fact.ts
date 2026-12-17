import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// 模拟旧版本已采用的正文引用未核实 AI 值。新版本只允许已核实值进入起草。
export function setLegacyVerification(
  folder: string,
  id: string,
  verified: boolean,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.prepare(
      "UPDATE fact_item SET verified_version=CASE WHEN ? THEN version ELSE NULL END WHERE id=?",
    ).run(Number(verified), id);
  } finally {
    db.close();
  }
}
