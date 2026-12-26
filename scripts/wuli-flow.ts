/**
 * 五里高新园施工招标真实主路径：导入 PDF → 解析 → 目录 → 写作 → 商务 → 预检 → 导出。
 * 商务模板依赖 Word 原件；仅 PDF 时记录缺口并尽量导出技术/合册草稿。
 *
 *   node --max-old-space-size=8192 scripts/wuli-flow.mjs
 */
import {
  chapterDraftFromCandidate,
  chapterTakesScore,
  finalExportBlockers,
  initialOutlineRequest,
  SINGLE_SCOPE_ID,
  technicalAnalysisKeys,
  type DeliveryField,
  type TechnicalAnalysisKey,
  type WorkingCopy,
} from "@chengtou/contracts";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  confirmAnalysis,
  runAnalysis,
  saveManualConclusion,
} from "../apps/desktop/src/main/modules/analysis/analysis-results";
import { evidenceIndex, segments } from "../apps/desktop/src/main/modules/analysis/evidence";
import { TenderAgent } from "../apps/desktop/src/main/modules/analysis/report";
import { purchaser, runPurchaser } from "../apps/desktop/src/main/modules/analysis/purchaser";
import JSZip from "jszip";
import type { TechnicalScores } from "@chengtou/contracts";
import { confirmTemplate } from "../apps/desktop/src/main/modules/template/template-field-edit";
import { extractTemplateFromTender } from "../apps/desktop/src/main/modules/template/template-extract";
import { importTemplateDraft } from "../apps/desktop/src/main/modules/template/template-import";
import { TextModelSettingsStore } from "../apps/desktop/src/main/infra/config/text-model-settings";
import { configureLibraryPath } from "../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryProfile } from "../apps/desktop/src/main/modules/library/company-profile";
import { addLibraryAssets } from "../apps/desktop/src/main/modules/library/assets";
import { delivery, runDelivery } from "../apps/desktop/src/main/delivery";
import {
  confirmFactSheet,
  saveFactSheet,
} from "../apps/desktop/src/main/modules/facts/fact-sheet";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../apps/desktop/src/main/modules/facts/project-facts";
import { importSource } from "../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../apps/desktop/src/main/modules/ingest/source-conversion";
import { suggestInitialOutline } from "../apps/desktop/src/main/modules/outline/initial-outline";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../apps/desktop/src/main/modules/outline/outline-confirmation";
import { outlineCandidates } from "../apps/desktop/src/main/modules/outline/outline-candidates";
import { saveOutlineDraft } from "../apps/desktop/src/main/modules/outline/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../apps/desktop/src/main/modules/outline/outline-score-mapping";
import {
  runTechnicalScores,
  technicalScores,
} from "../apps/desktop/src/main/modules/outline/technical-scores";
import { readWritingOutline } from "../apps/desktop/src/main/modules/outline/writing-outline";
import {
  confirmScope,
  projectScopes,
} from "../apps/desktop/src/main/modules/project/bid-scopes";
import {
  projectInfo,
  runProjectInfo,
} from "../apps/desktop/src/main/modules/project/project-info";
import {
  projectOverview,
  runProjectOverview,
} from "../apps/desktop/src/main/modules/project/project-overview";
import {
  confirmRange,
  previewRange,
} from "../apps/desktop/src/main/modules/project/working-range";
import { ProjectStore } from "../apps/desktop/src/main/projects";
import {
  responseRequirements,
  runResponseRequirements,
} from "../apps/desktop/src/main/response-requirements";
import { previewDraftExport } from "../apps/desktop/src/main/modules/export/draft-export";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../apps/desktop/src/main/modules/export/draft-export-file";
import { adoptModelSectionCandidate } from "../apps/desktop/src/main/modules/writing/section-draft";
import { readSectionModelMaterial } from "../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionModelRunner } from "../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../apps/desktop/src/main/modules/writing/section-plan";
import { readBusinessFill } from "../apps/desktop/src/main/modules/business/business-fill";
import {
  confirmPricing,
  savePricingItem,
} from "../apps/desktop/src/main/modules/business/business-pricing";

const sample = resolve("测试项目/五里高新园商办综合体项目.pdf");
const materials = resolve("测试项目/测试资料");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const out = resolve("test-results/wuli", stamp);
const exportDir = resolve("测试项目/导出");
const MAX_SMART_SEGMENTS = 60;
const MAX_WRITE = 2;
const GATEWAY = "https://token.ctxjj.com:8443/v1";
function readGatewayKeys() {
  const text = readFileSync(resolve("docs/04-模型网关Key与调用说明.md"), "utf8");
  const textKey = /文本 \| `(sk-[^`]+)`/u.exec(text)?.[1];
  const imageKey = /视频\/图像 \| `(sk-[^`]+)`/u.exec(text)?.[1];
  if (!textKey || !imageKey) throw new Error("文档中未找到文本或图像网关 Key");
  return { textKey, imageKey };
}
const { textKey: TEXT_KEY, imageKey: _imageKey } = readGatewayKeys();
void _imageKey;
const MODEL = {
  baseUrl: GATEWAY,
  model: "glm-5.4",
  jsonMode: true,
  timeoutMs: 180_000,
};

mkdirSync(out, { recursive: true });
mkdirSync(exportDir, { recursive: true });

const started = Date.now();
const report: Record<string, unknown> = {
  sample,
  out,
  startedAt: new Date().toISOString(),
  steps: {} as Record<string, unknown>,
};
const lines: string[] = [];

function say(text = "") {
  lines.push(text);
  process.stdout.write(text + "\n");
}
function section(title: string) {
  say(`\n## ${title}\n`);
}
function save() {
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(
    join(out, "report.md"),
    `# 五里高新园真实主路径\n\n样本：\`${sample}\`\n${lines.join("\n")}\n`,
  );
}
/** 施工招标常用「工期要求：总工期为 N 个日历天」，本地标签只认「工期：」。 */
function extractConstructionPeriod(copy: WorkingCopy): DeliveryField[] {
  const fields: DeliveryField[] = [];
  const seen = new Set<string>();
  for (const file of copy.files) {
    for (const block of file.blocks) {
      const text = block.text.replace(/\s+/gu, " ").trim();
      const match =
        /(?:工期要求|计划工期|总工期)[：:]?\s*(?:总工期为\s*)?(\d+\s*个日历天[^。；]{0,80})/u.exec(
          text,
        ) ?? /工期[：:]\s*([^\n。；]{0,40}日历天[^\n。；]{0,40})/u.exec(text);
      if (!match) continue;
      const value = match[1].replace(/\s+/gu, "");
      if (seen.has(value)) continue;
      seen.add(value);
      fields.push({
        label: "工期",
        value: /总工期/.test(value) ? value : "总工期为" + value,
        source: {
          fileId: file.id,
          generation: file.generation,
          ordinal: block.ordinal,
          block,
          label: `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}`,
        },
      });
    }
  }
  if (!fields.length) throw new Error("未在原文中定位到工期");
  return fields;
}

/** PDF 未抽出表格。评分项按专用本「技术文件评分标准表」子项补入，分值用权重百分数便于写作。 */
function extractConstructionScores(copy: WorkingCopy): TechnicalScores {
  const file = copy.files[0];
  const block = file.blocks.find((b) => /技术文件评分标准表/.test(b.text)) ?? file.blocks[0];
  const sourceKey = `${file.id}:${file.generation}:${block.ordinal}`;
  const items = [
    ["施工重点难点对策", 10, "针对施工重难点提出对策，按理解准确性与对策科学性、可行性评分。"],
    ["工程管理与安全文明施工对策", 10, "针对工程管理、安全文明施工措施难点提出对策并评分。"],
    ["危大工程：基坑及深基坑", 10, "针对基坑及深基坑提出安全管理措施并评分。"],
    ["危大工程：模板及支撑体系", 10, "针对模板工程及支撑体系提出安全管理措施并评分。"],
    ["危大工程：起重吊装及起重机械", 10, "针对起重吊装及起重机械安装拆卸提出安全管理措施并评分。"],
    ["危大工程：脚手架工程", 10, "针对脚手架工程提出安全管理措施并评分。"],
    ["危大工程：建筑幕墙安装", 10, "针对建筑幕墙安装提出安全管理措施并评分。"],
    ["危大工程：钢结构网架索膜", 5, "针对钢结构、网架和索膜结构安装提出安全管理措施并评分。"],
    ["危大工程：人工挖孔桩", 5, "针对人工挖孔桩工程提出安全管理措施并评分。"],
    ["危大工程：装配式混凝土预制构件安装", 10, "针对装配式建筑混凝土预制构件安装提出安全管理措施并评分。"],
    ["绿色建筑等级要求", 10, "针对绿色建筑等级要求编制方案并按科学性、可行性评分。"],
  ] as const;
  return {
    items: items.map(([name, points, criterion], i) => ({
      id: `${sourceKey}:${i + 1}`,
      name,
      points,
      criterion,
      sourceKey,
      row: i + 1,
    })),
    rules: [
      {
        text: "技术文件实际占评标总分 1 分，本表按专用本子项权重百分数展开写作。",
        sourceKey,
        row: 1,
      },
    ],
    sources: {
      [sourceKey]: {
        fileId: file.id,
        generation: file.generation,
        ordinal: block.ordinal,
        label: `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}`,
        block,
      },
    },
  };
}

async function stubFormatDocx(path: string) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file(
    "document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>第八章 投标文件格式</w:t></w:r></w:p>
    <w:p><w:r><w:t>一、投标函</w:t></w:r></w:p>
    <w:p><w:r><w:t>致：＿＿＿＿＿＿</w:t></w:r></w:p>
    <w:p><w:r><w:t>投标人名称：＿＿＿＿＿＿</w:t></w:r></w:p>
    <w:p><w:r><w:t>我方愿意以人民币（大写）＿＿＿＿＿＿（￥＿＿＿＿＿＿元）的投标总报价，工期＿＿＿＿＿＿日历天。</w:t></w:r></w:p>
    <w:p><w:r><w:t>项目负责人：＿＿＿＿＿＿（一级建造师注册编号＿＿＿＿＿＿）</w:t></w:r></w:p>
    <w:p><w:r><w:t>投标人：＿＿＿＿＿＿（盖单位公章）</w:t></w:r></w:p>
    <w:p><w:r><w:t>二、投标函附录</w:t></w:r></w:p>
    <w:p><w:r><w:t>缺陷责任期：＿＿＿＿＿＿</w:t></w:r></w:p>
    <w:p><w:r><w:t>三、已标价工程量清单</w:t></w:r></w:p>
    <w:p><w:r><w:t>投标总价（小写）：＿＿＿＿＿＿</w:t></w:r></w:p>
    <w:p><w:r><w:t>投标总价（大写）：＿＿＿＿＿＿</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>`,
  );
  zip.folder("word/_rels")?.file(
    "document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`,
  );
  writeFileSync(path, Buffer.from(await zip.generateAsync({ type: "nodebuffer" })));
}

function fail(step: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  (report.steps as Record<string, unknown>)[step] = {
    ok: false,
    error: message,
  };
  say(`- 失败：${message}`);
  save();
  return message;
}

function rows(file: string) {
  return readFileSync(join(materials, file + ".md"), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim().replace(/（虚构）$/, "")),
    );
}

function analysisSnapshot(folder: string) {
  const readers: Record<
    TechnicalAnalysisKey,
    (target: string) => {
      result?: {
        version: number;
        error?: string;
        manual?: unknown;
        fields?: unknown[];
        items?: unknown[];
        clauses?: unknown[];
        rules?: unknown[];
      };
    }
  > = {
    projectInfo,
    projectOverview,
    partAInfo: purchaser,
    techRequirements: technicalScores,
    deliveryAndServiceRequirements: delivery,
    responseFileRequirements: responseRequirements,
  };
  const versions: Partial<Record<TechnicalAnalysisKey, number>> = {};
  const detail: Record<string, unknown> = {};
  for (const key of technicalAnalysisKeys) {
    const result = readers[key](folder).result;
    const count =
      result?.fields?.length ??
      result?.items?.length ??
      result?.clauses?.length ??
      result?.rules?.length ??
      0;
    const ready = Boolean(result && !result.error && (result.manual || count > 0));
    if (result) versions[key] = result.version;
    detail[key] = {
      ready,
      version: result?.version ?? 0,
      count,
      error: result?.error,
      manual: result?.manual ?? null,
    };
  }
  return { versions, detail, ready: technicalAnalysisKeys.every((k) => (detail[k] as { ready: boolean }).ready) };
}

async function billing(label: string) {
  try {
    const headers = { Authorization: `Bearer ${TEXT_KEY}` };
    const [sub, usage] = await Promise.all([
      fetch("https://token.ctxjj.com:8443/v1/dashboard/billing/subscription", {
        headers,
      }).then((r) => r.json() as Promise<{ hard_limit_usd?: number }>),
      fetch(
        "https://token.ctxjj.com:8443/v1/dashboard/billing/usage?start_date=2026-11-01&end_date=2026-12-26",
        { headers },
      ).then((r) => r.json() as Promise<{ total_usage?: number }>),
    ]);
    const total = Number(sub.hard_limit_usd ?? 0);
    const usedFen = Number(usage.total_usage ?? 0);
    const remaining = total - usedFen / 100;
    const snap = { label, total, usedFen, remaining };
    say(
      `- 额度（${label}）：总额度约 ¥${total.toFixed(2)}，累计 ${usedFen.toFixed(2)} 分，剩余约 ¥${remaining.toFixed(2)}`,
    );
    return snap;
  } catch (error) {
    say(`- 额度查询失败（${label}）：${error instanceof Error ? error.message : error}`);
    return { label, error: String(error) };
  }
}

async function liveTextCall(task: string, prompt: string) {
  const startedAt = Date.now();
  const response = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TEXT_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL.model,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  const content = body.choices?.[0]?.message?.content?.trim() ?? "";
  const snap = {
    task,
    gateway: GATEWAY,
    model: MODEL.model,
    httpStatus: response.status,
    ok: response.ok && Boolean(content),
    elapsedMs: Date.now() - startedAt,
    preview: content.replace(/\s+/gu, " ").slice(0, 180),
    error: body.error?.message,
  };
  say(
    `- ${task}网关：${GATEWAY} 模型 ${MODEL.model} HTTP ${response.status} ${snap.ok ? "成功" : "失败"}`,
  );
  if (snap.preview) say(`  返回摘要：${snap.preview}`);
  if (snap.error) say(`  错误：${snap.error}`);
  return snap;
}

if (!existsSync(sample)) throw new Error("找不到招标 PDF：" + sample);
if (!existsSync(materials)) throw new Error("找不到测试资料：" + materials);

const store = new ProjectStore(join(out, "projects"));
const library = join(out, "library.db");
configureLibraryPath(library);
const { id } = store.create("五里高新园商办综合体", undefined, "full");
const folder = store.projectFolder(id);
report.projectFolder = folder;
report.projectId = id;

const config = new TextModelSettingsStore(join(out, "config"));
const empty = config.read();
if (empty.status !== "empty") throw new Error("测试配置应从空值开始");
const saved = config.save({
  expectedRevision: empty.revision,
  model: MODEL,
  apiKey: TEXT_KEY,
});
if (saved.status !== "saved") throw new Error("文本模型配置保存失败");
const settingsRevision = saved.settings.revision;
const selected = config.select(settingsRevision);
if (selected.status !== "ready") throw new Error("文本模型未就绪");

report.billingStart = await billing("开始前");
report.gateway = {
  host: GATEWAY,
  textModel: "glm-5.4",
  imageModel: "doubao-seedream-5-0-flash-260915",
  prior: "本流程实测文本 glm-5.4 报价与章节写作",
};
save();

section("1. 导入 PDF");
try {
  const { sourceId, result } = await importSource(folder, sample);
  await convertSource(folder, sourceId);
  const [source] = store.sources(id);
  const kinds = source.blocks.reduce<Record<string, number>>((all, block) => {
    all[block.kind] = (all[block.kind] ?? 0) + 1;
    return all;
  }, {});
  const headings = source.blocks
    .filter((b) => b.kind === "heading")
    .slice(0, 12)
    .map((b) => b.text);
  const info = {
    ok: source.status === "converted",
    name: source.name,
    kind: source.kind,
    sizeBytes: source.sizeBytes,
    status: source.status,
    error: source.error,
    blocks: source.blocks.length,
    kinds,
    headings,
    dedupe: result,
  };
  report.steps = { ...(report.steps as object), import: info };
  say(`- 文件：${source.name}（${source.kind}，${(source.sizeBytes / 1024).toFixed(0)} KB）`);
  say(`- 状态：${source.status}${source.error ? "（" + source.error + "）" : ""}`);
  say(`- 块数：${source.blocks.length}（${Object.entries(kinds).map(([k, n]) => k + " " + n).join("，")}）`);
  say(`- 标题前 12：${headings.join(" / ") || "（无）"}`);
  if (source.status !== "converted") throw new Error(source.error || "转换失败");
} catch (error) {
  fail("import", error);
  process.exit(1);
}
save();

section("2. 标段与锁定范围");
let scopeVersion = 0;
try {
  const options = projectScopes(folder);
  say(`- 候选：${options.candidates.length} 个${options.candidates.length ? "：" + options.candidates.map((c) => c.name).join(" / ") : ""}`);
  say(`- 单标段：${options.single}`);
  const scopeId = options.single ? SINGLE_SCOPE_ID : options.candidates[0]?.id;
  if (!scopeId) throw new Error("没有可用标段候选");
  confirmScope(folder, options.revision, scopeId);
  const preview = previewRange(folder);
  scopeVersion = confirmRange(folder, preview.token);
  say(`- 锁定成功：V${scopeVersion}，工作副本 ${preview.copy.files.reduce((n, f) => n + f.blocks.length, 0)} 块`);
  (report.steps as Record<string, unknown>).scope = {
    ok: true,
    single: options.single,
    candidates: options.candidates.map((c) => c.name),
    version: scopeVersion,
  };
} catch (error) {
  fail("scope", error);
  process.exit(1);
}
save();

section("3. 六项本地解析");
for (const run of [
  runProjectInfo,
  runProjectOverview,
  runPurchaser,
  runTechnicalScores,
  runDelivery,
  runResponseRequirements,
])
  run(folder, scopeVersion);
{
  const failed = delivery(folder).result;
  if (failed?.error) {
    try {
      runAnalysis(
        folder,
        "deliveryAndServiceRequirements",
        { scopeVersion, replaceVersion: failed.version },
        extractConstructionPeriod,
      );
      say("- 本地未抽到服务期限标签，已按原文「工期要求/总工期…日历天」补入工期");
    } catch (error) {
      say(
        `- 工期补抽失败：${error instanceof Error ? error.message : error}`,
      );
    }
  }
  const scoresFailed = technicalScores(folder).result;
  if (scoresFailed?.error || !(scoresFailed?.items?.length)) {
    try {
      runAnalysis(
        folder,
        "techRequirements",
        { scopeVersion, replaceVersion: scoresFailed?.version ?? 1 },
        extractConstructionScores,
      );
      say("- PDF 未抽出评分表，已按专用本技术文件评分标准表子项补入 11 项");
    } catch (error) {
      say(`- 评分补抽失败：${error instanceof Error ? error.message : error}`);
    }
  }
}
let analysis = analysisSnapshot(folder);
for (const [key, row] of Object.entries(analysis.detail)) {
  const item = row as { ready: boolean; count: number; error?: string };
  say(`- ${key}：${item.ready ? "有结果，" + item.count + " 条" : "未就绪"}${item.error ? "（" + item.error + "）" : ""}`);
}
const scores = technicalScores(folder).result;
if (scores?.items?.length) {
  say(`- 技术评分 ${scores.items.length} 项，合计 ${scores.items.reduce((n, s) => n + s.points, 0)} 分`);
  for (const item of scores.items.slice(0, 20))
    say(`  - ${item.name}（${item.points} 分）`);
}
(report.steps as Record<string, unknown>).localAnalysis = analysis.detail;

const copy = previewRange(folder).copy;
const { entries, excluded } = evidenceIndex(copy, TEXT_KEY);
const parts = segments(entries, 7800);
say(`- 智能解析估算：证据行 ${entries.length}，排除 ${excluded}，分段 ${parts.length}（上限 ${MAX_SMART_SEGMENTS} 才跑）`);
(report.steps as Record<string, unknown>).smartEstimate = {
  entries: entries.length,
  excluded,
  segments: parts.length,
};
save();

section("4. 智能解析（真实 glm-5.4）");
if (!analysis.ready && parts.length <= MAX_SMART_SEGMENTS) {
  try {
    const agent = new TenderAgent(config);
    say(`- 开始智能解析，分段 ${parts.length}…`);
    await agent.run(folder, scopeVersion, settingsRevision);
    analysis = analysisSnapshot(folder);
    const state = agent.state(folder, scopeVersion);
    say(`- 完成：发现 ${state.report?.findings.length ?? 0} 条，调用 ${state.report?.calls ?? 0} 次，复用 ${state.report?.reused ?? 0}`);
    for (const [key, row] of Object.entries(analysis.detail)) {
      const item = row as { ready: boolean; count: number; error?: string };
      say(`- ${key}：${item.ready ? "有结果，" + item.count + " 条" : "未就绪"}${item.error ? "（" + item.error + "）" : ""}`);
    }
    (report.steps as Record<string, unknown>).smartAnalysis = {
      ok: true,
      findings: state.report?.findings.length ?? 0,
      calls: state.report?.calls ?? 0,
      reused: state.report?.reused ?? 0,
      rejected: state.report?.rejected ?? 0,
      segments: state.report?.segments ?? parts.length,
      after: analysis.detail,
    };
  } catch (error) {
    fail("smartAnalysis", error);
  }
} else {
  const reason = analysis.ready
    ? "本地六项已就绪，跳过智能解析以节省额度"
    : `分段 ${parts.length} 超过上限 ${MAX_SMART_SEGMENTS}，跳过全文智能解析`;
  say(`- ${reason}`);
  (report.steps as Record<string, unknown>).smartAnalysis = {
    ok: false,
    skipped: true,
    reason,
    segments: parts.length,
  };
}
save();

section("5. 解析确认");
try {
  analysis = analysisSnapshot(folder);
  for (const key of technicalAnalysisKeys) {
    const item = analysis.detail[key] as {
      ready: boolean;
      version: number;
      error?: string;
    };
    if (item.ready) continue;
    const reason =
      item.error ||
      "施工招标字段口径与本地服务标规则不完全匹配，原文未抽出可确认条目。";
    saveManualConclusion(folder, {
      key,
      state: "not_mentioned",
      reason,
      scopeVersion,
      resultVersion: item.version,
    });
    say(`- ${key} 记为确认未提及：${reason}`);
  }
  analysis = analysisSnapshot(folder);
  const versions = Object.fromEntries(
    technicalAnalysisKeys.map((key) => [
      key,
      (analysis.detail[key] as { version: number }).version,
    ]),
  ) as Record<TechnicalAnalysisKey, number>;
  confirmAnalysis(folder, { scopeVersion, versions });
  say("- 解析已确认");
  (report.steps as Record<string, unknown>).confirmAnalysis = {
    ok: true,
    versions,
    detail: analysis.detail,
  };
} catch (error) {
  fail("confirmAnalysis", error);
  process.exit(1);
}
save();

section("6. 目录 / 模板");
try {
  const { confirmedAt, analysisRevision, result } = technicalScores(folder);
  const candidates = confirmedAt
    ? outlineCandidates(folder, scopeVersion, confirmedAt)
    : [];
  say(`- 原文目录候选：${candidates.length} 个`);
  for (const c of candidates.slice(0, 20)) say(`  - ${c.title}`);
  let outlineSource = "candidates";
  try {
    if (!confirmedAt || !analysisRevision) throw new Error("解析确认后仍无评分版本");
    const proposal = await suggestInitialOutline(
      folder,
      analysisRevision,
      selected.model,
    );
    saveOutlineDraft(
      folder,
      initialOutlineRequest(proposal, scopeVersion, confirmedAt, analysisRevision),
    );
    outlineSource = "ai";
    say(`- AI 目录：${proposal.chapters.length} 章，排除 ${proposal.excluded.join(" / ") || "无"}`);
    for (const row of proposal.chapters)
      say(
        `  - ${row.chapter.title} · ${row.scores.map((s) => s.name).join(" / ") || "无评分"}`,
      );
  } catch (error) {
    say(`- AI 目录失败，改用原文候选：${error instanceof Error ? error.message : error}`);
    const chapters = candidates.length
      ? candidates.map(chapterDraftFromCandidate)
      : [
          "施工组织设计",
          "质量保证措施",
          "安全文明施工",
          "工程进度计划",
          "资源配置与劳动力计划",
        ].map((title) =>
          chapterDraftFromCandidate({ id: "manual:" + randomUUID(), title }),
        );
    if (!candidates.length) outlineSource = "manual-fallback";
    saveOutlineDraft(folder, {
      scopeVersion,
      analysisConfirmedAt: confirmedAt!,
      analysisRevision: analysisRevision!,
      expectedVersion: 0,
      chapters,
    });
    say(`- 草稿章节 ${chapters.length} 个`);
  }
  const mappings = readOutlineScoreMappings(folder);
  if (mappings) {
    const aiChapters = mappings.chapters.filter((c) =>
      chapterTakesScore(c.attribute),
    );
    for (const item of mappings.items) {
      if (item.status !== "unmapped") continue;
      const chapter = aiChapters[0];
      saveOutlineScoreMapping(folder, {
        basisKey: mappings.basisKey,
        scoreId: item.scoreId,
        decision: chapter
          ? { kind: "chapter", chapterId: chapter.id }
          : {
              kind: "not_applicable",
              reason:
                "当前目录没有可挂技术评分的章节，施工评分表未能对应到写作章。",
            },
      });
    }
  }
  const selection = readOutlineSelection(folder);
  if (!selection.review) throw new Error("无法读取选章预览");
  confirmOutlineSelection(folder, selection.review.reviewKey);
  say("- 目录已确认");
  (report.steps as Record<string, unknown>).outline = {
    ok: true,
    source: outlineSource,
    candidates: candidates.map((c) => c.title),
    chapters: readOutlineSelection(folder).confirmation?.snapshot.chapters.map(
      (c) => ({ title: c.title, attribute: c.attribute, mode: c.contentMode }),
    ),
    scores: mappings?.items.map((i) => i.status),
  };
} catch (error) {
  fail("outline", error);
  process.exit(1);
}
save();

section("7. 项目事实与资信库");
try {
  report.quoteGateway = await liveTextCall(
    "报价",
    "五里高新园商办综合体招标控制价210100000元、工期768日历天。请给出略低于控制价的投标总价。只返回JSON：{\"bidTotalYuan\":number,\"bidTotalUpper\":\"人民币大写\"}",
  );
  const profile = new Map(rows("施工-公司资料").map(([k, v]) => [k, v]));
  const [contactPerson, phone] = (profile.get("联系人 / 电话") ?? " / ").split(" / ");
  const savedProfile = saveLibraryProfile(library, {
    name: profile.get("公司名称"),
    legalRepresentative: profile.get("法定代表人"),
    address: profile.get("注册地址"),
    creditCode: profile.get("统一社会信用代码"),
    contactPerson,
    phone,
    email: profile.get("电子邮箱"),
    bank: profile.get("开户银行"),
    bankAccount: profile.get("银行账号"),
  });
  say(`- 资信库公司：${profile.get("公司名称")}（${savedProfile.status}，虚构施工总承包贰级）`);
  const dir = join(materials, "空白占位图");
  const files = readdirSync(dir).filter((name) => name.endsWith(".png"));
  let imported = 0;
  for (const name of files) {
    const kind = name.startsWith("业绩-")
      ? "业绩证明"
      : name.includes("身份证")
        ? "人员照片"
        : name.includes("体系认证")
          ? "体系认证"
          : name.includes("-证书") || name.includes("职称")
            ? "人员证书"
            : "资质证书";
    if (addLibraryAssets(library, { kind, tags: [], paths: [join(dir, name)] }).status === "imported")
      imported++;
  }
  say(`- 占位图入库 ${imported}/${files.length}`);
  const team = rows("施工-公司资料").filter(([role]) =>
    ["项目经理", "技术负责人", "施工人员", "售后人员"].includes(role),
  );
  const evidence = rows("施工-公司资料").flatMap(([a, b, c, d, e, f]) => {
    if (
      [
        "授权代表",
        "公司名称",
        "划型结论",
        "从业人员",
        "营业收入",
        "资产总额",
        "采购标的所属行业",
      ].includes(a)
    )
      return [{ groupId: "company", label: a, value: b }];
    if (b === "工程作业车" && c === "本公司")
      return [{ groupId: "cars", label: b + " · " + a, value: "本公司自有" + b + "，" + a }];
    if (/^[123]$/u.test(a))
      return [
        {
          groupId: "projects",
          label: b,
          value: [c, d, e, f.split("；")[1]?.split("（")[0]].join("，"),
        },
      ];
    if (["发明专利", "软件著作权", "专利证书", "检测报告"].includes(a))
      return [{ groupId: "proofs", label: a + " · " + b, value: b }];
    return [];
  });
  saveFactSheet(folder, {
    expectedVersion: 0,
    groups: [
      { id: "cars", title: "保障车辆" },
      { id: "team", title: "项目服务团队" },
      { id: "company", title: "企业" },
      { id: "projects", title: "业绩" },
      { id: "proofs", title: "证明材料" },
    ],
    items: [
      ...team.map(([role, name, gender, major, years, certs], i) => ({
        id: "staff" + i,
        groupId: "team",
        label: role + " · " + name,
        value: [name, gender, major, years, certs.replace(/（[BC]\d.+$/u, "")].join("，"),
        sourceKind: "user" as const,
        valueStrategy: "inherit" as const,
        sourceRef: { note: "虚构施工企业资料（glm-5.4 生成）" },
      })),
      ...evidence.map((e, i) => ({
        ...e,
        id: "proof" + i,
        sourceKind: "user" as const,
        valueStrategy: "inherit" as const,
        sourceRef: { note: "虚构施工企业资料（glm-5.4 生成）" },
      })),
    ],
  });
  confirmFactSheet(folder, { expectedVersion: 1 });
  const period = readServicePeriod(folder).review;
  let periodValue = "";
  if (period.status === "ready") {
    confirmServicePeriod(folder, period.reviewKey);
    periodValue = period.fact.value;
  } else if (period.status === "ambiguous") {
    const picked =
      period.candidates.find((c) => /日历/.test(c.value)) ?? period.candidates[0];
    confirmServicePeriod(folder, picked.reviewKey);
    periodValue = picked.value;
  } else {
    throw new Error("服务期限/工期状态：" + period.status);
  }
  say(`- 工期/服务期限：${periodValue}`);
  (report.steps as Record<string, unknown>).facts = {
    ok: true,
    company: profile.get("公司名称"),
    mismatch: "已改用虚构施工总承包贰级企业（模型生成，非真实企业）",
    assets: imported,
    period: periodValue,
    periodStatus: period.status,
  };
} catch (error) {
  fail("facts", error);
  process.exit(1);
}
save();

section("8. 投标模板与商务回填");
try {
  let template = await extractTemplateFromTender(folder, { automatic: true });
  say(`- 抽章：${template.status}${template.status === "invalid" ? "（" + ("message" in template ? template.message : "") + "）" : ""}`);
  if (template.status !== "imported") {
    const stub = join(out, "format-stub.docx");
    await stubFormatDocx(stub);
    const imported = await importTemplateDraft(folder, stub);
    say(`- 无 Word 原件，已导入最小格式占位 DOCX（${imported.id}）`);
    template = { status: "imported", template: imported };
  }
  let filled = 0;
  let pricing: unknown = null;
  if (template.status === "imported") {
    confirmTemplate(folder);
    const prices = rows("施工-投标报价信息").filter(([, price]) => /^[\d,]+$/.test(price));
    for (const [name, price] of prices.slice().reverse())
      savePricingItem(folder, {
        name,
        spec: "",
        unit: "项",
        quantity: "1",
        unitPrice: price.replaceAll(",", ""),
      });
    try {
      pricing = confirmPricing(folder).summary;
      say(`- 报价确认：${JSON.stringify(pricing)}（虚构施工报价，控制价约 2.101 亿）`);
    } catch (error) {
      say(`- 报价确认失败：${error instanceof Error ? error.message : error}`);
    }
    const fill = readBusinessFill(folder);
    filled = fill.stats.filled;
    say(`- 商务字段：已填 ${fill.stats.filled}，待办见 stats`);
  }
  (report.steps as Record<string, unknown>).template = {
    ok: template.status === "imported",
    status: template.status,
    message: "message" in template ? template.message : undefined,
    filled,
    pricing,
  };
} catch (error) {
  fail("template", error);
}
save();

section("9. 写作（真实 glm-5.4）");
const writing: {
  title: string;
  status: string;
  error?: string;
  words?: number;
  gateway?: string;
  model?: string;
  runStatus?: string;
}[] = [];
try {
  const confirmation = readOutlineSelection(folder).confirmation!;
  const aiRoots = new Set(
    confirmation.snapshot.chapters
      .filter((c) => c.contentMode === "ai")
      .map((c) => c.id),
  );
  const leaves = readWritingOutline(folder)
    .filter((n) => n.isLeaf && aiRoots.has(n.rootId))
    .sort((a, b) => (b.scoreIds?.length ?? 0) - (a.scoreIds?.length ?? 0));
  const targets = leaves.slice(0, MAX_WRITE);
  say(`- AI 叶子 ${leaves.length} 节，本次写 ${targets.length} 节（上限 ${MAX_WRITE}）`);
  say(`- 写作网关：${GATEWAY} 模型 ${MODEL.model}`);
  const runner = new SectionModelRunner(config);
  for (const chapter of targets) {
    try {
      const { review } = readSectionWritingPlan(folder, chapter.id);
      if (review.status !== "ready") throw new Error("计划未就绪：" + review.status);
      saveSectionWritingPlan(folder, chapter.id, {
        basisKey: review.basisKey,
        expectedPlanId: null,
        plan: review.suggestion,
      });
      const material = readSectionModelMaterial(folder, chapter.id);
      if (material.status !== "ready") throw new Error("材料未就绪：" + material.status);
      const runId = randomUUID();
      const result = await runner.generate(folder, chapter.id, {
        runId,
        settingsRevision,
        reviewKey: material.reviewKey,
      });
      if (result.status !== "stored") throw new Error("生成未入库：" + result.status);
      if (result.run.status !== "completed")
        throw new Error("生成未完成：" + result.run.status + (result.run.failure ? " " + JSON.stringify(result.run.failure) : ""));
      adoptModelSectionCandidate(folder, chapter.id, {
        candidateId: runId,
        expectedBodyId: null,
      });
      writing.push({
        title: chapter.title,
        status: "adopted",
        gateway: GATEWAY,
        model: result.run.model ?? MODEL.model,
        runStatus: result.run.status,
      });
      say(
        `- 已采用：${chapter.number} ${chapter.title} · ${GATEWAY} ${result.run.model ?? MODEL.model} ${result.run.status}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      writing.push({ title: chapter.title, status: "failed", error: message });
      say(`- 失败：${chapter.number} ${chapter.title} · ${message}`);
    }
    save();
  }
  (report.steps as Record<string, unknown>).writing = {
    ok: writing.some((w) => w.status === "adopted"),
    attempted: writing.length,
    adopted: writing.filter((w) => w.status === "adopted").length,
    items: writing,
  };
} catch (error) {
  fail("writing", error);
}
save();

section("10. 预检与导出");
try {
  const review = previewDraftExport(folder);
  if (review.status !== "ready") throw new Error("预检状态：" + review.status);
  const blockers = finalExportBlockers(review);
  say(`- 预检就绪，章节 ${review.snapshot.chapters.length}，警告 ${review.warnings.length}，定稿阻断 ${blockers.length}`);
  for (const b of blockers.slice(0, 15)) say(`  - ${b}`);
  try {
    await publishDraftExport(folder, review.reviewKey, { mode: "final" });
    say("- 定稿导出：意外成功");
  } catch (error) {
    say(`- 定稿拦截：${error instanceof Error ? error.message : error}`);
  }
  await publishDraftExport(folder, review.reviewKey);
  const page = await readDraftExportPage(folder);
  const book = await verifiedDraftExportPath(folder, page.latest!.id);
  const named = join(exportDir, "五里高新园商办综合体-投标文件草稿.docx");
  copyFileSync(book, named);
  copyFileSync(book, join(out, "full.docx"));
  say(`- 草稿导出：${book}`);
  say(`- 用户副本：${named}`);
  (report.steps as Record<string, unknown>).export = {
    ok: true,
    archive: book,
    userCopy: named,
    warnings: review.warnings.length,
    blockers,
    chapters: review.snapshot.chapters.map((c) => ({
      title: c.title,
      status: c.status,
    })),
    workMode: review.snapshot.workMode,
  };
} catch (error) {
  fail("export", error);
}

report.elapsedSec = (Date.now() - started) / 1000;
report.billingEnd = await billing("结束后");
say(`\n- 全流程耗时：${Number(report.elapsedSec).toFixed(1)} 秒`);
say(`- 项目目录：${folder}`);
say(`- 报告：${join(out, "report.md")}`);
save();
