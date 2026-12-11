import type { SaveLibraryProfileRequest } from "@chengtou/contracts";

const MAX_NAME_LENGTH = 200;
const MAX_FIELD_LENGTH = 500;

type InvalidReason =
  "malformed" | "name_required" | "field_too_long" | "empty_sensitive";

export type NormalizedLibraryProfile = SaveLibraryProfileRequest;

export type NormalizeLibraryProfileResult =
  | { status: "ready"; profile: NormalizedLibraryProfile }
  | { status: "invalid"; reason: InvalidReason };

type TextResult =
  | { ok: true; text: string | null }
  | { ok: false; reason: "malformed" | "field_too_long" };

type SensitiveResult =
  | { ok: true; value: string | null | undefined }
  | { ok: false; reason: "malformed" | "field_too_long" | "empty_sensitive" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 普通字段：空串按未填写处理。 */
function plainText(value: unknown): TextResult {
  if (value === null) return { ok: true, text: null };
  if (typeof value !== "string") return { ok: false, reason: "malformed" };
  const text = value.trim();
  if (text.length > MAX_FIELD_LENGTH)
    return { ok: false, reason: "field_too_long" };
  return { ok: true, text: text || null };
}

/** 敏感字段：省略保留原值，`null` 清除，非空字符串替换。 */
function sensitiveText(value: unknown): SensitiveResult {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false, reason: "malformed" };
  const text = value.trim();
  if (!text) return { ok: false, reason: "empty_sensitive" };
  if (text.length > MAX_FIELD_LENGTH)
    return { ok: false, reason: "field_too_long" };
  return { ok: true, value: text };
}

/** 校验并规整企业信息保存请求；请求来自界面，结构不可信。 */
export function normalizeLibraryProfileRequest(
  request: unknown,
): NormalizeLibraryProfileResult {
  if (!isRecord(request)) return { status: "invalid", reason: "malformed" };
  const name = request.name;
  if (typeof name !== "string" || !name.trim())
    return { status: "invalid", reason: "name_required" };
  if (name.trim().length > MAX_NAME_LENGTH)
    return { status: "invalid", reason: "field_too_long" };

  const legalRepresentative = plainText(request.legalRepresentative);
  if (!legalRepresentative.ok)
    return { status: "invalid", reason: legalRepresentative.reason };
  const address = plainText(request.address);
  if (!address.ok) return { status: "invalid", reason: address.reason };
  const contactPerson = plainText(request.contactPerson);
  if (!contactPerson.ok)
    return { status: "invalid", reason: contactPerson.reason };

  const creditCode = sensitiveText(request.creditCode);
  if (!creditCode.ok) return { status: "invalid", reason: creditCode.reason };
  const phone = sensitiveText(request.phone);
  if (!phone.ok) return { status: "invalid", reason: phone.reason };
  const email = sensitiveText(request.email);
  if (!email.ok) return { status: "invalid", reason: email.reason };
  const bank = sensitiveText(request.bank);
  if (!bank.ok) return { status: "invalid", reason: bank.reason };
  const bankAccount = sensitiveText(request.bankAccount);
  if (!bankAccount.ok) return { status: "invalid", reason: bankAccount.reason };

  return {
    status: "ready",
    profile: {
      name: name.trim(),
      legalRepresentative: legalRepresentative.text,
      address: address.text,
      contactPerson: contactPerson.text,
      creditCode: creditCode.value,
      phone: phone.value,
      email: email.value,
      bank: bank.value,
      bankAccount: bankAccount.value,
    },
  };
}
