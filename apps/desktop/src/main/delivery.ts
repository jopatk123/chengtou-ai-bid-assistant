import type { AnalysisRunVersion } from "@chengtou/contracts";
import {
  deliveryLabels,
  type DeliveryField,
  type DeliveryState,
  type WorkingCopy,
} from "@chengtou/contracts";
import { readAnalysis, runAnalysis } from "./modules/analysis/analysis-results";
import { labeledFields } from "./modules/facts/labeled-fields";

export function extractDelivery(copy: WorkingCopy): DeliveryField[] {
  const fields: DeliveryField[] = [];
  for (const file of copy.files) {
    for (const block of file.blocks) {
      for (const { label, value, row } of labeledFields(
        block,
        deliveryLabels,
      )) {
        fields.push({
          label,
          value,
          source: {
            fileId: file.id,
            generation: file.generation,
            ordinal: block.ordinal,
            block,
            row,
            label:
              `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}` +
              (row ? ` · 行 ${row}` : ""),
          },
        });
      }
    }
  }
  if (!fields.length)
    throw new Error(
      "未提取到明确标注的服务期限、交货期限、交付时间或交付要求，请核对原文。",
    );
  return fields;
}
export function delivery(folder: string): DeliveryState {
  const { lockedVersion, result } = readAnalysis<DeliveryField[]>(
    folder,
    "deliveryAndServiceRequirements",
  );
  return {
    lockedVersion,
    result: result && {
      version: result.version,
      scopeVersion: result.scopeVersion,
      userEdited: result.userEdited,
      manual: result.manual,
      error: result.error,
      fields: result.payload ?? [],
    },
  };
}
export function runDelivery(folder: string, version: AnalysisRunVersion) {
  runAnalysis(
    folder,
    "deliveryAndServiceRequirements",
    version,
    extractDelivery,
  );
}
