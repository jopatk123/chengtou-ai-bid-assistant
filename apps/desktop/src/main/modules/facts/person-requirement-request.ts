import type { SavePersonRequirementResult } from "@chengtou/contracts";
import {
  entryId,
  isRecord,
  nameText,
  nonNegativeNumber,
  plainText,
  stringList,
} from "../library/field-rules";

/** 角色名上限：事实条目名称在角色名后还要加「工作年限」等后缀。 */
export const MAX_ROLE_LENGTH = 40;

export interface NormalizedPersonRequirement {
  id: string | null;
  role: string;
  certificates: string[];
  titleKeyword: string | null;
  minYears: number | null;
  note: string | null;
}

type InvalidReason = Extract<
  SavePersonRequirementResult,
  { status: "invalid" }
>["reason"];

export type NormalizePersonRequirementResult =
  | { status: "ready"; requirement: NormalizedPersonRequirement }
  | { status: "invalid"; reason: InvalidReason };

function invalid(reason: InvalidReason): NormalizePersonRequirementResult {
  return { status: "invalid", reason };
}

/** 校验并规整人员要求保存请求；字段规则与资料库共用。 */
export function normalizeSavePersonRequirementRequest(
  value: unknown,
): NormalizePersonRequirementResult {
  if (!isRecord(value)) return invalid("malformed");
  let id: string | null = null;
  if (value.id !== undefined) {
    id = entryId(value.id);
    if (!id) return invalid("malformed");
  }
  const role = nameText(value.role);
  if (!role.ok) return invalid(role.reason);
  if (role.text.length > MAX_ROLE_LENGTH) return invalid("field_too_long");
  const certificates = stringList(value.certificates);
  if (!certificates.ok) return invalid(certificates.reason);
  const titleKeyword = plainText(value.titleKeyword);
  if (!titleKeyword.ok) return invalid(titleKeyword.reason);
  const minYears = nonNegativeNumber(value.minYears);
  if (!minYears.ok) return invalid(minYears.reason);
  if (minYears.value !== null && !Number.isInteger(minYears.value))
    return invalid("number_invalid");
  const note = plainText(value.note);
  if (!note.ok) return invalid(note.reason);

  return {
    status: "ready",
    requirement: {
      id,
      role: role.text,
      certificates: certificates.items,
      titleKeyword: titleKeyword.text,
      minYears: minYears.value,
      note: note.text,
    },
  };
}
