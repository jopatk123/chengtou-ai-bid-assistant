import { validScorePoints, type TechnicalScores } from "@chengtou/contracts";

export function updateScoreValues(scores: TechnicalScores, values: string[]) {
  if (values.length !== scores.items.length * 3 + scores.rules.length)
    throw new Error("评分表行数已变化，请重新核对。");
  const items = scores.items.map((item, index) => {
    const offset = index * 3;
    const points = values[offset + 1];
    if (!validScorePoints(points)) throw new Error("评分分值必须为正数。");
    return {
      ...item,
      name: values[offset].trim(),
      points: Number(points),
      criterion: values[offset + 2].trim(),
    };
  });
  const rules = scores.rules.map((rule, index) => ({
    ...rule,
    text: values[items.length * 3 + index].trim(),
  }));
  if (
    items.every(
      (item, i) =>
        item.name === scores.items[i].name &&
        item.points === scores.items[i].points &&
        item.criterion === scores.items[i].criterion,
    ) &&
    rules.every((rule, i) => rule.text === scores.rules[i].text)
  )
    return null;
  return { ...scores, items, rules, userEdited: true };
}
