import type { DatabaseSync } from "node:sqlite";
import type {
  LibraryCompanyProfile,
  SaveLibraryProfileResult,
} from "@chengtou/contracts";
import { normalizeLibraryProfileRequest } from "./company-profile-request";
import { withLibrary } from "./library-db";
import { maskSensitive } from "./sensitive-mask";

const profileId = "company";

function optionalText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function readProfile(db: DatabaseSync): LibraryCompanyProfile | null {
  const row = db
    .prepare(
      `SELECT company_name, credit_code, legal_representative, address, contact_person,
              contact_phone, email, bank_name, bank_account, updated_at
         FROM credential_profile WHERE id=?`,
    )
    .get(profileId);
  if (!row) return null;
  return {
    name: String(row.company_name),
    creditCode: maskSensitive(optionalText(row.credit_code)),
    legalRepresentative: optionalText(row.legal_representative),
    address: optionalText(row.address),
    contactPerson: optionalText(row.contact_person),
    phone: maskSensitive(optionalText(row.contact_phone)),
    email: maskSensitive(optionalText(row.email)),
    bank: maskSensitive(optionalText(row.bank_name)),
    bankAccount: maskSensitive(optionalText(row.bank_account)),
    updatedAt: String(row.updated_at),
  };
}

/** 企业信息尚未录入时返回 `null`。 */
export function getLibraryProfile(file: string): LibraryCompanyProfile | null {
  return withLibrary(file, readProfile);
}

export function saveLibraryProfile(
  file: string,
  request: unknown,
): SaveLibraryProfileResult {
  const normalized = normalizeLibraryProfileRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { profile } = normalized;
  return withLibrary(file, (db) => {
    const existing = db
      .prepare(
        "SELECT credit_code, contact_phone, email, bank_name, bank_account FROM credential_profile WHERE id=?",
      )
      .get(profileId);
    // 省略的敏感字段保留原值；原值为空即未填写。
    const previous = (column: string) =>
      existing ? optionalText(existing[column]) : null;
    db.prepare(
      `INSERT INTO credential_profile (
         id, company_name, credit_code, legal_representative, address, contact_person,
         contact_phone, email, bank_name, bank_account, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         company_name=excluded.company_name,
         credit_code=excluded.credit_code,
         legal_representative=excluded.legal_representative,
         address=excluded.address,
         contact_person=excluded.contact_person,
         contact_phone=excluded.contact_phone,
         email=excluded.email,
         bank_name=excluded.bank_name,
         bank_account=excluded.bank_account,
         updated_at=excluded.updated_at`,
    ).run(
      profileId,
      profile.name,
      profile.creditCode === undefined
        ? previous("credit_code")
        : profile.creditCode,
      profile.legalRepresentative,
      profile.address,
      profile.contactPerson,
      profile.phone === undefined ? previous("contact_phone") : profile.phone,
      profile.email === undefined ? previous("email") : profile.email,
      profile.bank === undefined ? previous("bank_name") : profile.bank,
      profile.bankAccount === undefined
        ? previous("bank_account")
        : profile.bankAccount,
      new Date().toISOString(),
    );
    const saved = readProfile(db);
    if (!saved) throw new Error("企业信息保存失败。");
    return { status: "saved", profile: saved };
  });
}
