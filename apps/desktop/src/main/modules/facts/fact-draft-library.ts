import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";

/**
 * 事实起草用的资信库摘要：只取公司名、资质名称和业绩概要。
 * 人员由人员选择（M1-04-04）按资格要求写入，证件号、联系方式、财务值一律不进来。
 */
export type FactDraftLibrary = {
  company: { name: string } | null;
  certificates: { name: string; category: string | null }[];
  performances: { projectName: string; completedAt: string | null }[];
};

const maxCertificates = 20;
const maxPerformances = 10;

type Row = Record<string, unknown>;

const empty: FactDraftLibrary = {
  company: null,
  certificates: [],
  performances: [],
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** 只读打开资料库；资料库不存在或版本过旧时按「没有资信库」处理。 */
export function readFactDraftLibrary(
  libraryFile: string | null,
): FactDraftLibrary {
  if (!libraryFile || !existsSync(libraryFile)) return empty;
  const db = new DatabaseSync(libraryFile, { readOnly: true });
  try {
    db.exec("BEGIN");
    if (!hasTable(db, "credential_profile")) return empty;
    const profile = db
      .prepare(
        "SELECT company_name FROM credential_profile ORDER BY updated_at DESC LIMIT 1",
      )
      .get() as Row | undefined;
    const name = profile ? text(profile.company_name) : null;
    const certificates = hasTable(db, "credential_certificate")
      ? (
          db
            .prepare(
              "SELECT name, category FROM credential_certificate ORDER BY name, id LIMIT ?",
            )
            .all(maxCertificates) as Row[]
        ).flatMap((row) => {
          const title = text(row.name);
          return title ? [{ name: title, category: text(row.category) }] : [];
        })
      : [];
    const performances = hasTable(db, "credential_performance")
      ? (
          db
            .prepare(
              `SELECT project_name, completed_at FROM credential_performance
             ORDER BY completed_at IS NULL, completed_at DESC, project_name, id
             LIMIT ?`,
            )
            .all(maxPerformances) as Row[]
        ).flatMap((row) => {
          const projectName = text(row.project_name);
          return projectName
            ? [{ projectName, completedAt: text(row.completed_at) }]
            : [];
        })
      : [];
    return { company: name ? { name } : null, certificates, performances };
  } finally {
    db.close();
  }
}
