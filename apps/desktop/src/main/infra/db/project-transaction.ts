import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Run one immediate transaction against a project database and close it. */
export function withProject<T>(
  folder: string,
  use: (db: DatabaseSync) => T,
): T {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const result = use(db);
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}
