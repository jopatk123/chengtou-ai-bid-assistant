import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PlanFigureMethod, SectionBatchState } from "@chengtou/contracts";
import { vi } from "vitest";
import {
  confirmAnalysis,
  runAnalysis,
} from "../../../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../../../apps/desktop/src/main/modules/project/bid-scopes";
import { runDelivery } from "../../../apps/desktop/src/main/delivery";
import type { completeText } from "../../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../../apps/desktop/src/main/infra/config/text-model-settings";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../../apps/desktop/src/main/modules/writing/section-plan";
import { readSectionModelMaterial } from "../../../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionModelRunner } from "../../../apps/desktop/src/main/modules/writing/section-model-runner";
import { outlineCandidates } from "../../../apps/desktop/src/main/modules/outline/outline-candidates";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../../apps/desktop/src/main/modules/outline/outline-confirmation";
import { saveOutlineDraft } from "../../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { adoptModelSectionCandidate } from "../../../apps/desktop/src/main/modules/writing/section-draft";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../../apps/desktop/src/main/modules/facts/project-facts";
import { runProjectInfo } from "../../../apps/desktop/src/main/modules/project/project-info";
import { runProjectOverview } from "../../../apps/desktop/src/main/modules/project/project-overview";
import { importSource } from "../../../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../../../apps/desktop/src/main/projects";
import { runPurchaser } from "../../../apps/desktop/src/main/modules/analysis/purchaser";
import { runResponseRequirements } from "../../../apps/desktop/src/main/response-requirements";
import { convertSource } from "../../../apps/desktop/src/main/modules/ingest/source-conversion";
import { draftChapters } from "./outline";
import {
  extractTechnicalScores,
  technicalScores,
} from "../../../apps/desktop/src/main/modules/outline/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../../../apps/desktop/src/main/modules/project/working-range";

export type Completion = Awaited<ReturnType<typeof completeText>>;

/** 一次成功的模型回复，正文内容由调用方给出。 */
export function reply(
  body: string,
  factIds: string[] = [],
  knowledgeIds?: string[],
): Completion {
  return {
    ok: true,
    content: JSON.stringify({
      format: "markdown",
      body,
      citationIds: ["source-1"],
      factIds,
      ...(knowledgeIds && { knowledgeIds }),
    }),
    elapsedMs: 12,
    usage: { inputTokens: 20, outputTokens: 30 },
  };
}

/** 手动决定一次模型回复何时返回，用于控制批量节奏。 */
export function deferred() {
  let resolve!: (value: Completion) => void;
  const promise = new Promise<Completion>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export async function until(
  read: () => SectionBatchState | null,
  done: (state: SectionBatchState) => boolean,
) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const state = read();
    if (state && done(state)) return state;
    await new Promise((done) => setTimeout(done, 5));
  }
  throw new Error("批量未在预期时间内结束");
}

/** 建一个已确认范围、解析、目录、事实和两节写作计划的样本项目。 */
export async function prepareWritingProject() {
  const root = mkdtempSync(join(tmpdir(), "writing-project-"));
  const store = new ProjectStore(root);
  const { id } = store.create("批量写作测试");
  const folder = store.projectFolder(id);
  const { sourceId } = await importSource(
    folder,
    resolve("resources/fixtures/lot-scores.docx"),
  );
  await convertSource(folder, sourceId);
  const scope = projectScopes(folder);
  confirmScope(folder, scope.revision, scope.candidates[1].id);
  const scopeVersion = confirmRange(folder, previewRange(folder).token);
  for (const run of [
    runProjectInfo,
    runProjectOverview,
    runPurchaser,
    runDelivery,
    runResponseRequirements,
  ])
    run(folder, scopeVersion);

  runAnalysis(folder, "techRequirements", scopeVersion, (copy) => {
    const scores = extractTechnicalScores(copy);
    const base = scores.items[0];
    return {
      ...scores,
      items: [
        {
          ...base,
          id: "inspection",
          name: "巡检评分",
          points: 11,
          criterion: "按巡检记录核对",
        },
        {
          ...base,
          id: "repair",
          name: "修复评分",
          points: 13,
          criterion: "按修复工序验收",
        },
        {
          ...base,
          id: "not-applicable",
          name: "测试排除标记",
          criterion: "此项不应用于正文",
        },
      ],
    };
  });
  confirmAnalysis(folder, {
    scopeVersion,
    versions: {
      projectInfo: 1,
      projectOverview: 1,
      partAInfo: 1,
      techRequirements: 1,
      deliveryAndServiceRequirements: 1,
      responseFileRequirements: 1,
    },
  });
  const { confirmedAt, analysisRevision } = technicalScores(folder);
  const [a, b] = outlineCandidates(folder, scopeVersion, confirmedAt!);
  saveOutlineDraft(folder, {
    scopeVersion,
    analysisConfirmedAt: confirmedAt!,
    analysisRevision: analysisRevision!,
    expectedVersion: 0,
    chapters: draftChapters([a, b]),
  });
  const { basisKey } = readOutlineScoreMappings(folder)!;
  for (const [scoreId, chapterId] of [
    ["inspection", a.id],
    ["repair", b.id],
  ]) {
    saveOutlineScoreMapping(folder, {
      basisKey,
      scoreId,
      decision: { kind: "chapter", chapterId },
    });
  }
  saveOutlineScoreMapping(folder, {
    basisKey,
    scoreId: "not-applicable",
    decision: { kind: "not_applicable", reason: "样本仅验证适用项" },
  });
  confirmOutlineSelection(
    folder,
    readOutlineSelection(folder).review!.reviewKey,
  );
  const period = readServicePeriod(folder).review;
  if (period.status !== "ready") throw new Error("样本服务期限应可确认");
  confirmServicePeriod(folder, period.reviewKey);

  const plans = new Map<string, { id: string; basisKey: string }>();
  for (const chapterId of [a.id, b.id]) {
    const state = readSectionWritingPlan(folder, chapterId);
    if (state.review.status !== "ready") throw new Error("样本计划应可起草");
    const saved = saveSectionWritingPlan(folder, chapterId, {
      basisKey: state.review.basisKey,
      expectedPlanId: null,
      plan: state.review.suggestion,
    });
    plans.set(chapterId, { id: saved.id, basisKey: state.review.basisKey });
  }

  return {
    root,
    folder,
    id,
    chapters: [a.id, b.id],
    plans,
    ...testModelSettings(root),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export function testModelSettings(root: string) {
  const config = new TextModelSettingsStore(join(root, "test-config"));
  const empty = config.read();
  if (empty.status !== "empty") throw new Error("配置应从空值开始");
  const savedConfig = config.save({
    expectedRevision: empty.revision,
    model: {
      baseUrl: "https://model.invalid/v1",
      model: "test-model",
      jsonMode: true,
      timeoutMs: 1000,
    },
    apiKey: "development-key",
  });
  if (savedConfig.status !== "saved") throw new Error("测试配置保存失败");

  return { config, settingsRevision: savedConfig.settings.revision };
}

export type WritingProject = Awaited<ReturnType<typeof prepareWritingProject>>;

/** 项目引用一篇资料库文档；只记 ID、版号和标题快照。 */
export function referenceKnowledge(
  project: { folder: string },
  documentIds: readonly string[],
  version = 1,
) {
  const db = new DatabaseSync(join(project.folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const insert = db.prepare(
      "INSERT OR REPLACE INTO knowledge_reference (document_id,document_version,title,category,referenced_at) VALUES (?,?,?,?,?)",
    );
    for (const id of documentIds)
      insert.run(
        id,
        version,
        "知识-" + id,
        "技术方案",
        new Date().toISOString(),
      );
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

/** 把当前计划改成引用指定知识文档；调用前项目须已引用这些文档。 */
export function saveKnowledgePlan(
  project: { folder: string },
  chapterId: string,
  documentIds: readonly string[],
) {
  const state = readSectionWritingPlan(project.folder, chapterId);
  if (state.review.status !== "ready" || !state.saved)
    throw new Error("样本计划和依据应已就绪");
  return saveSectionWritingPlan(project.folder, chapterId, {
    basisKey: state.review.basisKey,
    expectedPlanId: state.saved.id,
    plan: { ...state.saved.plan, knowledgeIds: [...documentIds] },
  });
}

/** 给已起草计划的小节换一版带配图的计划；模型只按计划产出配图。 */
export function saveFigurePlan(
  project: WritingProject,
  chapterId: string,
  figureMethods: PlanFigureMethod[] = ["mermaid", "ai_image"],
  figureQuota = 2,
) {
  const state = readSectionWritingPlan(project.folder, chapterId);
  if (state.review.status !== "ready" || !state.saved)
    throw new Error("样本计划应已保存");
  return saveSectionWritingPlan(project.folder, chapterId, {
    basisKey: state.review.basisKey,
    expectedPlanId: state.saved.id,
    plan: {
      ...state.saved.plan,
      wantsImage: true,
      figureMethods,
      figureQuota,
    },
  });
}

/** 把材料发给模型并等这次运行结束；不判断结果。 */
export async function sendModelBody(
  project: WritingProject,
  chapterId: string,
  markdown: string,
) {
  const material = readSectionModelMaterial(project.folder, chapterId);
  if (material.status !== "ready") throw new Error("样本材料应可准备");
  const runner = new SectionModelRunner(
    project.config,
    vi.fn<typeof completeText>().mockResolvedValue(reply(markdown)),
  );
  const runId = randomUUID();
  const result = await runner.generate(project.folder, chapterId, {
    runId,
    reviewKey: material.reviewKey,
    settingsRevision: project.settingsRevision,
  });
  return {
    runId,
    result,
    adopt: () =>
      adoptModelSectionCandidate(project.folder, chapterId, {
        candidateId: runId,
        expectedBodyId: null,
      }),
  };
}

/** 发给模型并确认候选已落库；`adopt` 可重复调用，用来采用这份候选。 */
export async function runModelBody(
  project: WritingProject,
  chapterId: string,
  markdown: string,
) {
  const run = await sendModelBody(project, chapterId, markdown);
  if (run.result.status !== "stored") throw new Error("模型候选应已落库。");
  return run;
}
