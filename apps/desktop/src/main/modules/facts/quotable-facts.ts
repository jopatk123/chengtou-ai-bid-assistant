import type { DatabaseSync } from "node:sqlite";
import {
  hasFactValue,
  factNeedsVerification,
  type SectionFactEvidence,
} from "@chengtou/contracts";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { readFactSheetFromDatabase } from "./fact-sheet";

/**
 * 写作可引用的事实：人工已确认、有取值且不含敏感标注。
 * 缺值条目和占位标记不是取值，待复核条目在重新确认前不进入写作材料。
 */
export function readQuotableFacts(
  db: DatabaseSync,
  responseOnly = false,
): SectionFactEvidence[] {
  const sheet = readFactSheetFromDatabase(db);
  const titles = new Map(sheet.groups.map(({ id, title }) => [id, title]));
  return sheet.items.flatMap((item) => {
    if (
      responseOnly &&
      item.sourceKind !== "user" &&
      item.sourceKind !== "credential"
    )
      return [];
    if (item.status !== "confirmed" || !hasFactValue(item.value)) return [];
    if (factNeedsVerification(item)) return [];
    if (containsLabeledSensitiveText(`${item.label}：${item.value}`)) return [];
    return [
      {
        id: item.id,
        groupTitle: titles.get(item.groupId) ?? "",
        label: item.label,
        value: item.value,
        version: item.version,
      },
    ];
  });
}
