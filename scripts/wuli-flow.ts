/**
 * 五里高新园施工招标真实主路径：导入 PDF → 解析 → 目录 → 写作 → 商务 → 预检 → 导出。
 * 只有 PDF 时按产品路径重建第八章底稿并回填，不再手写最小占位。
 *
 *   node --max-old-space-size=8192 scripts/wuli-flow.mjs
 */
import { FIGURE_IMAGE_PIXELS } from "@chengtou/contracts";
import { listProjectAssets } from "../apps/desktop/src/main/modules/writing/assets";
import { readAssetFigureSize } from "../apps/desktop/src/main/modules/writing/asset-references";
import { AssetImageRunner } from "../apps/desktop/src/main/modules/writing/asset-image-runner";
import { ImageModelSettingsStore } from "../apps/desktop/src/main/infra/config/image-model-settings";
import {
  finalExportBlockers,
  initialOutlineRequest,
  SINGLE_SCOPE_ID,
  technicalAnalysisKeys,
  type DraftExportReview,
  type TechnicalAnalysisKey,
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
import { confirmAnalysis } from "../apps/desktop/src/main/modules/analysis/analysis-results";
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
import { confirmTemplate } from "../apps/desktop/src/main/modules/template/template-field-edit";
import { extractTemplateFromTender } from "../apps/desktop/src/main/modules/template/template-extract";
import { TextModelSettingsStore } from "../apps/desktop/src/main/infra/config/text-model-settings";
import { configureLibraryPath } from "../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryProfile } from "../apps/desktop/src/main/modules/library/company-profile";
import { addLibraryAssets } from "../apps/desktop/src/main/modules/library/assets";
import { saveLibraryEmployee } from "../apps/desktop/src/main/modules/library/employees";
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
import { readOutlineScoreMappings } from "../apps/desktop/src/main/modules/outline/outline-score-mapping";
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
} from "../apps/desktop/src/main/modules/business/business-fill";
import { buildRuleTables } from "../apps/desktop/src/main/modules/business/business-rule-tables";
import {
  confirmPricing,
  savePricingItem,
} from "../apps/desktop/src/main/modules/business/business-pricing";

const sample = resolve("测试项目/五里高新园商办综合体项目.pdf");
const materials = resolve("测试项目/测试资料");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const out = resolve("test-results/wuli", stamp);

const MAX_SMART_SEGMENTS = 60;
const MAX_WRITE = 24;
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
function fail(step: string, error: unknown) {
  process.exitCode = 1;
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

async function billing(label: string, apiKey = TEXT_KEY) {
  try {
    const headers = { Authorization: `Bearer ${apiKey}` };
    const [sub, usage] = await Promise.all([
      fetch("https://token.ctxjj.com:8443/v1/dashboard/billing/subscription", {
        headers,
      }).then((r) => r.json() as Promise<{ hard_limit_usd?: number }>),
      fetch(
        `https://token.ctxjj.com:8443/v1/dashboard/billing/usage?start_date=2026-11-01&end_date=${new Date().toISOString().slice(0, 10)}`,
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

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function displayName(value: unknown) {
  return textOf(value)
    .replace(/（虚构[^）]*）/gu, "")
    .replace(/\(虚构[^)]*\)/gu, "")
    .trim();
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

report.billingStart = await billing("文本开始前");
report.imageBillingStart = await billing("图像开始前", IMAGE_KEY);
report.gateway = {
  host: GATEWAY,
  textModel: "glm-5.4",
  imageModel: IMAGE_MODEL,
  prior: "本流程实测文本 glm-5.4 目录/写作，图像 seedream 吊装示意",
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
  if (!analysis.ready) throw new Error("解析有缺项，停止测试并核对原文。");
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

  if (!confirmedAt || !analysisRevision)
    throw new Error("解析确认后仍无评分版本");
  const proposal = await suggestInitialOutline(
    folder,
    analysisRevision,
    selected.model,
  );
  report.outline = proposal;
  const request = initialOutlineRequest(
    proposal,
    scopeVersion,
    confirmedAt,
    analysisRevision,
  );

  saveOutlineDraft(folder, request);

  say(
    `- AI 目录：${proposal.chapters.length} 章，排除 ${proposal.excluded.join(" / ") || "无"}`,
  );
  for (const row of proposal.chapters)
    say(
      `  - ${row.chapter.title} · ${row.scores.map((s) => s.name).join(" / ") || "无评分"}`,
    );

  const mappings = readOutlineScoreMappings(folder);
  if (mappings?.items.some((item) => item.status === "unmapped"))
    throw new Error("有未映射评分项");
  const selection = readOutlineSelection(folder);
  if (!selection.review) throw new Error("无法读取选章预览");
  confirmOutlineSelection(folder, selection.review.reviewKey);
  say("- 目录已确认");
  (report.steps as Record<string, unknown>).outline = {
    ok: true,
    source: "ai",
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
const md = readFileSync(join(materials, "施工-公司资料.md"), "utf8");
const value = (name: string) => md.split("| " + name + " | ")[1].split(" |")[0];
const companyName = value("公司名称");
const manager = md.match(/项目经理 (.*?)，(.*?)，(\d+)年/u);
const grade = md.match(/建筑工程施工总承包[壹贰叁特]级/u)?.[0];
const quote = readFileSync(
  join(materials, "施工-投标报价信息.md"),
  "utf8",
).match(/大写：人民币(.*?)）\*\* \| \*\*(\d+)\*\*/u);
if (!manager || !grade || !quote)
  throw new Error("施工样本缺少人员、资质或报价");
const managerName = manager[1],
  bidTotalYuan = Number(quote[2]),
  bidTotalUpper = quote[1];
section("7. 项目事实与资信库");
try {
  const creditCode = displayName(value("统一社会信用代码")),
    legal = displayName(value("法定代表人")),
    address = value("注册地址"),
    contactPerson = null,
    phone = null,
    email = null,
    bank = null,
    bankAccount = null;
  const staff = [
    {
      name: managerName,
      role: "项目经理",
      major: manager[2],
      years: Number(manager[3]),
      gender: "",
      certificates: [] as string[],
    },
  ];
  const projects = [...md.matchAll(/^- (.+?) \/ (.+?) \/ (\d+)万元/gm)].map(
    (m) => ({ name: m[1], client: m[2], amountWan: +m[3] }),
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
  say(`- 资信库公司：${companyName}（${savedProfile.status}，虚构施工样本）`);
  if (savedProfile.status !== "saved") throw new Error("企业入库失败");
  const dir = join(materials, "空白占位图");
  const certs = readdirSync(dir).filter(
    (n) => n.includes("建筑工程施工总承包") && n.endsWith(".png"),
  );
  for (const name of certs)
    if (
      addLibraryAssets(library, {
        kind: "资质证书",
        tags: [],
        paths: [join(dir, name)],
      }).status !== "imported"
    )
      throw new Error("证书图片入库失败");
  const imported = certs.length;
  for (const row of staff) {
    const saved = saveLibraryEmployee(library, {
      name: displayName(row.name) || managerName,
      role: displayName(row.role) || "项目经理",
      major: textOf(row.major).slice(0, 80),
      yearsExperience: row.years,
      certificates: Array.isArray(row.certificates)
        ? row.certificates.map((item) => String(item).slice(0, 80))
        : [],
      bio: "虚构施工投标演示人员",
      photoAssetId: null,
      title: null,
      education: null,
    });
    say(
      `- 人员入库：${textOf(row.role)} ${displayName(row.name)}（${saved.status}${saved.status === "invalid" && "reason" in saved ? " " + saved.reason : ""}）`,
    );
  }
  for (const row of projects) {
    const saved = saveLibraryPerformance(library, {
      projectName: textOf(row.name),
      clientName: textOf(row.client),
      amountWan: row.amountWan,
      completedAt: "",
      role: null,
      description: "虚构房屋建筑施工业绩",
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

  const factNote = { note: "已有虚构施工资料" };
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
      fact("qual", "company", "资质等级", grade + "（虚构）"),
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
  } else {
    throw new Error("服务期限/工期状态：" + period.status);
  }
  say(`- 工期/服务期限：${periodValue}`);
  (report.steps as Record<string, unknown>).facts = {
    ok: true,
    company: companyName,
    mismatch: "对照施工公司资料与资质证书文件名",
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
  const template = await extractTemplateFromTender(folder, { automatic: true });
  say(
    `- 抽章：${template.status}${template.status === "invalid" ? "（" + ("message" in template ? template.message : "") + "）" : ""}`,
  );
  if (template.status !== "imported") {
    throw new Error(
      "施工招标抽章失败：" +
        ("message" in template ? template.message : template.status),
    );
  }
  if (template.reconstructed)
    say(`- 无 Word 格式章，已按第八章重建底稿：${template.notice}`);
  let filled = 0;
  let pricing: unknown = null;
  if (template.status === "imported") {
    confirmTemplate(folder);
    const prices = rows("施工-投标报价信息").filter(([, price]) =>
      /^[\d,]+$/.test(price),
    );
    if (
      prices.reduce(
        (sum, [, price]) => sum + Number(price.replaceAll(",", "")),
        0,
      ) !== bidTotalYuan
    )
      throw new Error("分项合计与样本总价不符");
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
      say(`- 报价确认：${JSON.stringify(pricing)}（虚构施工报价）`);
    } catch (error) {
      say(`- 报价确认失败：${error instanceof Error ? error.message : error}`);
    }
    const resolved = withProject(folder, (db) =>
      resolveBusinessAuthorities(folder, db),
    );
    say(`- 权威回填 ${resolved} 项`);
    const fill = readBusinessFill(folder);
    report.fill = fill.values.map(
      ({ name, status, value, unresolvedReason }) => ({
        name,
        status,
        value,
        unresolvedReason,
      }),
    );
    say(JSON.stringify(fill.stats));
    filled = fill.stats.filled;
    say(`- 商务字段：已填 ${fill.stats.filled} / ${fill.stats.total}`);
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
  const illustrated = targets.find((n) =>
    n.scoreIds?.some((id) =>
      scores?.items.some((s) => s.id === id && s.name.includes("预制构件")),
    ),
  );
  report.leaves = targets;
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
          wantsImage: chapter === illustrated,
          figureMethods: chapter === illustrated ? ["ai_image"] : [],
          figureQuota: chapter === illustrated ? 1 : 0,
          focus:
            review.suggestion.focus +
            (chapter === illustrated
              ? "\n配一张 square 装配式预制构件安装工程示意图，非现场照片，不含文字和标识。"
              : ""),
        },
      });
      const material = readSectionModelMaterial(folder, chapter.id);
      if (material.status !== "ready")
        throw new Error("材料未就绪：" + material.status);
      let runId = randomUUID();
      const generate = () =>
        runner.generate(folder, chapter.id, {
          runId,
          settingsRevision,
          reviewKey: material.reviewKey,
        });
      let result = await generate();
      if (
        result.status === "stored" &&
        result.run.failure?.phase === "output" &&
        result.run.failure.reason === "markup"
      ) {
        say(`- ${chapter.number} 正文格式不合规，保留原计划重试一次`);
        runId = randomUUID();
        result = await generate();
      }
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
      writeFileSync(join(out, chapter.number + ".json"), JSON.stringify(body));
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

section("10. 规则表、预检与导出");
try {
  const tables = buildRuleTables(folder);
  say(`- 编制规则表 ${tables.tables.length} 张`);
  try {
    const asset = listProjectAssets(folder).find((a) => a.kind === "ai_image");
    if (!asset) throw new Error("正文未生成 AI 配图占位");
    const imageConfig = new ImageModelSettingsStore(join(out, "image-config"));
    const imageState = imageConfig.read();
    if (imageState.status !== "empty") throw new Error("测试图像配置应为空");
    const savedImage = imageConfig.save({
      expectedRevision: imageState.revision,
      apiKey: IMAGE_KEY,
      model: {
        model: IMAGE_MODEL,
        baseUrl: GATEWAY,
        timeoutMs: 180000,
        concurrency: 1,
        defaultSize: "square",
      },
    });
    if (savedImage.status !== "saved") throw new Error("图像配置失败");
    const size =
      withProject(folder, (db) => readAssetFigureSize(db, asset.id)) ??
      "square";
    const result = await new AssetImageRunner(imageConfig).regenerate(
      folder,
      asset.id,
      {
        expectedUpdatedAt: asset.updatedAt,
        expectedSize: FIGURE_IMAGE_PIXELS[size],
        runId: randomUUID(),
        settingsRevision: savedImage.settings.revision,
      },
    );
    say("配图结果：" + JSON.stringify(result));
    report.image = result;
    if (result.status !== "stored" || result.run.status !== "completed")
      throw new Error("配图生成失败");
  } catch (error) {
    fail("image", error);
  }

  const readyReview = (
    next: DraftExportReview,
  ): Extract<DraftExportReview, { status: "ready" }> => {
    if (next.status !== "ready") throw new Error("预检状态：" + next.status);
    return next;
  };
  const review = readyReview(previewDraftExport(folder));
  const blockers = finalExportBlockers(review, "construction");
  report.warnings = review.warnings;
  report.requiresPricedXml =
    review.snapshot.business?.requiresPricedXml ?? false;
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

  const fullCopy = join(out, "五里高新园商办综合体-虚拟合册草稿.docx");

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
    total: review.snapshot.chapters.filter((c) => c.status !== "container")
      .length,
    hasDrawing:
      xml.includes("<w:drawing") &&
      Object.keys(zip.files).some((name) => name.startsWith("word/media/")),
    finalOk,
    blockers,
  };
  say(
    `- 自检：可打开=${inspect.openable}，已写 ${inspect.written}/${inspect.total} 章，公司名 ${inspect.companyHits} 处，项目经理 ${inspect.managerHits} 处，报价 ${inspect.priceHits} 处，待核标记 ${inspect.pendingHits}，定稿=${inspect.finalOk}`,
  );
  if (
    !inspect.hasDrawing ||
    inspect.written !== inspect.total ||
    !inspect.companyHits ||
    !inspect.priceHits
  )
    process.exitCode = 1;
  if (!inspect.companyHits)
    say("- 自检问题：合册正文未出现公司名称，资信未写入导出件");
  if (!inspect.priceHits) say("- 自检问题：合册正文未出现投标总价数字");
  if (inspect.written < inspect.total)
    say(`- 自检问题：仍有 ${inspect.total - inspect.written} 章未采用正文`);
  (report.steps as Record<string, unknown>).export = {
    ok:
      inspect.openable &&
      inspect.written === inspect.total &&
      inspect.hasDrawing,
    archive: book,
    userCopy: fullCopy,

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
report.billingEnd = await billing("文本结束后");
report.imageBillingEnd = await billing("图像结束后", IMAGE_KEY);
say(`\n- 全流程耗时：${Number(report.elapsedSec).toFixed(1)} 秒`);
say(`- 项目目录：${folder}`);
say(`- 报告：${join(out, "report.md")}`);
save();
