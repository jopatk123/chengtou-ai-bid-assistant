import type {
  SaveLibraryProfileRequest,
  SaveLibraryProfileResult,
} from "@chengtou/contracts";
import { isRecord, nameText, plainText, sensitiveText } from "./field-rules";

export type NormalizedLibraryProfile = SaveLibraryProfileRequest;

type InvalidReason = Extract<
  SaveLibraryProfileResult,
  { status: "invalid" }
>["reason"];

export type NormalizeLibraryProfileResult =
  | { status: "ready"; profile: NormalizedLibraryProfile }
  | { status: "invalid"; reason: InvalidReason };

/** 校验并规整企业信息保存请求；请求来自界面，结构不可信。 */
export function normalizeLibraryProfileRequest(
  request: unknown,
): NormalizeLibraryProfileResult {
  if (!isRecord(request)) return { status: "invalid", reason: "malformed" };
  const name = nameText(request.name);
  if (!name.ok) return { status: "invalid", reason: name.reason };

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
      name: name.text,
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
