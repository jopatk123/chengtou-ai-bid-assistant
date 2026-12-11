import type { SaveLibraryPerformanceResult } from "@chengtou/contracts";
import {
  assetIdList,
  entryId,
  isRecord,
  nameText,
  nonNegativeNumber,
  plainText,
  yearMonthText,
} from "./field-rules";

export type NormalizedLibraryPerformance = {
  /** `null` 表示新增。 */
  id: string | null;
  projectName: string;
  clientName: string | null;
  amountWan: number | null;
  completedAt: string | null;
  role: string | null;
  proofAssetIds: string[];
  description: string | null;
};

type InvalidReason = Extract<
  SaveLibraryPerformanceResult,
  { status: "invalid" }
>["reason"];

export type NormalizeLibraryPerformanceResult =
  | { status: "ready"; performance: NormalizedLibraryPerformance }
  | { status: "invalid"; reason: InvalidReason };

/** 校验并规整业绩保存请求；证明图片 ID 是否存在由写入模块核对。 */
export function normalizeSavePerformanceRequest(
  request: unknown,
): NormalizeLibraryPerformanceResult {
  if (!isRecord(request)) return { status: "invalid", reason: "malformed" };
  let id: string | null = null;
  if (request.id !== undefined && request.id !== null) {
    const parsed = entryId(request.id);
    if (!parsed) return { status: "invalid", reason: "malformed" };
    id = parsed;
  }

  const projectName = nameText(request.projectName);
  if (!projectName.ok) return { status: "invalid", reason: projectName.reason };
  const clientName = plainText(request.clientName);
  if (!clientName.ok) return { status: "invalid", reason: clientName.reason };
  const role = plainText(request.role);
  if (!role.ok) return { status: "invalid", reason: role.reason };
  const description = plainText(request.description);
  if (!description.ok) return { status: "invalid", reason: description.reason };

  const amountWan = nonNegativeNumber(request.amountWan);
  if (!amountWan.ok) return { status: "invalid", reason: amountWan.reason };
  const completedAt = yearMonthText(request.completedAt);
  if (!completedAt.ok) return { status: "invalid", reason: completedAt.reason };

  const proofAssetIds = assetIdList(request.proofAssetIds);
  if (!proofAssetIds.ok)
    return { status: "invalid", reason: proofAssetIds.reason };

  return {
    status: "ready",
    performance: {
      id,
      projectName: projectName.text,
      clientName: clientName.text,
      amountWan: amountWan.value,
      completedAt: completedAt.date,
      role: role.text,
      proofAssetIds: proofAssetIds.items,
      description: description.text,
    },
  };
}
