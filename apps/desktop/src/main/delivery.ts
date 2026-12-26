import type { AnalysisRunVersion } from "@chengtou/contracts";
import {
  deliveryLabels,
  type DeliveryField,
  type DeliveryState,
  type WorkingCopy,
} from "@chengtou/contracts";
import { readAnalysis, runAnalysis } from "./modules/analysis/analysis-results";
import { labeledFields } from "./modules/facts/labeled-fields";

const CONSTRUCTION_DURATION =
  /(?:工期要求|计划工期|总工期)[：:]?\s*(?:总工期为\s*)?(\d+\s*个?日历天[^。；]{0,40})/u;

function sourceLabel(
  file: WorkingCopy["files"][number],
  block: WorkingCopy["files"][number]["blocks"][number],
  row?: number,
) {
  return (
    `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}` +
    (row ? ` · 行 ${row}` : "")
  );
}

function pushField(
  fields: DeliveryField[],
  file: WorkingCopy["files"][number],
  block: WorkingCopy["files"][number]["blocks"][number],
  label: DeliveryField["label"],
  value: string,
  row?: number,
) {
  fields.push({
    label,
    value,
    source: {
      fileId: file.id,
      generation: file.generation,
      ordinal: block.ordinal,
      block,
      row,
      label: sourceLabel(file, block, row),
    },
  });
}

export function extractDelivery(copy: WorkingCopy): DeliveryField[] {
  const fields: DeliveryField[] = [];
  for (const file of copy.files) {
    for (const block of file.blocks) {
      for (const { label, value, row } of labeledFields(
        block,
        deliveryLabels,
      )) {
        pushField(fields, file, block, label, value, row);
      }
      if (block.kind === "table") continue;
      const seen = new Set(
        fields.map((field) => field.value.replace(/\s/g, "")),
      );
      for (const line of block.text.split(/\r?\n/u)) {
        const match = CONSTRUCTION_DURATION.exec(line.replace(/\s+/gu, " "));
        if (!match) continue;
        const value = match[1].replace(/\s+/gu, "");
        if (seen.has(value)) continue;
        seen.add(value);
        pushField(
          fields,
          file,
          block,
          "工期",
          /总工期/.test(value) ? value : "总工期为" + value,
        );
      }
    }
  }
  if (!fields.length)
    throw new Error(
      "未提取到明确标注的服务期限、交货期限、交付时间、交付要求或工期，请核对原文。",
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
