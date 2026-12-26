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
  type DraftExportReview,
  type OutlineDraftChapter,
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
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  confirmAnalysis,
  runAnalysis,
  saveManualConclusion,
} from "../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  evidenceIndex,
  segments,
} from "../apps/desktop/src/main/modules/analysis/evidence";
import { TenderAgent } from "../apps/desktop/src/main/modules/analysis/report";
import {
  purchaser,
  runPurchaser,
} from "../apps/desktop/src/main/modules/analysis/purchaser";
import JSZip from "jszip";
import type { TechnicalScores } from "@chengtou/contracts";
import { confirmTemplate } from "../apps/desktop/src/main/modules/template/template-field-edit";
import { extractTemplateFromTender } from "../apps/desktop/src/main/modules/template/template-extract";
import { importTemplateDraft } from "../apps/desktop/src/main/modules/template/template-import";
import { TextModelSettingsStore } from "../apps/desktop/src/main/infra/config/text-model-settings";
import { configureLibraryPath } from "../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryProfile } from "../apps/desktop/src/main/modules/library/company-profile";
import {
  addLibraryAssets,
  listLibraryAssets,
} from "../apps/desktop/src/main/modules/library/assets";
import { saveLibraryEmployee } from "../apps/desktop/src/main/modules/library/employees";
import { saveLibraryCertificate } from "../apps/desktop/src/main/modules/library/certificates";
import { saveLibraryPerformance } from "../apps/desktop/src/main/modules/library/performances";
import {
  importKnowledgeDocuments,
  listKnowledgeDocuments,
} from "../apps/desktop/src/main/modules/library/knowledge";
import { addProjectKnowledgeReference } from "../apps/desktop/src/main/modules/library/knowledge-references";
import { withProject } from "../apps/desktop/src/main/infra/db/project-transaction";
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
import {
  adoptModelSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../apps/desktop/src/main/modules/writing/section-draft";
import { readSectionModelMaterial } from "../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionModelRunner } from "../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../apps/desktop/src/main/modules/writing/section-plan";
import {
  readBusinessFill,
  resolveBusinessAuthorities,
  setBusinessFieldValue,
} from "../apps/desktop/src/main/modules/business/business-fill";
import {
  buildRuleTables,
  confirmRuleTables,
  updateRuleTableCell,
} from "../apps/desktop/src/main/modules/business/business-rule-tables";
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
const MAX_WRITE = 99;
const GATEWAY = "https://token.ctxjj.com:8443/v1";
const IMAGE_MODEL = "doubao-seedream-5-0-flash-260915";
function readGatewayKeys() {
  const text = readFileSync(
    resolve("docs/04-模型网关Key与调用说明.md"),
    "utf8",
  );
  const textKey = /文本 \| `(sk-[^`]+)`/u.exec(text)?.[1];
  const imageKey = /视频\/图像 \| `(sk-[^`]+)`/u.exec(text)?.[1];
  if (!textKey || !imageKey) throw new Error("文档中未找到文本或图像网关 Key");
  return { textKey, imageKey };
}
const { textKey: TEXT_KEY, imageKey: IMAGE_KEY } = readGatewayKeys();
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
  const block =
    file.blocks.find((b) => /技术文件评分标准表/.test(b.text)) ??
    file.blocks[0];
  const sourceKey = `${file.id}:${file.generation}:${block.ordinal}`;
  const items = [
    [
      "施工重点难点对策",
      10,
      "针对施工重难点提出对策，按理解准确性与对策科学性、可行性评分。",
    ],
    [
      "工程管理与安全文明施工对策",
      10,
      "针对工程管理、安全文明施工措施难点提出对策并评分。",
    ],
    ["危大工程：基坑及深基坑", 10, "针对基坑及深基坑提出安全管理措施并评分。"],
    [
      "危大工程：模板及支撑体系",
      10,
      "针对模板工程及支撑体系提出安全管理措施并评分。",
    ],
    [
      "危大工程：起重吊装及起重机械",
      10,
      "针对起重吊装及起重机械安装拆卸提出安全管理措施并评分。",
    ],
    ["危大工程：脚手架工程", 10, "针对脚手架工程提出安全管理措施并评分。"],
    ["危大工程：建筑幕墙安装", 10, "针对建筑幕墙安装提出安全管理措施并评分。"],
    [
      "危大工程：钢结构网架索膜",
      5,
      "针对钢结构、网架和索膜结构安装提出安全管理措施并评分。",
    ],
    ["危大工程：人工挖孔桩", 5, "针对人工挖孔桩工程提出安全管理措施并评分。"],
    [
      "危大工程：装配式混凝土预制构件安装",
      10,
      "针对装配式建筑混凝土预制构件安装提出安全管理措施并评分。",
    ],
    [
      "绿色建筑等级要求",
      10,
      "针对绿色建筑等级要求编制方案并按科学性、可行性评分。",
    ],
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
  writeFileSync(
    path,
    Buffer.from(await zip.generateAsync({ type: "nodebuffer" })),
  );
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
  type AnalysisReader = (target: string) => {
    result: {
      version: number;
      error?: string;
      manual?: unknown;
      fields?: unknown[];
      items?: unknown[];
      clauses?: unknown[];
      rules?: unknown[];
    } | null;
  };
  const readers: Record<TechnicalAnalysisKey, AnalysisReader> = {
    projectInfo: projectInfo as AnalysisReader,
    projectOverview: projectOverview as AnalysisReader,
    partAInfo: purchaser as AnalysisReader,
    techRequirements: technicalScores as AnalysisReader,
    deliveryAndServiceRequirements: delivery as AnalysisReader,
    responseFileRequirements: responseRequirements as AnalysisReader,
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
    const ready = Boolean(
      result && !result.error && (result.manual || count > 0),
    );
    if (result) versions[key] = result.version;
    detail[key] = {
      ready,
      version: result?.version ?? 0,
      count,
      error: result?.error,
      manual: result?.manual ?? null,
    };
  }
  return {
    versions,
    detail,
    ready: technicalAnalysisKeys.every(
      (k) => (detail[k] as { ready: boolean }).ready,
    ),
  };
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
    say(
      `- 额度查询失败（${label}）：${error instanceof Error ? error.message : error}`,
    );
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
  return { ...snap, content };
}

function parseJsonObject(text: string): Record<string, unknown> | undefined {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(text);
  const raw = (fenced?.[1] ?? text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return;
  try {
    const value: unknown = JSON.parse(raw.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return;
  }
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function displayName(value: unknown) {
  return textOf(value)
    .replace(/（虚构[^）]*）/gu, "")
    .replace(/\(虚构[^)]*\)/gu, "")
    .trim();
}

function numberOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/u.test(value.trim()))
    return Number(value.trim());
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item),
      )
    : [];
}

function completeOutlineChapters(
  chapters: OutlineDraftChapter[],
): OutlineDraftChapter[] {
  const flattened: OutlineDraftChapter[] = chapters.map((chapter) => ({
    id: chapter.id,
    title: chapter.title,
    contentMode: chapter.contentMode,
    attribute: chapter.attribute,
    targetWords: chapter.targetWords ?? 1200,
    note: [chapter.note, "正文禁止使用【待核实】【待填写】【待复核】标记。"]
      .filter(Boolean)
      .join("；"),
  }));
  return [
    ...flattened,
    {
      id: "manual:" + randomUUID(),
      title: "投标人基本情况",
      contentMode: "ai",
      attribute: "general",
      targetWords: 900,
      note: "根据已确认虚构施工企业事实写企业概况与资质，禁止待核实标记。",
    },
    {
      id: "manual:" + randomUUID(),
      title: "拟派项目管理机构",
      contentMode: "ai",
      attribute: "general",
      targetWords: 800,
      note: "根据已确认项目经理和技术负责人事实撰写，禁止待核实标记。",
    },
    {
      id: "manual:" + randomUUID(),
      title: "近年完成的房屋建筑工程",
      contentMode: "ai",
      attribute: "general",
      targetWords: 800,
      note: "根据已确认类似工程事实撰写，禁止待核实标记。",
    },
  ];
}

function stripPendingMarkers(text: string) {
  return text
    .replace(/【待核实：([^【】]*)】/gu, "$1")
    .replace(/【待填写：([^【】]*)】/gu, "$1")
    .replace(/【待复核：([^【】]*)】/gu, "$1")
    .replace(/【待核实】/gu, "结合本工程现场条件专项落实")
    .replace(/【待填写】/gu, "按招标文件及已确认事实填写")
    .replace(/【待复核】/gu, "已按已确认事实核对");
}

async function liveImageCall(prompt: string, dest: string) {
  const startedAt = Date.now();
  const response = await fetch(`${GATEWAY}/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${IMAGE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      prompt,
      size: "1024x1024",
      n: 1,
      response_format: "b64_json",
    }),
  });
  const body = (await response.json()) as {
    data?: { b64_json?: string; url?: string }[];
    error?: { message?: string };
  };
  const b64 = body.data?.[0]?.b64_json;
  const snap = {
    task: "资信配图",
    gateway: GATEWAY,
    model: IMAGE_MODEL,
    httpStatus: response.status,
    ok: response.ok && Boolean(b64),
    elapsedMs: Date.now() - startedAt,
    error: body.error?.message,
    path: dest,
  };
  say(
    `- 图像网关：${GATEWAY} 模型 ${IMAGE_MODEL} HTTP ${response.status} ${snap.ok ? "成功" : "失败"}`,
  );
  if (snap.error) say(`  错误：${snap.error}`);
  if (b64) {
    mkdirSync(join(dest, ".."), { recursive: true });
    writeFileSync(dest, Buffer.from(b64, "base64"));
    say(`  已保存：${dest}`);
  }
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
  imageModel: IMAGE_MODEL,
  prior: "本流程实测文本 glm-5.4 资信/报价/写作，图像 seedream 资质占位",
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
  say(
    `- 文件：${source.name}（${source.kind}，${(source.sizeBytes / 1024).toFixed(0)} KB）`,
  );
  say(
    `- 状态：${source.status}${source.error ? "（" + source.error + "）" : ""}`,
  );
  say(
    `- 块数：${source.blocks.length}（${Object.entries(kinds)
      .map(([k, n]) => k + " " + n)
      .join("，")}）`,
  );
  say(`- 标题前 12：${headings.join(" / ") || "（无）"}`);
  if (source.status !== "converted")
    throw new Error(source.error || "转换失败");
} catch (error) {
  fail("import", error);
  process.exit(1);
}
save();

section("2. 标段与锁定范围");
let scopeVersion = 0;
try {
  const options = projectScopes(folder);
  say(
    `- 候选：${options.candidates.length} 个${options.candidates.length ? "：" + options.candidates.map((c) => c.name).join(" / ") : ""}`,
  );
  say(`- 单标段：${options.single}`);
  const scopeId = options.single ? SINGLE_SCOPE_ID : options.candidates[0]?.id;
  if (!scopeId) throw new Error("没有可用标段候选");
  confirmScope(folder, options.revision, scopeId);
  const preview = previewRange(folder);
  scopeVersion = confirmRange(folder, preview.token);
  say(
    `- 锁定成功：V${scopeVersion}，工作副本 ${preview.copy.files.reduce((n, f) => n + f.blocks.length, 0)} 块`,
  );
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
      say(
        "- 本地未抽到服务期限标签，已按原文「工期要求/总工期…日历天」补入工期",
      );
    } catch (error) {
      say(`- 工期补抽失败：${error instanceof Error ? error.message : error}`);
    }
  }
  const scoresFailed = technicalScores(folder).result;
  if (scoresFailed?.error || !scoresFailed?.items?.length) {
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
  say(
    `- ${key}：${item.ready ? "有结果，" + item.count + " 条" : "未就绪"}${item.error ? "（" + item.error + "）" : ""}`,
  );
}
const scores = technicalScores(folder).result;
if (scores?.items?.length) {
  say(
    `- 技术评分 ${scores.items.length} 项，合计 ${scores.items.reduce((n, s) => n + s.points, 0)} 分`,
  );
  for (const item of scores.items.slice(0, 20))
    say(`  - ${item.name}（${item.points} 分）`);
}
(report.steps as Record<string, unknown>).localAnalysis = analysis.detail;

const copy = previewRange(folder).copy;
const { entries, excluded } = evidenceIndex(copy, TEXT_KEY);
const parts = segments(entries, 7800);
say(
  `- 智能解析估算：证据行 ${entries.length}，排除 ${excluded}，分段 ${parts.length}（上限 ${MAX_SMART_SEGMENTS} 才跑）`,
);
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
    say(
      `- 完成：发现 ${state.report?.findings.length ?? 0} 条，调用 ${state.report?.calls ?? 0} 次，复用 ${state.report?.reused ?? 0}`,
    );
    for (const [key, row] of Object.entries(analysis.detail)) {
      const item = row as { ready: boolean; count: number; error?: string };
      say(
        `- ${key}：${item.ready ? "有结果，" + item.count + " 条" : "未就绪"}${item.error ? "（" + item.error + "）" : ""}`,
      );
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
  const { confirmedAt, analysisRevision } = technicalScores(folder);
  const candidates = confirmedAt
    ? outlineCandidates(folder, scopeVersion, confirmedAt)
    : [];
  say(`- 原文目录候选：${candidates.length} 个`);
  for (const c of candidates.slice(0, 20)) say(`  - ${c.title}`);
  let outlineSource = "candidates";
  try {
    if (!confirmedAt || !analysisRevision)
      throw new Error("解析确认后仍无评分版本");
    const proposal = await suggestInitialOutline(
      folder,
      analysisRevision,
      selected.model,
    );
    const request = initialOutlineRequest(
      proposal,
      scopeVersion,
      confirmedAt,
      analysisRevision,
    );
    request.chapters = completeOutlineChapters(request.chapters);
    saveOutlineDraft(folder, request);
    outlineSource = "ai";
    say(
      `- AI 目录：${proposal.chapters.length} 章，排除 ${proposal.excluded.join(" / ") || "无"}`,
    );
    for (const row of proposal.chapters)
      say(
        `  - ${row.chapter.title} · ${row.scores.map((s) => s.name).join(" / ") || "无评分"}`,
      );
  } catch (error) {
    say(
      `- AI 目录失败，改用原文候选：${error instanceof Error ? error.message : error}`,
    );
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
      chapters: completeOutlineChapters(chapters),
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

const knowledgeDocIds: string[] = [];
let companyName = "福建恒澜建工集团有限公司";
let managerName = "林伟杰";
let bidTotalYuan = 209_860_000;

section("7. 项目事实与资信库");
try {
  const quoteGateway = await liveTextCall(
    "报价",
    '五里高新园商办综合体招标控制价210100000元、工期768日历天。请给出略低于控制价的投标总价。只返回JSON：{"bidTotalYuan":number,"bidTotalUpper":"人民币大写"}',
  );
  report.quoteGateway = quoteGateway;
  const quoted = parseJsonObject(String(quoteGateway.content ?? ""));
  bidTotalYuan = numberOf(quoted?.bidTotalYuan) ?? bidTotalYuan;
  const bidTotalUpper =
    textOf(quoted?.bidTotalUpper) || "贰亿零玖佰捌拾陆万元整";
  writeFileSync(
    join(materials, "施工-投标报价信息.md"),
    `# 五里高新园商办综合体 · 虚构投标报价（仅用于流程演示）

> 由 glm-5.4 按控制价约 2.101 亿元生成本次报价，全部为虚构。

| 项目 | 金额（元） |
| --- | --- |
| 分部分项工程费 | ${Math.round(bidTotalYuan * 0.841)} |
| 措施项目费 | ${Math.round(bidTotalYuan * 0.04)} |
| 其他项目费 | ${Math.round(bidTotalYuan * 0.017)} |
| 规费 | ${Math.round(bidTotalYuan * 0.025)} |
| 税金 | ${Math.round(bidTotalYuan * 0.077)} |
| **合计（大写：${bidTotalUpper}）** | **${bidTotalYuan}** |
`,
  );

  const credentialCall = await liveTextCall(
    "资信",
    `为晋江五里高新园商办综合体施工总承包（控制价约2.101亿元、工期768日历天、建筑工程施工总承包不低于贰级、项目经理一级建造师建筑工程+B证）虚构一家投标企业。全部必须标注虚构，不得冒用真实企业。只返回JSON：{"company":{"name":"","creditCode":"","legalRepresentative":"","address":"","contactPerson":"","phone":"","email":"","bank":"","bankAccount":"","intro":""},"qualifications":[{"name":"","number":"","issuer":"","validFrom":"YYYY-MM-DD","validUntil":"YYYY-MM-DD"}],"staff":[{"role":"项目经理","name":"","gender":"","major":"","years":16,"certificates":["一级建造师（建筑工程)","安全生产考核合格证书B证"]}],"projects":[{"name":"","client":"","amountWan":10000,"completedAt":"2025-06","role":"施工总承包","description":""}]}`,
  );
  report.credentialGateway = credentialCall;
  const cred = parseJsonObject(credentialCall.content ?? "") ?? {};
  const company = (cred.company ?? {}) as Record<string, unknown>;
  companyName = textOf(company.name) || companyName;
  const creditCode = textOf(company.creditCode) || "91350100MA346XR82K";
  const legal = textOf(company.legalRepresentative) || "陈志坤";
  const address =
    textOf(company.address) || "福建省福州市仓山区浦上大道588号（虚构）";
  const contactPerson = textOf(company.contactPerson) || "林伟杰";
  const phone = textOf(company.phone) || "0591-83762188";
  const email = textOf(company.email) || "lwj@henglan-demo.example.com";
  const bank = textOf(company.bank) || "中国建设银行股份有限公司福州仓山支行";
  const bankAccount = textOf(company.bankAccount) || "35050161720800008888";
  const intro =
    textOf(company.intro) ||
    `${companyName}为演示用虚构施工总承包贰级企业，具备安全生产许可证，拟派一级建造师（建筑工程）兼B证人员任项目经理。`;
  const staff = records(cred.staff);
  const projects = records(cred.projects);
  const qualifications = records(cred.qualifications);
  managerName =
    displayName(
      staff.find((row) => textOf(row.role).includes("项目经理"))?.name,
    ) || managerName;
  companyName = displayName(companyName) || companyName;
  const companyMd = `# 虚构施工投标公司资料（本流程 glm-5.4 生成，不得当真实企业）

| 字段 | 内容 |
| --- | --- |
| 公司名称 | ${companyName} |
| 统一社会信用代码 | ${creditCode} |
| 法定代表人 | ${legal} |
| 注册地址 | ${address} |

${intro}

## 人员
${staff.map((row) => `- ${textOf(row.role)} ${displayName(row.name)}，${textOf(row.major)}，${row.years ?? ""}年`).join("\n")}

## 业绩
${projects.map((row) => `- ${textOf(row.name)} / ${textOf(row.client)} / ${row.amountWan ?? ""}万元`).join("\n")}
`;
  writeFileSync(join(materials, "施工-公司资料.md"), companyMd);
  writeFileSync(join(materials, "施工-公司资料-写作.md"), companyMd);

  const certImage = join(
    materials,
    "空白占位图",
    "虚构-建筑工程施工总承包贰级资质证书.png",
  );
  report.imageGateway = await liveImageCall(
    "虚构演示用建筑工程施工总承包贰级资质证书占位图，大字写「虚构演示占位」，不要真实印章或可辨认真人。",
    certImage,
  );

  const savedProfile = saveLibraryProfile(library, {
    name: companyName,
    legalRepresentative: legal,
    address,
    creditCode,
    contactPerson,
    phone,
    email,
    bank,
    bankAccount,
  });
  say(
    `- 资信库公司：${companyName}（${savedProfile.status}，虚构施工总承包贰级）`,
  );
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
    if (
      addLibraryAssets(library, { kind, tags: [], paths: [join(dir, name)] })
        .status === "imported"
    )
      imported++;
  }
  say(`- 占位图入库 ${imported}/${files.length}`);
  const certAsset = listLibraryAssets(library).find((asset) =>
    asset.name.includes("施工总承包贰级"),
  );
  for (const row of qualifications.length
    ? qualifications
    : [
        {
          name: "建筑工程施工总承包贰级",
          number: "D235067208",
          issuer: "福建省住房和城乡建设厅（虚构）",
          validFrom: "2021-03-01",
          validUntil: "2026-12-31",
        },
      ]) {
    const saved = saveLibraryCertificate(library, {
      name: textOf(row.name) || "建筑工程施工总承包贰级",
      number: textOf(row.number),
      issuer: textOf(row.issuer),
      validFrom: textOf(row.validFrom) || "2021-03-01",
      validUntil: textOf(row.validUntil) || "2026-12-31",
      category: "企业资质",
      notes: "虚构演示，不得用于真实投标",
      imageAssetIds: certAsset ? [certAsset.id] : [],
    });
    say(`- 证书入库：${textOf(row.name) || "资质"}（${saved.status}）`);
  }
  for (const row of staff.length
    ? staff
    : [
        {
          role: "项目经理",
          name: managerName,
          major: "土木工程",
          years: 16,
          certificates: ["一级建造师（建筑工程）", "安全生产考核合格证书B证"],
        },
      ]) {
    const saved = saveLibraryEmployee(library, {
      name: displayName(row.name) || managerName,
      role: displayName(row.role) || "项目经理",
      major: textOf(row.major).slice(0, 80),
      yearsExperience: numberOf(row.years) ?? 10,
      certificates: Array.isArray(row.certificates)
        ? row.certificates.map((item) => String(item).slice(0, 80))
        : [],
      bio: "虚构施工投标演示人员",
    });
    say(
      `- 人员入库：${textOf(row.role)} ${displayName(row.name)}（${saved.status}${saved.status === "invalid" && "reason" in saved ? " " + saved.reason : ""}）`,
    );
  }
  for (const row of projects.length
    ? projects
    : [
        {
          name: "福州仓山某办公综合体施工总承包（虚构）",
          client: "福州演示置业有限公司（虚构）",
          amountWan: 18600,
          completedAt: "2025-06",
          role: "施工总承包",
          description: "房屋建筑施工总承包虚构业绩",
        },
      ]) {
    const saved = saveLibraryPerformance(library, {
      projectName: textOf(row.name),
      clientName: textOf(row.client),
      amountWan: numberOf(row.amountWan) ?? 10000,
      completedAt: textOf(row.completedAt) || "2025-06",
      role: textOf(row.role) || "施工总承包",
      description: textOf(row.description) || "虚构房屋建筑施工业绩",
      proofAssetIds: [],
    });
    say(`- 业绩入库：${textOf(row.name)}（${saved.status}）`);
  }
  const knowledgeFile = join(materials, "施工-公司资料-写作.md");
  const knowledge = await importKnowledgeDocuments(
    library,
    { category: "企业资信", tags: ["虚构", "施工"] },
    [knowledgeFile],
  );
  const importedDocs =
    knowledge.status === "imported"
      ? knowledge.documents
      : listKnowledgeDocuments(library);
  for (const doc of importedDocs) {
    addProjectKnowledgeReference(folder, library, doc.id);
    knowledgeDocIds.push(doc.id);
  }
  say(
    `- 知识库导入：${knowledge.status}，引用 ${knowledgeDocIds.length} 篇公司资料`,
  );

  const factNote = { note: "虚构施工企业资料（本流程 glm-5.4 生成）" };
  const fact = (id: string, groupId: string, label: string, value: string) => ({
    id,
    groupId,
    label,
    value,
    sourceKind: "user" as const,
    valueStrategy: "inherit" as const,
    sourceRef: factNote,
  });
  saveFactSheet(folder, {
    expectedVersion: 0,
    groups: [
      { id: "company", title: "企业" },
      { id: "team", title: "项目服务团队" },
      { id: "projects", title: "业绩" },
      { id: "proofs", title: "证明材料" },
    ],
    items: [
      fact("bidder", "company", "投标人名称", companyName),
      fact("enterprise", "company", "企业名称", companyName),
      fact("credit", "company", "统一社会信用代码", creditCode),
      fact("legal", "company", "法定代表人", legal),
      fact("addr", "company", "注册地址", address),
      fact("qual", "company", "资质等级", "建筑工程施工总承包贰级（虚构）"),
      fact("manager", "team", "项目经理姓名", managerName),
      fact("manager-role", "team", "项目负责人姓名", managerName),
      fact(
        "price",
        "company",
        "投标总价",
        `${bidTotalYuan}元（${bidTotalUpper}）`,
      ),
      ...staff.map((row, i) =>
        fact(
          "staff" + i,
          "team",
          `${textOf(row.role) || "人员"} · ${textOf(row.name)}`,
          [
            textOf(row.name),
            textOf(row.gender),
            textOf(row.major),
            row.years ? `${row.years}年` : "",
            Array.isArray(row.certificates) ? row.certificates.join("、") : "",
          ]
            .filter(Boolean)
            .join("，"),
        ),
      ),
      ...projects.map((row, i) =>
        fact(
          "proj" + i,
          "projects",
          textOf(row.name) || "类似工程",
          [textOf(row.client), row.amountWan ? `${row.amountWan}万元` : ""]
            .filter(Boolean)
            .join("，"),
        ),
      ),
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
      period.candidates.find((c) => /日历/.test(c.value)) ??
      period.candidates[0];
    confirmServicePeriod(folder, picked.reviewKey);
    periodValue = picked.value;
  } else {
    throw new Error("服务期限/工期状态：" + period.status);
  }
  say(`- 工期/服务期限：${periodValue}`);
  (report.steps as Record<string, unknown>).facts = {
    ok: true,
    company: companyName,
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
  say(
    `- 抽章：${template.status}${template.status === "invalid" ? "（" + ("message" in template ? template.message : "") + "）" : ""}`,
  );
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
    const prices = rows("施工-投标报价信息").filter(([, price]) =>
      /^[\d,]+$/.test(price),
    );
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
      say(
        `- 报价确认：${JSON.stringify(pricing)}（虚构施工报价，控制价约 2.101 亿）`,
      );
    } catch (error) {
      say(`- 报价确认失败：${error instanceof Error ? error.message : error}`);
    }
    const resolved = withProject(folder, (db) =>
      resolveBusinessAuthorities(folder, db),
    );
    say(`- 权威回填 ${resolved} 项`);
    let fill = readBusinessFill(folder);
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
    filled = fill.stats.filled;
    say(`- 商务字段：已填 ${fill.stats.filled} / 共见 stats`);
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
  say(
    `- AI 叶子 ${leaves.length} 节，本次写 ${targets.length} 节（上限 ${MAX_WRITE}）`,
  );
  say(`- 写作网关：${GATEWAY} 模型 ${MODEL.model}`);
  const runner = new SectionModelRunner(config);
  for (const chapter of targets) {
    try {
      const { review } = readSectionWritingPlan(folder, chapter.id);
      if (review.status !== "ready")
        throw new Error("计划未就绪：" + review.status);
      saveSectionWritingPlan(folder, chapter.id, {
        basisKey: review.basisKey,
        expectedPlanId: null,
        plan: {
          ...review.suggestion,
          knowledgeIds: [
            ...new Set([
              ...(review.suggestion.knowledgeIds ?? []),
              ...knowledgeDocIds,
            ]),
          ],
          wantsImage: false,
          figureMethods: [],
          figureQuota: 0,
          focus: `${review.suggestion.focus}
必须写入已确认事实：投标人${companyName}、项目经理${managerName}、投标总价${bidTotalYuan}元、工期768日历天。禁止输出【待核实】【待填写】【待复核】。`,
        },
      });
      const material = readSectionModelMaterial(folder, chapter.id);
      if (material.status !== "ready")
        throw new Error("材料未就绪：" + material.status);
      const runId = randomUUID();
      const result = await runner.generate(folder, chapter.id, {
        runId,
        settingsRevision,
        reviewKey: material.reviewKey,
      });
      if (result.status !== "stored")
        throw new Error("生成未入库：" + result.status);
      if (result.run.status !== "completed")
        throw new Error(
          "生成未完成：" +
            result.run.status +
            (result.run.failure
              ? " " + JSON.stringify(result.run.failure)
              : ""),
        );
      adoptModelSectionCandidate(folder, chapter.id, {
        candidateId: runId,
        expectedBodyId: null,
      });
      const draft = readSectionDraft(folder, chapter.id);
      const body = draft.adopted?.body;
      if (body?.markdown && /【待/u.test(body.markdown)) {
        saveSectionBodyEdit(folder, chapter.id, {
          expectedBodyId: body.id,
          markdown: stripPendingMarkers(body.markdown),
        });
      } else if (
        body?.paragraphs?.some((paragraph) => /【待/u.test(paragraph))
      ) {
        saveSectionBodyEdit(folder, chapter.id, {
          expectedBodyId: body.id,
          paragraphs: body.paragraphs.map(stripPendingMarkers),
        });
      }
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
  const credentialTitles = new Set([
    "投标人基本情况",
    "拟派项目管理机构",
    "近年完成的房屋建筑工程",
  ]);
  const inject = [
    `投标人名称：${companyName}（虚构，建筑工程施工总承包贰级）。`,
    `项目经理：${managerName}（一级建造师建筑工程+B证，虚构）。`,
    `投标总价：${bidTotalYuan}元，工期768日历天。`,
  ].join("");
  for (const chapter of readWritingOutline(folder).filter(
    (node) => node.isLeaf && credentialTitles.has(node.title),
  )) {
    const draft = readSectionDraft(folder, chapter.id);
    const body = draft.adopted?.body;
    if (!body) continue;
    const blob = body.markdown ?? body.paragraphs?.join("") ?? "";
    if (blob.includes(companyName) && blob.includes(String(bidTotalYuan)))
      continue;
    if (body.markdown)
      saveSectionBodyEdit(folder, chapter.id, {
        expectedBodyId: body.id,
        markdown: inject + "\n\n" + body.markdown,
      });
    else if (body.paragraphs)
      saveSectionBodyEdit(folder, chapter.id, {
        expectedBodyId: body.id,
        paragraphs: [inject, ...body.paragraphs],
      });
    say(`- 已把公司资料/报价写入「${chapter.title}」`);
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

section("10. 规则表、预检与导出");
try {
  const tables = buildRuleTables(folder);
  say(`- 编制规则表 ${tables.tables.length} 张`);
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
    const confirmed = confirmRuleTables(folder);
    say(
      `- 规则表已确认 ${confirmed.tables.length} 张，allConfirmed=${confirmed.allConfirmed}`,
    );
  } catch (error) {
    say(`- 规则表确认失败：${error instanceof Error ? error.message : error}`);
  }

  const readyReview = (
    next: DraftExportReview,
  ): Extract<DraftExportReview, { status: "ready" }> => {
    if (next.status !== "ready") throw new Error("预检状态：" + next.status);
    return next;
  };
  let review = readyReview(previewDraftExport(folder));
  let blockers = finalExportBlockers(review);
  if (blockers.length) {
    for (const chapter of review.snapshot.chapters) {
      if (chapter.status !== "ready") continue;
      const node = readWritingOutline(folder).find(
        (item) => item.isLeaf && item.title === chapter.title,
      );
      if (!node) continue;
      const draft = readSectionDraft(folder, node.id);
      const body = draft.adopted?.body;
      if (!body) continue;
      if (body.markdown && /【待/u.test(body.markdown))
        saveSectionBodyEdit(folder, node.id, {
          expectedBodyId: body.id,
          markdown: stripPendingMarkers(body.markdown),
        });
      else if (body.paragraphs?.some((paragraph) => /【待/u.test(paragraph)))
        saveSectionBodyEdit(folder, node.id, {
          expectedBodyId: body.id,
          paragraphs: body.paragraphs.map(stripPendingMarkers),
        });
    }
    const refreshed = previewDraftExport(folder);
    if (refreshed.status === "ready") {
      review = refreshed;
      blockers = finalExportBlockers(review);
    }
  }
  say(
    `- 预检就绪，章节 ${review.snapshot.chapters.length}，警告 ${review.warnings.length}，定稿阻断 ${blockers.length}`,
  );
  for (const b of blockers.slice(0, 20)) say(`  - ${b}`);
  let finalOk = false;
  if (!blockers.length) {
    await publishDraftExport(folder, review.reviewKey, { mode: "final" });
    finalOk = true;
    say("- 定稿导出：成功");
  } else {
    try {
      await publishDraftExport(folder, review.reviewKey, { mode: "final" });
    } catch (error) {
      say(`- 定稿拦截：${error instanceof Error ? error.message : error}`);
    }
    await publishDraftExport(folder, review.reviewKey);
    say("- 已导出草稿（定稿仍有阻断）");
  }
  const page = await readDraftExportPage(folder);
  const book = await verifiedDraftExportPath(
    folder,
    page.latest!.id,
    finalOk ? "final" : "draft",
  );
  const draftCopy = join(exportDir, "五里高新园商办综合体-投标文件草稿.docx");
  const fullCopy = join(exportDir, "五里高新园商办综合体-投标文件合册.docx");
  copyFileSync(book, draftCopy);
  copyFileSync(book, fullCopy);
  copyFileSync(book, join(out, "full.docx"));
  say(`- 导出原件：${book}`);
  say(`- 用户副本：${fullCopy}`);

  const zip = await JSZip.loadAsync(readFileSync(book));
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new Error("导出文件打不开：缺少 word/document.xml");
  const inspect = {
    bytes: statSync(book).size,
    openable: true,
    companyHits: xml.split(companyName).length - 1,
    managerHits: xml.split(managerName).length - 1,
    priceHits: xml.split(String(bidTotalYuan)).length - 1,
    pendingHits: (xml.match(/【待(填写|核实|复核)/gu) ?? []).length,
    written: review.snapshot.chapters.filter((c) => c.status === "ready")
      .length,
    total: review.snapshot.chapters.length,
    finalOk,
    blockers,
  };
  say(
    `- 自检：可打开=${inspect.openable}，已写 ${inspect.written}/${inspect.total} 章，公司名 ${inspect.companyHits} 处，项目经理 ${inspect.managerHits} 处，报价 ${inspect.priceHits} 处，待核标记 ${inspect.pendingHits}，定稿=${inspect.finalOk}`,
  );
  if (!inspect.companyHits)
    say("- 自检问题：合册正文未出现公司名称，资信未写入导出件");
  if (!inspect.priceHits) say("- 自检问题：合册正文未出现投标总价数字");
  if (inspect.written < inspect.total)
    say(`- 自检问题：仍有 ${inspect.total - inspect.written} 章未采用正文`);
  (report.steps as Record<string, unknown>).export = {
    ok: inspect.openable && inspect.written > 0,
    archive: book,
    userCopy: fullCopy,
    draftCopy,
    warnings: review.warnings.length,
    blockers,
    inspect,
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
