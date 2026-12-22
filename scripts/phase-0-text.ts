import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildTechnicalDraftDocx } from "../apps/desktop/src/main/modules/export/draft-docx";
import {
  completeText,
  textOutputLimit,
  type TextModel,
} from "../apps/desktop/src/main/infra/ai/chat-completions";
import { withTextGeneration } from "../apps/desktop/src/main/infra/ai/glm-models";
import { validateSectionHtml } from "../apps/desktop/src/main/infra/content/section-html";
import { convertSectionMarkdown } from "../apps/desktop/src/main/infra/content/section-markdown";
import {
  buildMessages,
  checkReply,
  promptId,
} from "../packages/prompts/src/writing.section/v2";

const { BID_MODEL_URL, BID_MODEL_KEY, BID_MODEL_NAME } = process.env;
if (!BID_MODEL_URL || !BID_MODEL_KEY || !BID_MODEL_NAME)
  throw new Error("请设置 BID_MODEL_URL、BID_MODEL_KEY 和 BID_MODEL_NAME。");

const model: TextModel = {
  baseUrl: BID_MODEL_URL,
  apiKey: BID_MODEL_KEY,
  model: BID_MODEL_NAME,
  jsonMode: true,
  timeoutMs: 45_000,
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function validateWriting() {
  const excerpts = [
    { id: "source-1", text: "服务期限：十二个月。" },
    { id: "source-2", text: "评分要求：说明巡检记录和异常复核安排。" },
  ];
  const review = {
    materialJson: JSON.stringify({
      chapterTitle: "道路照明巡检安排",
      plan: {
        focus: "分别说明巡检记录和异常复核安排，附一张说明表。",
        targetWords: 180,
        wantsTable: true,
      },
      facts: [{ label: "服务期限", value: "十二个月" }],
      excerpts,
    }),
  };
  const reply = await completeText(
    withTextGeneration(model),
    buildMessages(review),
    textOutputLimit,
  );
  if (!reply.ok) return { sample: promptId, ...reply };
  const metadata = { elapsedMs: reply.elapsedMs, usage: reply.usage };
  const checked = checkReply(
    parseJson(reply.content),
    excerpts.map(({ id }) => id),
  );
  if (!checked.ok) return { sample: promptId, ...metadata, ...checked };
  const { body, citationIds } = checked.reply;
  if (!excerpts.every(({ id }) => citationIds.includes(id)))
    return {
      sample: promptId,
      ...metadata,
      ok: false,
      reason: "expected_citations",
    };

  const converted = convertSectionMarkdown(body, "phase0-writing");
  if (!converted.ok)
    return { sample: promptId, ...metadata, ok: false, issue: converted.issue };
  const validated = validateSectionHtml(converted.html);
  if (!validated.ok || !validated.blocks.some(({ kind }) => kind === "table"))
    return {
      sample: promptId,
      ...metadata,
      ok: false,
      reason: "expected_table",
    };

  const buffer = await buildTechnicalDraftDocx({
    format: "technical-draft-v1",
    projectName: "阶段 0 自编样本 · 道路照明运维",
    scopeVersion: 1,
    outlineConfirmationId: "synthetic-outline",
    factConfirmationId: "synthetic-fact",
    chapters: [
      {
        id: "synthetic-writing",
        title: "道路照明巡检安排",
        status: "ready",
        adoptedId: "synthetic-adoption",
        paragraphs: [],
        contentHtml: converted.html,
        source: {
          fileId: "synthetic",
          ordinal: 1,
          generation: 1,
          label: "合成材料 · 服务期限、评分要求",
        },
      },
    ],
  });
  const folder = "test-results/phase-0";
  await mkdir(folder, { recursive: true });
  const file = join(folder, "v0-3-model-text.docx");
  await writeFile(file, buffer);
  return { sample: promptId, ...metadata, ok: true, citationIds, file };
}

const analysisInstruction = [
  "读入合成招标原文 JSON，仅提取标注的技术评分项。",
  "输出 JSON 对象，键严格为 status, item, points, sourceIds。",
  "有评分项时 status=found、item 为原文评分项名、points 为数值、sourceIds 为所用块编号。",
  "未提及时 status=absent、item=null、points=null、sourceIds=[]。不猜测，不将预算或商务要求当作评分。",
].join("\n");

async function validateExtraction(
  sample: string,
  blocks: { id: string; text: string }[],
  expected: {
    status: string;
    item: string | null;
    points: number | null;
    sourceIds: string[];
  },
) {
  const reply = await completeText(
    withTextGeneration(model),
    [
      { role: "system", content: analysisInstruction },
      { role: "user", content: JSON.stringify(blocks) },
    ],
    textOutputLimit,
  );
  if (!reply.ok) return { sample, ...reply };
  const result = parseJson(reply.content);
  const ok =
    Boolean(result) &&
    typeof result === "object" &&
    Object.keys(result!).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, value]) =>
        JSON.stringify((result as Record<string, unknown>)[key]) ===
        JSON.stringify(value),
    );
  return {
    sample,
    elapsedMs: reply.elapsedMs,
    usage: reply.usage,
    ok,
    ...(ok ? {} : { reason: "unexpected_extraction" }),
  };
}

const results = [
  await validateWriting(),
  await validateExtraction(
    "analysis.found",
    [{ id: "block-1", text: "技术评分项：巡检计划；分值：8 分。" }],
    { status: "found", item: "巡检计划", points: 8, sourceIds: ["block-1"] },
  ),
  await validateExtraction(
    "analysis.absent",
    [{ id: "block-2", text: "服务期限十二个月。项目预算为 50 万元。" }],
    { status: "absent", item: null, points: null, sourceIds: [] },
  ),
];
process.stdout.write(JSON.stringify(results, null, 2) + "\n");
if (results.some(({ ok }) => !ok)) process.exitCode = 1;
