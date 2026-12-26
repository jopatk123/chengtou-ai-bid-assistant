/**
 * 在已写完章节的五里项目上，按最新产品逻辑重抽第八章、回填并导出。
 * 用法：node --max-old-space-size=8192 scripts/wuli-reexport.mjs [项目目录]
 */
import {
  copyFileSync,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import {
  finalExportBlockers,
  type DraftExportReview,
} from "@chengtou/contracts";
import { withProject } from "../apps/desktop/src/main/infra/db/project-transaction";
import { confirmTemplate } from "../apps/desktop/src/main/modules/template/template-field-edit";
import { extractTemplateFromTender } from "../apps/desktop/src/main/modules/template/template-extract";
import { configureLibraryPath } from "../apps/desktop/src/main/modules/library/library-location";
import { confirmPricing } from "../apps/desktop/src/main/modules/business/business-pricing";
import {
  readBusinessFill,
  resolveBusinessAuthorities,
  setBusinessFieldValue,
} from "../apps/desktop/src/main/modules/business/business-fill";
import { previewDraftExport } from "../apps/desktop/src/main/modules/export/draft-export";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../apps/desktop/src/main/modules/export/draft-export-file";
import {
  buildRuleTables,
  confirmRuleTables,
  updateRuleTableCell,
} from "../apps/desktop/src/main/modules/business/business-rule-tables";

const folder = resolve(
  process.argv[2] ??
    "test-results/wuli/2026-12-26T01-16-16/projects/e12ac399-e788-4b49-b922-5533c44317f4",
);
const library = resolve(folder, "../../library.db");
const exportDir = resolve("测试项目/导出");
const materials = resolve("测试项目/测试资料");

function say(text: string) {
  process.stdout.write(text + "\n");
}

if (!existsSync(join(folder, "project.db")))
  throw new Error("找不到项目：" + folder);
configureLibraryPath(library);

const template = await extractTemplateFromTender(folder);
say(
  `- 抽章：${template.status}${template.status === "invalid" ? "（" + ("message" in template ? template.message : "") + "）" : ""}`,
);
if (template.status !== "imported")
  throw new Error(
    "抽章失败：" + ("message" in template ? template.message : template.status),
  );
if (template.reconstructed)
  say(`- 无 Word 格式章，已按第八章重建底稿：${template.notice}`);
confirmTemplate(folder);

try {
  say(`- 报价确认：${JSON.stringify(confirmPricing(folder).summary)}`);
} catch (error) {
  say(`- 报价：${error instanceof Error ? error.message : error}`);
}

const resolved = withProject(folder, (db) =>
  resolveBusinessAuthorities(folder, db),
);
say(`- 权威回填 ${resolved} 项`);
let fill = readBusinessFill(folder);
const companyMd = existsSync(join(materials, "施工-公司资料.md"))
  ? readFileSync(join(materials, "施工-公司资料.md"), "utf8")
  : "";
const companyName =
  /\| 公司名称 \| ([^|]+)\|/u.exec(companyMd)?.[1].trim() ??
  "闽鑫恒泰建设集团有限公司";
const managerName =
  /项目经理\s+(\S+)/u.exec(companyMd)?.[1].replace(/，.*/, "") ?? "黄建国";
const aliases: Record<string, string> = {
  投标人名称: companyName,
  投标人: companyName,
  项目负责人: managerName,
  项目经理: managerName,
  工期: "768",
};
for (const field of fill.values) {
  if (field.status === "filled" || field.status === "na" || field.signature)
    continue;
  const hit = Object.entries(aliases).find(([key]) =>
    String(field.name).includes(key),
  );
  if (!hit) continue;
  try {
    fill = setBusinessFieldValue(folder, field.fieldId, hit[1]);
  } catch (error) {
    say(
      `- 字段「${field.name}」未写入：${error instanceof Error ? error.message : error}`,
    );
  }
}
say(
  `- 商务字段：已填 ${fill.stats.filled} / 共 ${fill.stats.total}，未决 ${fill.stats.unresolved}`,
);
const pending = fill.values
  .filter((field) => field.status !== "filled" && field.status !== "na")
  .map((field) => `${field.name}(${field.status})`);
say(`- 未填：${pending.slice(0, 20).join("、") || "无"}`);

const tables = buildRuleTables(folder);
for (const table of tables.tables) {
  if (table.result.key === "score_index") {
    for (const row of table.result.rows) {
      if (row.summary && !/【待/u.test(row.summary)) continue;
      updateRuleTableCell(folder, {
        tableId: table.id,
        rowId: row.id,
        column: "summary",
        value: row.chapterTitle
          ? `见「${row.chapterTitle}」对应施工组织措施`
          : "见技术标相应章节",
      });
    }
  } else {
    for (const row of table.result.rows) {
      if (!row.response || /【待/u.test(row.response))
        updateRuleTableCell(folder, {
          tableId: table.id,
          rowId: row.id,
          column: "response",
          value: "按施工组织设计相应章节响应，无偏离。",
        });
      if (/待复核|【待/u.test(row.conclusion))
        updateRuleTableCell(folder, {
          tableId: table.id,
          rowId: row.id,
          column: "conclusion",
          value: "无偏离",
        });
    }
  }
}
try {
  confirmRuleTables(folder);
} catch (error) {
  say(`- 规则表：${error instanceof Error ? error.message : error}`);
}

const ready = (next: DraftExportReview) => {
  if (next.status !== "ready") throw new Error("预检状态：" + next.status);
  return next;
};
const review = ready(previewDraftExport(folder));
const blockers = finalExportBlockers(review, "construction");
say(
  `- 预检：章节 ${review.snapshot.chapters.length}，警告 ${review.warnings.length}，定稿阻断 ${blockers.length}`,
);
for (const item of blockers) say(`  - ${item}`);
const finalOk = !blockers.length;
if (finalOk)
  await publishDraftExport(folder, review.reviewKey, { mode: "final" });
else {
  try {
    await publishDraftExport(folder, review.reviewKey, { mode: "final" });
  } catch (error) {
    say(`- 定稿拦截：${error instanceof Error ? error.message : error}`);
  }
  await publishDraftExport(folder, review.reviewKey);
}
const page = await readDraftExportPage(folder);
const book = await verifiedDraftExportPath(
  folder,
  page.latest!.id,
  finalOk ? "final" : "draft",
);
const fullCopy = join(exportDir, "五里高新园商办综合体-投标文件合册.docx");
copyFileSync(book, fullCopy);
copyFileSync(book, join(folder, "..", "..", "full-reexport.docx"));
const zip = await JSZip.loadAsync(readFileSync(book));
const xml = await zip.file("word/document.xml")?.async("string");
if (!xml) throw new Error("缺少 document.xml");
const inspect = {
  bytes: statSync(book).size,
  companyHits: xml.split(companyName).length - 1,
  managerHits: xml.split(managerName).length - 1,
  priceHits: xml.split("209860000").length - 1,
  blanks: (xml.match(/＿/gu) ?? []).length,
  pending: (xml.match(/【待(填写|核实|复核)/gu) ?? []).length,
  hasStubLine: xml.includes("以下为商务底稿"),
  hasPlaceholder: xml.includes("本章由技术标正文合册并入"),
  letterTo: /致：[＿_]*晋江永佳|致：晋江永佳/.test(xml.replace(/\s/g, "")),
  bidNo: xml.includes("晋建施招"),
};
say(`- 导出：${book}`);
say(`- 用户副本：${fullCopy}`);
say(`- 复核：${JSON.stringify(inspect, null, 2)}`);
writeFileSync(
  join(folder, "..", "..", "reexport-inspect.json"),
  JSON.stringify({ folder, inspect, blockers, book }, null, 2),
);
