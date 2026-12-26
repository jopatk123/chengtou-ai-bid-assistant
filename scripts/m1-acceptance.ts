import { initialOutlineRequest } from "@chengtou/contracts";
import { suggestInitialOutline } from "../apps/desktop/src/main/modules/outline/initial-outline";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { delivery, runDelivery } from "../apps/desktop/src/main/delivery";
import { confirmAnalysis } from "../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../apps/desktop/src/main/modules/project/bid-scopes";
import { outlineCandidates } from "../apps/desktop/src/main/modules/outline/outline-candidates";
import { saveOutlineDraft } from "../apps/desktop/src/main/modules/outline/outline-draft";
import { readOutlineScoreMappings } from "../apps/desktop/src/main/modules/outline/outline-score-mapping";
import {
  projectInfo,
  runProjectInfo,
} from "../apps/desktop/src/main/modules/project/project-info";
import {
  projectOverview,
  runProjectOverview,
} from "../apps/desktop/src/main/modules/project/project-overview";
import { importSource } from "../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../apps/desktop/src/main/projects";
import {
  purchaser,
  runPurchaser,
} from "../apps/desktop/src/main/modules/analysis/purchaser";
import {
  responseRequirements,
  runResponseRequirements,
} from "../apps/desktop/src/main/response-requirements";
import { convertSource } from "../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  chapterDraftFromCandidate,
  SINGLE_SCOPE_ID,
  type OutlineCandidate,
} from "@chengtou/contracts";
import {
  runTechnicalScores,
  technicalScores,
} from "../apps/desktop/src/main/modules/outline/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../apps/desktop/src/main/modules/project/working-range";
import { readFactSheet } from "../apps/desktop/src/main/modules/facts/fact-sheet";

/**
 * M1 真实样本走查：用一份真实招标文件从空项目走到「可导出的草稿」前一步，
 * 把每一步的产出、数量和阻塞点写成报告。仓库内没有 `docs/validation/`，报告写在 test-results。
 *
 * 只跑不写死响应的链路：导入、标段、锁定范围、六项规则解析、目录候选、评分覆盖。
 * 默认不调用模型（BID_INITIAL_AI=1 时调用并在临时项目采纳建议）、不导出 DOCX；写作与导出另按验收清单在桌面端核对。
 *
 * 用法：
 *   node --input-type=module -e 'const { runnerImport } = await import("vite"); …'
 */

const sample =
  process.env.BID_SAMPLE ??
  resolve(
    "测试项目/10.10【定稿】福州海关缉私局海水上新型洞察感知技术服务项目招标文件-金丰.docx",
  );
if (!existsSync(sample)) {
  process.stdout.write(`缺少样本，跳过 M1 验收：${sample}\n`);
  process.exit(0);
}
const root = resolve(
  "test-results/m1-acceptance",
  new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19),
);
mkdirSync(root, { recursive: true });

const lines: string[] = [];
function say(text = "") {
  lines.push(text);
  process.stdout.write(text + "\n");
}
function section(title: string) {
  say(`\n## ${title}\n`);
}

const store = new ProjectStore(join(root, "projects"));
const started = Date.now();
const { id } = store.create("M1 验收 · 真实样本");
const folder = store.projectFolder(id);

section("1. 导入");
const { sourceId, result } = await importSource(folder, sample);
await convertSource(folder, sourceId);
const [source] = store.sources(id);
say(
  `- 文件：${source.name}（${source.kind}，${(source.sizeBytes / 1024).toFixed(0)} KB）`,
);
say(`- 去重结果：${result}`);
say(`- 状态：${source.status}${source.error ? `（${source.error}）` : ""}`);
const kinds = source.blocks.reduce<Record<string, number>>((all, block) => {
  all[block.kind] = (all[block.kind] ?? 0) + 1;
  return all;
}, {});
say(
  `- 块数：${source.blocks.length}（${Object.entries(kinds)
    .map(([kind, count]) => `${kind} ${count}`)
    .join("，")}）`,
);
if (source.status !== "converted") {
  say("\n**导入或转换失败，走查中止。**");
  writeFileSync(
    join(root, "report.md"),
    `# M1 真实样本走查\n${lines.join("\n")}\n`,
  );
  process.exit(1);
}

const headings = source.blocks.filter((block) => block.kind === "heading");
say(
  `- 标题块：${headings.length}，前 10 个：${
    headings
      .slice(0, 10)
      .map((block) => block.text)
      .join(" / ") || "（无）"
  }`,
);

section("2. 标段");
const options = projectScopes(folder);
say(
  `- 候选：${options.candidates.length} 个${options.candidates.length ? "：" + options.candidates.map((c) => c.name).join(" / ") : ""}`,
);
say(`- 单标段（整份文件）：${options.single}`);
say(`- 范围就绪：${options.ready}`);
const scopeId = options.single ? SINGLE_SCOPE_ID : options.candidates[0]?.id;
if (!scopeId) {
  say("\n**没有可用标段候选，走查中止。**");
  writeFileSync(
    join(root, "report.md"),
    `# M1 真实样本走查\n${lines.join("\n")}\n`,
  );
  process.exit(1);
}
confirmScope(folder, options.revision, scopeId);
const preview = previewRange(folder);
say(
  `- 锁定范围：V${preview.version ?? "未锁定"}，名称「${preview.copy.name}」，工作副本 ${preview.copy.files.reduce((sum, file) => sum + file.blocks.length, 0)} 块`,
);
say(`- 待确认补遗：${preview.pendingAddenda} 条`);
const version = confirmRange(folder, preview.token);
say(`- 锁定成功：V${version}`);

section("3. 六项必选解析（规则提取）");
const results: [string, () => unknown][] = [
  ["projectInfo", () => projectInfo(folder)],
  ["projectOverview", () => projectOverview(folder)],
  ["partAInfo", () => purchaser(folder)],
  ["techRequirements", () => technicalScores(folder)],
  ["deliveryAndServiceRequirements", () => delivery(folder)],
  ["responseFileRequirements", () => responseRequirements(folder)],
];
const runners = [
  runProjectInfo,
  runProjectOverview,
  runPurchaser,
  runTechnicalScores,
  runDelivery,
  runResponseRequirements,
];
for (const run of runners) run(folder, version);
for (const [key, read] of results) {
  const state = read() as {
    result?: {
      error?: string;
      manual?: unknown;
      clauses?: unknown[];
      fields?: unknown[];
      items?: unknown[];
      rules?: unknown[];
    };
  };
  const result = state.result;
  const count =
    result?.clauses?.length ?? result?.fields?.length ?? result?.items?.length;
  say(
    `- ${key}：${result ? (result.error ? `失败（${result.error}）` : `有结果，${count ?? 0} 条`) : "未执行"}${result?.manual ? " · 人工结论" : ""}`,
  );
}
const scores = technicalScores(folder);
const scoreItems = scores.result?.items ?? [];
say(
  `- 技术评分项：${scoreItems.length} 条，合计 ${scoreItems.reduce((sum, item) => sum + item.points, 0)} 分`,
);
for (const item of scoreItems) {
  const source = scores.result?.sources[item.sourceKey];
  say(
    `  - ${item.name}（${item.points} 分，块 ${source?.ordinal ?? "未知"}，行 ${item.row}）`,
  );
}

section("4. 解析确认");
try {
  confirmAnalysis(folder, {
    scopeVersion: version,
    versions: {
      projectInfo: 1,
      projectOverview: 1,
      partAInfo: 1,
      techRequirements: 1,
      deliveryAndServiceRequirements: 1,
      responseFileRequirements: 1,
    },
  });
  say("- 确认成功");
} catch (error) {
  say(`- 确认失败：${(error as Error).message}`);
}

section("5. 一级目录");
const { confirmedAt, analysisRevision } = technicalScores(folder);
const candidates: OutlineCandidate[] = confirmedAt
  ? outlineCandidates(folder, version, confirmedAt)
  : [];
say(`- 候选：${candidates.length} 个`);
for (const candidate of candidates.slice(0, 15))
  say(
    `  - ${candidate.title}（块 ${candidate.source.ordinal}${candidate.source.row ? ` · 行 ${candidate.source.row}` : ""}）`,
  );
if (process.env.BID_INITIAL_AI === "1") {
  const { BID_MODEL_URL, BID_MODEL_KEY, BID_MODEL_NAME } = process.env;
  if (
    !BID_MODEL_URL ||
    !BID_MODEL_KEY ||
    !BID_MODEL_NAME ||
    !analysisRevision ||
    !confirmedAt
  )
    throw new Error("请核对模型配置和解析确认状态");
  const proposal = await suggestInitialOutline(folder, analysisRevision, {
    baseUrl: BID_MODEL_URL,
    apiKey: BID_MODEL_KEY,
    model: BID_MODEL_NAME,
    jsonMode: true,
    timeoutMs: 90000,
  });
  for (const row of proposal.chapters)
    say(
      "- " +
        row.chapter.title +
        " · " +
        row.scores.map((s) => s.name).join(" / ") +
        " · " +
        row.reason,
    );
  say("- 排除：" + proposal.excluded.join(" / "));
  saveOutlineDraft(
    folder,
    initialOutlineRequest(proposal, version, confirmedAt, analysisRevision),
  );
} else if (candidates.length) {
  const saved = saveOutlineDraft(folder, {
    scopeVersion: version,
    analysisConfirmedAt: confirmedAt!,
    analysisRevision: analysisRevision!,
    expectedVersion: 0,
    chapters: candidates.map(chapterDraftFromCandidate),
  });
  say(
    `- 草稿保存：${saved.status}${saved.status === "saved" ? `，${saved.draft.chapters.length} 章` : ""}`,
  );
}

section("6. 评分覆盖");
const mappings = readOutlineScoreMappings(folder);
if (!mappings) say("- 无法读取（目录草稿或解析未就绪）");
else {
  const counts = mappings.items.reduce<Record<string, number>>((all, item) => {
    all[item.status] = (all[item.status] ?? 0) + 1;
    return all;
  }, {});
  say(
    `- 评分项 ${mappings.items.length} 条：${Object.entries(counts)
      .map(([status, count]) => `${status} ${count}`)
      .join("，")}`,
  );
  say(`- 阻塞确认的评分项：${counts.unmapped ?? 0} 条未映射`);
}

section("7. 事实表");
const sheet = readFactSheet(folder);
say(
  `- 条目 ${sheet.items.length} 条，分组 ${sheet.groups.length} 个，已确认版本：${sheet.confirmedVersion ?? "未确认"}`,
);

section("8. 耗时与结论");
say(`- 全流程耗时：${((Date.now() - started) / 1000).toFixed(1)} 秒`);
say(`- 项目目录：${folder}`);
writeFileSync(
  join(root, "report.md"),
  `# M1 真实样本走查\n\n样本：\`${sample}\`\n${lines.join("\n")}\n`,
);
say(`- 报告：${join(root, "report.md")}`);
