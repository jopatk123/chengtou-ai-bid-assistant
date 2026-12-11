import type { SectionModelMaterialData } from "@chengtou/contracts";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";

/** Defense in depth for obvious labeled values, not general anonymization. */
export function containsLabeledSensitiveFields(
  values: readonly string[],
): boolean {
  return values.some(containsLabeledSensitiveText);
}

export function containsLabeledSensitiveValue(
  data: SectionModelMaterialData,
): boolean {
  return containsLabeledSensitiveFields([
    data.chapterTitle,
    data.plan.focus,
    data.servicePeriod.value,
    ...data.criteria.flatMap(({ name, criterion }) => [name, criterion]),
    ...data.facts.flatMap(({ groupTitle, label, value }) => [
      groupTitle,
      label,
      value,
    ]),
    ...data.excerpts.map(({ text }) => text),
  ]);
}
