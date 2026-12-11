import { randomUUID } from "node:crypto";
import type {
  DeleteLibraryEntryResult,
  LibraryEmployee,
  SaveLibraryEmployeeResult,
} from "@chengtou/contracts";
import { libraryAssetExists } from "./assets";
import { normalizeSaveEmployeeRequest } from "./employee-request";
import { entryId } from "./field-rules";
import { withLibrary } from "./library-db";
import { optionalText, parseStringArray } from "./row-values";
import { maskSensitive } from "./sensitive-mask";

const COLUMNS =
  "id, name, role, title, education, major, years_experience, id_card_no, phone, email, certificates_json, photo_asset_id, bio, updated_at";
const SENSITIVE_COLUMNS = ["id_card_no", "phone", "email"] as const;

function readEmployee(row: Record<string, unknown>): LibraryEmployee {
  return {
    id: String(row.id),
    name: String(row.name),
    role: optionalText(row.role),
    title: optionalText(row.title),
    education: optionalText(row.education),
    major: optionalText(row.major),
    yearsExperience:
      row.years_experience === null || row.years_experience === undefined
        ? null
        : Number(row.years_experience),
    idCardNo: maskSensitive(optionalText(row.id_card_no)),
    phone: maskSensitive(optionalText(row.phone)),
    email: maskSensitive(optionalText(row.email)),
    certificates: parseStringArray(row.certificates_json),
    photoAssetId: optionalText(row.photo_asset_id),
    bio: optionalText(row.bio),
    updatedAt: String(row.updated_at),
  };
}

export function listLibraryEmployees(file: string): LibraryEmployee[] {
  return withLibrary(file, (db) =>
    db
      .prepare(`SELECT ${COLUMNS} FROM credential_employee ORDER BY name, id`)
      .all()
      .map(readEmployee),
  );
}

export function saveLibraryEmployee(
  file: string,
  request: unknown,
): SaveLibraryEmployeeResult {
  const normalized = normalizeSaveEmployeeRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { employee } = normalized;
  return withLibrary(file, (db) => {
    const existing = employee.id
      ? db
          .prepare(
            `SELECT ${SENSITIVE_COLUMNS.join(", ")} FROM credential_employee WHERE id=?`,
          )
          .get(employee.id)
      : undefined;
    if (employee.id && !existing) return { status: "not_found" };
    if (employee.photoAssetId && !libraryAssetExists(db, employee.photoAssetId))
      return { status: "invalid", reason: "unknown_asset" };

    // 省略的敏感字段保留原值；原值为空即未填写。
    const previous = (column: (typeof SENSITIVE_COLUMNS)[number]) =>
      existing ? optionalText(existing[column]) : null;
    const sensitive = {
      id_card_no:
        employee.idCardNo === undefined
          ? previous("id_card_no")
          : employee.idCardNo,
      phone: employee.phone === undefined ? previous("phone") : employee.phone,
      email: employee.email === undefined ? previous("email") : employee.email,
    };

    const id = employee.id ?? randomUUID();
    db.prepare(
      `INSERT INTO credential_employee (
         id, name, role, title, education, major, years_experience,
         id_card_no, phone, email, certificates_json, photo_asset_id, bio, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name,
         role=excluded.role,
         title=excluded.title,
         education=excluded.education,
         major=excluded.major,
         years_experience=excluded.years_experience,
         id_card_no=excluded.id_card_no,
         phone=excluded.phone,
         email=excluded.email,
         certificates_json=excluded.certificates_json,
         photo_asset_id=excluded.photo_asset_id,
         bio=excluded.bio,
         updated_at=excluded.updated_at`,
    ).run(
      id,
      employee.name,
      employee.role,
      employee.title,
      employee.education,
      employee.major,
      employee.yearsExperience,
      sensitive.id_card_no,
      sensitive.phone,
      sensitive.email,
      JSON.stringify(employee.certificates),
      employee.photoAssetId,
      employee.bio,
      new Date().toISOString(),
    );
    const saved = db
      .prepare(`SELECT ${COLUMNS} FROM credential_employee WHERE id=?`)
      .get(id);
    if (!saved) throw new Error("员工保存失败。");
    return { status: "saved", employee: readEmployee(saved) };
  });
}

/** 删除员工不删除他的照片。 */
export function deleteLibraryEmployee(
  file: string,
  employeeId: unknown,
): DeleteLibraryEntryResult {
  const id = entryId(employeeId);
  if (!id) return { status: "not_found" };
  return withLibrary(file, (db) => {
    const result = db
      .prepare("DELETE FROM credential_employee WHERE id=?")
      .run(id);
    return result.changes > 0 ? { status: "deleted" } : { status: "not_found" };
  });
}
