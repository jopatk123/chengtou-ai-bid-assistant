import { companyRecordReader } from "./company-record";
import { FACT_SHEET_LIMITS as limits, FACT_PLACEHOLDER } from "./facts";
import { containsLabeledSensitiveText } from "./labeled-sensitive";

type Field = { label: string; value: string };
export type ImportedFact = Field & { line: number; sourceNote: string };
const key = (text: string) =>
  text.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
const sensitiveLabel =
  /身份证|证件号|护照|联系方式|联系人|电话|手机|传真|邮箱|邮件|银行|账号|信用代码|营业收入|负债|净利润|资产总额/u;

function cells(line: string) {
  const s = line.trim();
  if (!s.startsWith("|") || !s.endsWith("|")) return [];
  return s
    .slice(1, -1)
    .split(/(?<!\\)\|/u)
    .map((c) => c.trim().replace(/\\\|/gu, "|"));
}

export function previewFactImport(
  text: string,
  fileName: string,
  existing: readonly { label: string }[],
) {
  const lines = text.split(/\r?\n/u);
  const simulated = lines.some((line) =>
    /^#\s.*(?:虚构|模拟|仅供测试|仅用于演示)/u.test(line.trim()),
  );
  const known = new Set(existing.map((item) => key(item.label)));
  const rows: ImportedFact[] = [];
  const skipped: { line: number; reason: string }[] = [];
  let fence = "";
  for (let i = 0; i < lines.length - 1; i++) {
    const delimiter = /^\s*(`{3,}|~{3,})/u.exec(lines[i])?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence)) fence = "";
      continue;
    }
    if (fence) continue;
    const h = cells(lines[i]);
    const read = companyRecordReader(h);
    if (!read) continue;
    const divider = cells(lines[i + 1]);
    if (
      divider.length !== h.length ||
      !divider.every((v) => /^:?-{3,}:?$/u.test(v))
    )
      continue;
    i++;
    while (lines[i + 1]?.trim().startsWith("|")) {
      const parts = cells(lines[++i]);
      const [label, raw] = parts.length === h.length ? read(parts) : [];
      const line = i + 1;
      if (
        !label ||
        !raw ||
        label.includes(FACT_PLACEHOLDER) ||
        raw === FACT_PLACEHOLDER
      ) {
        skipped.push({ line, reason: "格式或取值不完整" });
        continue;
      }
      if (
        sensitiveLabel.test(key(label)) ||
        containsLabeledSensitiveText(label + "：" + raw)
      ) {
        skipped.push({ line, reason: "敏感字段" });
        continue;
      }
      const value = simulated ? "【待复核】（模拟）" + raw : raw;
      if (label.length > limits.label || value.length > limits.value) {
        skipped.push({ line, reason: "字段过长" });
        continue;
      }
      rows.push({
        label,
        value,
        line,
        sourceNote:
          fileName.slice(0, limits.note - 24) + " · 第 " + line + " 行",
      });
    }
  }
  const counts = new Map<string, number>();
  for (const { label } of rows)
    counts.set(key(label), (counts.get(key(label)) ?? 0) + 1);
  const items = rows.filter(({ label, line }) => {
    const k = key(label);
    if (known.has(k) || (counts.get(k) ?? 0) > 1) {
      skipped.push({
        line,
        reason: known.has(k) ? "已有同名事实" : "文件内重名",
      });
      return false;
    }
    return true;
  });
  return { items, skipped: skipped.sort((a, b) => a.line - b.line), simulated };
}
