import type { SaveLibraryEmployeeResult } from "@chengtou/contracts";
import {
  entryId,
  isRecord,
  nameText,
  nonNegativeNumber,
  plainText,
  sensitiveText,
  stringList,
} from "./field-rules";

export type NormalizedLibraryEmployee = {
  /** `null` 表示新增。 */
  id: string | null;
  name: string;
  role: string | null;
  title: string | null;
  education: string | null;
  major: string | null;
  yearsExperience: number | null;
  /** 敏感字段：省略保留原值，`null` 清除，非空字符串替换。 */
  idCardNo: string | null | undefined;
  phone: string | null | undefined;
  email: string | null | undefined;
  certificates: string[];
  photoAssetId: string | null;
  bio: string | null;
};

type InvalidReason = Extract<
  SaveLibraryEmployeeResult,
  { status: "invalid" }
>["reason"];

export type NormalizeLibraryEmployeeResult =
  | { status: "ready"; employee: NormalizedLibraryEmployee }
  | { status: "invalid"; reason: InvalidReason };

/** 校验并规整员工保存请求；照片 ID 是否存在由写入模块核对。 */
export function normalizeSaveEmployeeRequest(
  request: unknown,
): NormalizeLibraryEmployeeResult {
  if (!isRecord(request)) return { status: "invalid", reason: "malformed" };
  let id: string | null = null;
  if (request.id !== undefined && request.id !== null) {
    const parsed = entryId(request.id);
    if (!parsed) return { status: "invalid", reason: "malformed" };
    id = parsed;
  }

  const name = nameText(request.name);
  if (!name.ok) return { status: "invalid", reason: name.reason };
  const role = plainText(request.role);
  if (!role.ok) return { status: "invalid", reason: role.reason };
  const title = plainText(request.title);
  if (!title.ok) return { status: "invalid", reason: title.reason };
  const education = plainText(request.education);
  if (!education.ok) return { status: "invalid", reason: education.reason };
  const major = plainText(request.major);
  if (!major.ok) return { status: "invalid", reason: major.reason };
  const bio = plainText(request.bio);
  if (!bio.ok) return { status: "invalid", reason: bio.reason };

  const yearsExperience = nonNegativeNumber(request.yearsExperience);
  if (!yearsExperience.ok)
    return { status: "invalid", reason: yearsExperience.reason };

  const idCardNo = sensitiveText(request.idCardNo);
  if (!idCardNo.ok) return { status: "invalid", reason: idCardNo.reason };
  const phone = sensitiveText(request.phone);
  if (!phone.ok) return { status: "invalid", reason: phone.reason };
  const email = sensitiveText(request.email);
  if (!email.ok) return { status: "invalid", reason: email.reason };

  const certificates = stringList(request.certificates);
  if (!certificates.ok)
    return { status: "invalid", reason: certificates.reason };

  const photoAssetId =
    request.photoAssetId === null ? null : entryId(request.photoAssetId);
  if (request.photoAssetId !== null && !photoAssetId)
    return { status: "invalid", reason: "malformed" };

  return {
    status: "ready",
    employee: {
      id,
      name: name.text,
      role: role.text,
      title: title.text,
      education: education.text,
      major: major.text,
      yearsExperience: yearsExperience.value,
      idCardNo: idCardNo.value,
      phone: phone.value,
      email: email.value,
      certificates: certificates.items,
      photoAssetId,
      bio: bio.text,
    },
  };
}
