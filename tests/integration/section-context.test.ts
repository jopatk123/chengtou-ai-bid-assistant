import {
  confirmSuboutline,
  readSuboutline,
} from "../../apps/desktop/src/main/modules/outline/suboutline";
import { readWritingOutline } from "../../apps/desktop/src/main/modules/outline/writing-outline";
import { extractBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import {
  freezeDraftExport,
  previewDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import { randomUUID } from "node:crypto";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import { PROJECT_SCHEMA_VERSION } from "../../apps/desktop/src/main/project-schema";
import {
  finishModelRun,
  type ModelRunFinish,
  insertModelRun,
  interruptAbandonedModelRuns,
  latestModelCandidate,
  readModelRun,
} from "../../apps/desktop/src/main/modules/writing/section-model-runs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import {
  confirmAnalysis,
  runAnalysis,
} from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import { runDelivery } from "../../apps/desktop/src/main/delivery";
import {
  generateAndSaveOfflineSectionCandidate,
  readOfflineSectionCandidate,
} from "../../apps/desktop/src/main/modules/writing/section-offline-candidate";
import { previewOfflineSectionDraft } from "../../apps/desktop/src/main/modules/writing/section-offline-preview";
import { readSectionGenerationInput } from "../../apps/desktop/src/main/modules/writing/section-generation-input";
import {
  readSectionModelPreview,
  reviewSectionModelPreview,
  checkSectionModelReply,
} from "../../apps/desktop/src/main/modules/writing/section-model-preview";
import {
  readSectionModelMaterial,
  readSectionModelMaterialReview,
} from "../../apps/desktop/src/main/modules/writing/section-model-material";
import { readSectionWritingContext } from "../../apps/desktop/src/main/modules/writing/section-context";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { outlineCandidates } from "../../apps/desktop/src/main/modules/outline/outline-candidates";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import { saveOutlineDraft } from "../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import { runProjectInfo } from "../../apps/desktop/src/main/modules/project/project-info";
import { runProjectOverview } from "../../apps/desktop/src/main/modules/project/project-overview";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { runPurchaser } from "../../apps/desktop/src/main/modules/analysis/purchaser";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";
import {
  adoptModelSectionCandidate,
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import { draftChapters } from "./support/outline";
import {
  extractTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/modules/outline/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";

test("只装配本章确认依据；本地写作计划保留版本并拒绝过期保存", async () => {
  const root = mkdtempSync(join(tmpdir(), "writing-context-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("章节上下文测试");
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
    const read = (chapterId: string) =>
      readSectionWritingContext(folder, chapterId);
    const readInput = (chapterId = a.id) =>
      readSectionGenerationInput(folder, chapterId);
    expect(read(a.id)).toEqual({ status: "outline_required" });
    expect(readInput()).toEqual({ status: "outline_required" });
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
    const outline = confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    expect(read("not-selected")).toEqual({ status: "chapter_excluded" });
    expect(read(a.id)).toEqual({ status: "fact_required" });
    await expect(
      previewOfflineSectionDraft(folder, a.id, "1".repeat(64), async () => {
        throw new Error("未确认事实时不得调用模拟器");
      }),
    ).resolves.toEqual({ status: "blocked", reason: "fact_required" });
    expect(readInput()).toEqual({ status: "fact_required" });
    expect(readInput("not-selected")).toEqual({ status: "chapter_excluded" });
    const readPlan = (chapterId = a.id) =>
      readSectionWritingPlan(folder, chapterId);
    expect(readPlan()).toEqual({
      review: { status: "fact_required" },
      saved: null,
      needsReview: false,
    });
    const period = readServicePeriod(folder).review;
    if (period.status !== "ready") throw new Error("样本服务期限应可确认");
    const fact = confirmServicePeriod(folder, period.reviewKey);
    const first = read(a.id);
    const second = read(b.id);
    const scoreResult = technicalScores(folder).result!;
    const { sourceKey, row } = scoreResult.items[0];
    const source = scoreResult.sources[sourceKey];
    expect(first).toEqual({
      status: "ready",
      basisKey: expect.stringMatching(/^[a-f0-9]{64}$/),
      chapter: { id: a.id, title: a.title, contentMode: "ai" },
      versions: {
        scope: scopeVersion,
        analysis: analysisRevision,
        outlineConfirmation: outline.id,
        servicePeriodConfirmation: fact.id,
        technicalScores: 1,
        servicePeriodAnalysis: 1,
      },
      servicePeriod: { value: fact.fact.value, source: fact.fact.source },
      scores: [
        {
          id: "inspection",
          name: "巡检评分",
          points: 11,
          criterion: "按巡检记录核对",
          source: {
            fileId: sourceId,
            generation: source.generation,
            ordinal: source.ordinal,
            label: source.label,
            row,
          },
        },
      ],
    });
    expect(second).toMatchObject({
      status: "ready",
      scores: [{ id: "repair" }],
    });
    if (first.status !== "ready" || second.status !== "ready")
      throw new Error("两个章节都应能读取");
    expect(second.scores).toHaveLength(1);
    expect(first.basisKey).not.toBe(second.basisKey);
    expect(new ProjectStore(root).open(id)).toBeTruthy();
    expect(read(a.id)).toEqual(first);
    const old = new DatabaseSync(join(folder, "project.db"));
    try {
      old.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; PRAGMA user_version=19",
      );
    } finally {
      old.close();
    }
    expect(new ProjectStore(root).open(id)).toBeTruthy();
    expect(read(a.id)).toEqual(first);
    const oldBodyReview = readSectionDraft(folder, a.id).review;
    if (oldBodyReview.status !== "ready") throw new Error("样本正文可起草");
    const candidate = generateSectionCandidate(
      folder,
      a.id,
      oldBodyReview.basisKey,
    );
    adoptSectionCandidate(folder, a.id, candidate.id);
    const beforePlanBody = readSectionDraft(folder, a.id);
    const initial = readPlan();
    expect(initial).toMatchObject({
      review: { status: "ready", basisKey: first.basisKey },
      saved: null,
      needsReview: false,
    });
    if (initial.review.status !== "ready") throw new Error("预计已有计划建议");
    const suggested = initial.review.suggestion;
    expect(suggested.focus).toContain("巡检评分");
    expect(suggested.focus).not.toContain("修复评分");
    expect(suggested.focus).not.toContain("测试排除标记");
    expect(suggested).toMatchObject({
      wantsTable: false,
      wantsImage: false,
      figureMethods: [],
      figureQuota: 0,
    });
    const request = {
      basisKey: first.basisKey,
      expectedPlanId: null,
      plan: suggested,
    };
    const savePlan = (patch: Parameters<typeof saveSectionWritingPlan>[2]) =>
      saveSectionWritingPlan(folder, a.id, patch);
    expect(() =>
      savePlan({ ...request, plan: { ...suggested, targetWords: 99 } }),
    ).toThrow("目标字数");
    expect(() =>
      savePlan({ ...request, plan: { ...suggested, focus: "  " } }),
    ).toThrow("写作重点");
    expect(readInput()).toEqual({ status: "plan_required" });
    const readMaterial = () => readSectionModelMaterial(folder, a.id);
    expect(readMaterial()).toEqual({ status: "plan_required" });
    const savedInitial = savePlan(request);
    const inputInitial = readInput();
    const initialMaterial = readMaterial();
    const readPreview = () => readSectionModelPreview(folder, a.id);
    const initialPreview = readPreview();
    expect(inputInitial).toEqual({
      status: "ready",
      inputKey: expect.stringMatching(/^[a-f0-9]{64}$/),
      evidence: first,
      excerpts: [
        {
          kind: "service_period",
          source: first.servicePeriod.source,
          text: fact.fact.value,
          truncated: false,
        },
        {
          kind: "technical_criterion",
          source: first.scores[0].source,
          text: "覆盖巡检和应急修复得 12.5 分。",
          truncated: false,
        },
      ],
      facts: [],
      knowledge: [],
      knowledgeSkipped: [],
      neighbors: [],
      plan: { id: savedInitial.id, fields: savedInitial.plan },
    });
    expect(readInput(b.id)).toEqual({ status: "plan_required" });
    expect(savedInitial.parentId).toBeNull();
    expect(readPlan(b.id).saved).toBeNull();
    const savedSecond = savePlan({
      ...request,
      expectedPlanId: savedInitial.id,
      plan: {
        ...suggested,
        focus: " 优先说明项目核对。 ",
        targetWords: 800,
        wantsTable: true,
      },
    });
    expect(savedSecond).toMatchObject({
      parentId: savedInitial.id,
      plan: {
        focus: "优先说明项目核对。",
        targetWords: 800,
        wantsTable: true,
        wantsImage: false,
      },
    });
    const inputSecond = readInput();
    const material = readMaterial();
    if (material.status !== "ready" || initialMaterial.status !== "ready")
      throw new Error("已保存计划应可准备材料");
    expect(material).toEqual(readMaterial());
    expect(readSectionModelMaterialReview(folder, a.id)).toEqual({
      status: "ready",
      data: JSON.parse(material.materialJson),
      materialBytes: material.materialBytes,
      reviewKey: material.reviewKey,
      sources: material.sources,
    });
    expect(material.reviewKey).not.toBe(initialMaterial.reviewKey);
    expect(material.materialBytes).toBe(
      Buffer.byteLength(material.materialJson),
    );
    expect(JSON.parse(material.materialJson)).toEqual({
      version: "section-model-material:v5",
      chapterTitle: a.title,
      plan: {
        focus: "优先说明项目核对。",
        targetWords: 800,
        wantsTable: true,
        wantsImage: false,
        figureMethods: [],
        figureQuota: 0,
      },
      servicePeriod: { value: fact.fact.value, sourceId: "source-1" },
      criteria: [
        {
          name: "巡检评分",
          points: 11,
          criterion: "按巡检记录核对",
          sourceId: "source-2",
        },
      ],
      facts: [],
      excerpts: [
        {
          id: "source-1",
          kind: "service_period",
          text: fact.fact.value,
          truncated: false,
        },
        {
          id: "source-2",
          kind: "technical_criterion",
          text: "覆盖巡检和应急修复得 12.5 分。",
          truncated: false,
        },
      ],
    });
    expect(material.sources).toEqual([
      { id: "source-1", source: first.servicePeriod.source },
      { id: "source-2", source: first.scores[0].source },
    ]);
    expect(inputSecond).toEqual({
      status: "ready",
      inputKey: expect.stringMatching(/^[a-f0-9]{64}$/),
      evidence: first,
      excerpts: expect.arrayContaining([
        {
          kind: "technical_criterion",
          source: first.scores[0].source,
          text: "覆盖巡检和应急修复得 12.5 分。",
          truncated: false,
        },
      ]),
      facts: [],
      knowledge: [],
      knowledgeSkipped: [],
      neighbors: [],
      plan: { id: savedSecond.id, fields: savedSecond.plan },
    });
    if (inputInitial.status !== "ready" || inputSecond.status !== "ready")
      throw new Error("保存当前计划后应可装配写作输入");
    expect(inputSecond.inputKey).not.toBe(inputInitial.inputKey);
    const offline = (
      provider: Parameters<typeof previewOfflineSectionDraft>[3],
    ) =>
      previewOfflineSectionDraft(folder, a.id, inputSecond.inputKey, provider);
    const markdown = {
      format: "markdown",
      body: "**项目复核安排**\n\n- 核对实施记录",
      citationIds: ["source-2"],
    };
    const modelReply = { ...markdown, factIds: [] as string[] };
    const preview = readPreview();
    if (preview.status !== "ready" || initialPreview.status !== "ready")
      throw new Error("已保存计划应可准备模拟请求");
    expect(preview).toEqual(readPreview());
    expect(preview.requestKey).not.toBe(initialPreview.requestKey);
    const previewPayload = JSON.parse(preview.requestJson);
    expect(previewPayload.promptId).toBe("writing.section:v6");
    expect(previewPayload.messages[1]).toEqual({
      role: "user",
      content: material.materialJson,
    });
    expect(preview.requestJson).not.toContain(sourceId);
    const reviewMock = (raw: string, key = preview.requestKey) =>
      reviewSectionModelPreview(folder, a.id, key, raw);
    const rawMock = JSON.stringify(modelReply);
    expect(reviewMock(rawMock, initialPreview.requestKey)).toEqual({
      status: "input_changed",
    });
    expect(reviewMock(rawMock)).toEqual({
      status: "invalid_output",
      reason: "missing_table",
    });
    expect(
      checkSectionModelReply(
        a.id,
        { ...preview, wantsTable: false, figures: { methods: [], quota: 0 } },
        rawMock,
      ),
    ).toEqual({
      status: "ready",
      requestKey: preview.requestKey,
      html: expect.stringContaining("<li>核对实施记录</li>"),
      markdown: markdown.body,
      citations: [{ id: "source-2", source: first.scores[0].source }],
      facts: [],
      knowledge: [],
    });
    for (const [raw, reason, line] of [
      ["{", "schema", undefined],
      ["中".repeat(90_000), "size", undefined],
      [
        JSON.stringify({ ...modelReply, citationIds: ["source-3"] }),
        "citation",
        undefined,
      ],
      [
        JSON.stringify({ ...modelReply, factIds: ["fact-9"] }),
        "fact",
        undefined,
      ],
      [
        JSON.stringify({ ...modelReply, knowledgeIds: ["knowledge-9"] }),
        "knowledge",
        undefined,
      ],
      [JSON.stringify({ ...modelReply, body: "# 输出标题" }), "markup", 1],
    ] as const) {
      expect(reviewMock(raw)).toEqual({
        status: "invalid_output",
        reason,
        ...(line === undefined ? {} : { line }),
      });
    }
    const tableReply = JSON.stringify({
      ...modelReply,
      body: "表：巡检记录\n| 环节 |\n| --- |\n| 巡检 |",
    });
    expect(reviewMock(tableReply)).toMatchObject({
      status: "ready",
      html: expect.stringContaining("<caption>巡检记录</caption>"),
    });
    expect(
      checkSectionModelReply(
        a.id,
        { ...preview, wantsTable: false, figures: { methods: [], quota: 0 } },
        tableReply,
      ),
    ).toEqual({ status: "invalid_output", reason: "unexpected_table" });
    const generated = await offline(async (input) => {
      expect(input.plan.targetWords).toBe(800);
      expect(input.mappedScores.map((item) => item.name)).toEqual(["巡检评分"]);
      expect(input.excerpts[1]).toMatchObject({
        id: "source-2",
        kind: "technical_criterion",
      });
      expect(JSON.stringify(input)).not.toContain(sourceId);
      return markdown;
    });
    expect(generated).toMatchObject({
      status: "ready",
      inputKey: inputSecond.inputKey,
      planVersion: savedSecond.id,
      html: expect.stringContaining("<strong>项目复核安排</strong>"),
      citations: [
        { id: "source-2", excerpt: { source: first.scores[0].source } },
      ],
    });
    const htmlFor = (id: string) =>
      '<!-- yibiao:block -->\n<p id="' + id + '">合成正文</p>';
    await expect(
      offline(async ({ blockIdPrefix }) => ({
        format: "html",
        body: htmlFor(blockIdPrefix + "-b1"),
        citationIds: ["source-1"],
      })),
    ).resolves.toMatchObject({ status: "ready" });
    for (const [output, reason] of [
      [null, "schema"],
      [{ ...markdown, extra: true }, "schema"],
      [{ ...markdown, body: "字".repeat(100_001) }, "size"],
      [{ ...markdown, citationIds: ["source-9"] }, "citation"],
      [{ ...markdown, citationIds: ["source-1", "source-1"] }, "citation"],
      [{ ...markdown, body: "<script>bad</script>" }, "markup"],
      [
        { ...markdown, format: "html", body: htmlFor("other-b1") },
        "block_scope",
      ],
      [
        { ...markdown, format: "html", body: htmlFor("outside").slice(0, -4) },
        "markup",
      ],
    ] as const)
      await expect(offline(async () => output)).resolves.toMatchObject({
        status: "invalid_output",
        reason,
      });
    await expect(
      offline(async () => {
        throw Error("合成私有错误");
      }),
    ).resolves.toEqual({ status: "provider_failed" });
    await expect(
      previewOfflineSectionDraft(
        folder,
        a.id,
        inputInitial.inputKey,
        async () => {
          throw new Error("旧版本不应进入模拟器");
        },
      ),
    ).resolves.toEqual({ status: "input_changed" });
    const v20 = new DatabaseSync(join(folder, "project.db"));
    try {
      v20.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; PRAGMA user_version=20",
      );
    } finally {
      v20.close();
    }
    expect(new ProjectStore(root).open(id)).toBeTruthy();
    expect(readPlan().saved).toEqual(savedSecond);
    const saveCandidate = (
      expectedCandidateId: string | null,
      provider: Parameters<typeof generateAndSaveOfflineSectionCandidate>[3],
    ) =>
      generateAndSaveOfflineSectionCandidate(
        folder,
        a.id,
        { inputKey: inputSecond.inputKey, expectedCandidateId },
        provider,
      );
    expect(readOfflineSectionCandidate(folder, a.id)).toMatchObject({
      candidate: null,
      isLatest: false,
      needsReview: false,
    });
    await expect(
      saveCandidate(null, async () => ({
        ...markdown,
        citationIds: ["source-9"],
      })),
    ).resolves.toMatchObject({ status: "invalid_output" });
    expect(readOfflineSectionCandidate(folder, a.id).candidate).toBeNull();
    const firstCandidate = await saveCandidate(null, async () => markdown);
    expect(firstCandidate).toMatchObject({
      status: "saved",
      candidate: {
        origin: "offline_simulation",
        parentId: null,
        inputKey: inputSecond.inputKey,
        planVersion: savedSecond.id,
      },
    });
    if (firstCandidate.status !== "saved") throw Error("合成候选应保存");
    const firstId = firstCandidate.candidate.id;
    await expect(saveCandidate(firstId, async () => markdown)).resolves.toEqual(
      firstCandidate,
    );
    const [candidateA, candidateB] = await Promise.all([
      saveCandidate(firstId, async () => ({ ...markdown, body: "候选第二版" })),
      saveCandidate(firstId, async () => ({
        ...markdown,
        body: "另一窗口候选",
      })),
    ]);
    const winner = candidateA.status === "saved" ? candidateA : candidateB;
    if (winner.status !== "saved") throw Error("只应有一个窗口保存成功");
    expect(candidateA === winner ? candidateB : candidateA).toEqual({
      status: "candidate_changed",
    });
    expect(winner.candidate.parentId).toBe(firstId);
    expect(new ProjectStore(root).open(id)).toBeTruthy();
    expect(readOfflineSectionCandidate(folder, a.id)).toMatchObject({
      candidate: winner.candidate,
      isLatest: true,
      needsReview: false,
    });
    expect(readOfflineSectionCandidate(folder, a.id, firstId)).toMatchObject({
      candidate: firstCandidate.candidate,
      isLatest: false,
      needsReview: false,
    });
    expect(
      readOfflineSectionCandidate(folder, b.id, firstId).candidate,
    ).toBeNull();
    expect(JSON.stringify(inputSecond)).not.toMatch(
      /修复评分|此项不应用于正文|样本仅验证适用项/,
    );
    expect(() => savePlan(request)).toThrow("已有新版本");
    expect(
      savePlan({
        ...request,
        expectedPlanId: savedSecond.id,
        plan: savedSecond.plan,
      }),
    ).toEqual(savedSecond);
    expect(new ProjectStore(root).open(id)).toBeTruthy();
    expect(readPlan()).toMatchObject({
      saved: savedSecond,
      needsReview: false,
    });
    expect(readInput()).toEqual(inputSecond);
    expect(readInput(b.id)).toEqual({ status: "plan_required" });
    expect(readSectionDraft(folder, a.id)).toEqual(beforePlanBody);

    await expect(
      saveCandidate(winner.candidate.id, async () => {
        await Promise.resolve();
        saveOutlineScoreMapping(folder, {
          basisKey,
          scoreId: "inspection",
          decision: { kind: "chapter", chapterId: b.id },
        });
        return markdown;
      }),
    ).resolves.toEqual({ status: "input_changed" });
    expect(read(a.id)).toEqual({ status: "outline_stale" });
    expect(readOfflineSectionCandidate(folder, a.id)).toMatchObject({
      candidate: winner.candidate,
      isLatest: true,
      needsReview: true,
    });
    expect(readOfflineSectionCandidate(folder, a.id, firstId)).toMatchObject({
      candidate: firstCandidate.candidate,
      isLatest: false,
      needsReview: true,
    });
    expect(readInput()).toEqual({ status: "outline_stale" });
    expect(readPreview()).toEqual({
      status: "blocked",
      reason: "outline_stale",
    });
    expect(reviewMock(rawMock)).toEqual({ status: "input_changed" });
    expect(readPlan()).toEqual({
      review: { status: "outline_stale" },
      saved: savedSecond,
      needsReview: true,
    });
    expect(() =>
      savePlan({ ...request, expectedPlanId: savedSecond.id }),
    ).toThrow("依据已变化");
    const revised = confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    expect(revised.id).not.toBe(outline.id);
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: fact,
      needsReview: false,
    });
    const period2 = readServicePeriod(folder).review;
    if (period2.status !== "ready") throw new Error("样本服务期限应仍有效");
    expect(confirmServicePeriod(folder, period2.reviewKey)).toEqual(fact);
    const revisedA = read(a.id);
    expect(revisedA).toMatchObject({ status: "ready", scores: [] });
    if (revisedA.status !== "ready") throw new Error("预计重新确认后可读取");
    expect(revisedA.basisKey).not.toBe(first.basisKey);
    expect(readInput()).toEqual({ status: "plan_stale" });
    expect(readMaterial()).toEqual({ status: "plan_stale" });
    expect(readSectionModelMaterialReview(folder, a.id)).toEqual({
      status: "blocked",
      reason: "plan_stale",
    });
    const reviewedPlan = readPlan();
    expect(reviewedPlan).toMatchObject({
      saved: savedSecond,
      needsReview: true,
    });
    if (reviewedPlan.review.status !== "ready")
      throw new Error("本章上下文应可复核");
    expect(reviewedPlan.review.suggestion.focus).toContain("暂无适用评分映射");
    const newPlan = savePlan({
      basisKey: revisedA.basisKey,
      expectedPlanId: savedSecond.id,
      plan: { ...reviewedPlan.review.suggestion, wantsTable: true },
    });
    expect(readPlan()).toMatchObject({ saved: newPlan, needsReview: false });
    const reviewedInput = readInput();
    expect(reviewedInput).toMatchObject({
      status: "ready",
      evidence: revisedA,
      excerpts: [
        { kind: "service_period", text: fact.fact.value, truncated: false },
      ],
      plan: { id: newPlan.id, fields: newPlan.plan },
    });
    if (reviewedInput.status !== "ready")
      throw new Error("重新复核后应可装配写作输入");
    expect(reviewedInput.inputKey).not.toBe(inputSecond.inputKey);
    const history = new DatabaseSync(join(folder, "project.db"), {
      readOnly: true,
    });
    try {
      expect(history.prepare("PRAGMA user_version").get()).toMatchObject({
        user_version: PROJECT_SCHEMA_VERSION,
      });
      const versions = history
        .prepare(
          "SELECT id,parent_plan_id,plan_json FROM section_writing_plan WHERE chapter_id=? ORDER BY sequence",
        )
        .all(a.id);
      expect(
        versions.map(({ id, parent_plan_id }) => [id, parent_plan_id]),
      ).toEqual([
        [savedInitial.id, null],
        [savedSecond.id, savedInitial.id],
        [newPlan.id, savedSecond.id],
      ]);
      expect(JSON.parse(String(versions[0].plan_json))).toEqual(
        savedInitial.plan,
      );
    } finally {
      history.close();
    }

    const journal = new DatabaseSync(join(folder, "project.db"));
    try {
      journal.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; PRAGMA user_version=21",
      );
      store.open(id);
      journal.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      const now = Date.now();
      const run = {
        id: "orphaned",
        chapterId: a.id,
        planId: newPlan.id,
        inputKey: reviewedInput.inputKey,
        requestKey: "request-hash",
        workerId: "prior-worker",
        workerPid: process.pid,
        expiresAt: now - 1,
        startedAt: new Date(now - 1000).toISOString(),
        model: "synthetic-model",
        requestJson: "{}",
      };
      expect(insertModelRun(journal, run)).toBe(true);
      expect(insertModelRun(journal, { ...run, id: "duplicate" })).toBe(false);
      interruptAbandonedModelRuns(journal, a.id, "new-worker", now);
      expect(readModelRun(journal, a.id, run.id)).toMatchObject({
        status: "interrupted",
      });
      const current = {
        ...run,
        id: "accepted",
        workerId: "new-worker",
        expiresAt: now + 1000,
      };
      expect(insertModelRun(journal, current)).toBe(true);
      const completed: ModelRunFinish = {
        status: "completed",
        finishedAt: new Date(now).toISOString(),
        usage: { inputTokens: 8, outputTokens: 9 },
        body: {
          markdown: "核对完成",
          html: htmlFor("chapter-b1"),
          citations: [],
          facts: [],
        },
      };
      expect(finishModelRun(journal, current.id, run.workerId, completed)).toBe(
        false,
      );
      expect(
        finishModelRun(journal, current.id, current.workerId, completed),
      ).toBe(true);
      expect(
        finishModelRun(journal, current.id, current.workerId, completed),
      ).toBe(false);
      journal.exec("COMMIT");
    } finally {
      journal.close();
    }
    const reopenedJournal = new DatabaseSync(join(folder, "project.db"), {
      readOnly: true,
    });
    try {
      expect(latestModelCandidate(reopenedJournal, a.id)).toMatchObject({
        id: "accepted",
        inputKey: reviewedInput.inputKey,
        body: { markdown: "核对完成" },
      });
      expect(readModelRun(reopenedJournal, a.id, "accepted")).toMatchObject({
        status: "completed",
        inputTokens: 8,
        outputTokens: 9,
      });
    } finally {
      reopenedJournal.close();
    }

    const config = new TextModelSettingsStore(join(root, "test-config"));
    const empty = config.read();
    if (empty.status !== "empty") throw new Error("配置应从空值开始");
    const model = {
      baseUrl: "https://model.invalid/v1",
      model: "test-model",
      jsonMode: true,
      timeoutMs: 1000,
    };
    const savedConfig = config.save({
      expectedRevision: empty.revision,
      model,
      apiKey: "development-key",
    });
    if (savedConfig.status !== "saved") throw new Error("测试配置保存失败");
    const currentMaterial = readMaterial();
    if (currentMaterial.status !== "ready") throw new Error("测试材料不可用");
    const send = vi.fn<typeof completeText>().mockResolvedValue({
      ok: true,
      content: JSON.stringify({
        format: "markdown",
        body: "按已确认服务期限建立履约记录。\n\n表：履约记录\n| 环节 | 内容 |\n| --- | --- |\n| 复核 | 核对期限 |",
        citationIds: ["source-1"],
        factIds: [],
      }),
      elapsedMs: 105,
      usage: { inputTokens: 30, outputTokens: 44 },
    });
    const runner = new SectionModelRunner(config, send);
    const requestModel = {
      runId: randomUUID(),
      reviewKey: currentMaterial.reviewKey,
      settingsRevision: savedConfig.settings.revision,
    };
    await expect(
      runner.generate(folder, a.id, {
        ...requestModel,
        reviewKey: material.reviewKey,
      }),
    ).resolves.toMatchObject({ status: "input_changed" });
    await expect(
      runner.generate(folder, a.id, {
        ...requestModel,
        settingsRevision: empty.revision,
      }),
    ).resolves.toMatchObject({ status: "settings_changed" });
    expect(send).not.toHaveBeenCalled();
    await expect(
      runner.generate(folder, a.id, requestModel),
    ).resolves.toMatchObject({
      status: "stored",
      run: { id: requestModel.runId, status: "completed", outputTokens: 44 },
    });
    await expect(
      runner.generate(folder, a.id, requestModel),
    ).resolves.toMatchObject({
      status: "stored",
      run: { id: requestModel.runId, status: "completed" },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1][1].content).toBe(currentMaterial.materialJson);
    expect(send.mock.calls[0][1][1].content).not.toContain(sourceId);
    expect(runner.read(folder, a.id)).toMatchObject({
      candidate: {
        id: requestModel.runId,
        citations: currentMaterial.sources,
        needsReview: false,
      },
    });
    const currentDraft = readSectionDraft(folder, a.id);
    if (currentDraft.review.status !== "ready")
      throw new Error("本地草稿不可用");
    const reviewableLocal = generateSectionCandidate(
      folder,
      a.id,
      currentDraft.review.basisKey,
    );
    const previousBody = adoptSectionCandidate(
      folder,
      a.id,
      reviewableLocal.id,
      currentDraft.adopted?.body.id ?? null,
    );
    const adoptionRequest = {
      candidateId: requestModel.runId,
      expectedBodyId: previousBody.body.id,
    };
    expect(() =>
      adoptModelSectionCandidate(folder, a.id, {
        ...adoptionRequest,
        expectedBodyId: null,
      }),
    ).toThrow("当前正文已变化");
    const adoptedModel = adoptModelSectionCandidate(
      folder,
      a.id,
      adoptionRequest,
    );
    expect(adoptedModel).toMatchObject({
      candidate: {
        origin: "text_model",
        modelRunId: requestModel.runId,
        citations: currentMaterial.sources,
      },
      body: {
        blocks: expect.arrayContaining([
          {
            kind: "table",
            caption: "履约记录",
            headings: ["环节", "内容"],
            rows: [["复核", "核对期限"]],
          },
        ]),
      },
    });
    expect(adoptModelSectionCandidate(folder, a.id, adoptionRequest)).toEqual(
      adoptedModel,
    );
    expect(readSectionDraft(folder, a.id)).toMatchObject({
      adopted: adoptedModel,
      adoptedNeedsReview: false,
    });
    const reviewed = previewDraftExport(folder);
    if (reviewed.status !== "ready") throw new Error("采用后应可导出");
    const frozen = freezeDraftExport(folder, reviewed.reviewKey);
    const buffer = await renderFrozenDraftExport(folder, frozen.id);
    const blocks = await extractBlocks(buffer);
    expect(blocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "table",
          rows: [
            ["环节", "内容"],
            ["复核", "核对期限"],
          ],
        }),
      ]),
    );
    const candidateMarkdown =
      adoptedModel.candidate.origin === "text_model"
        ? adoptedModel.candidate.markdown
        : "";
    const editedMarkdown = candidateMarkdown.replace(
      "核对期限",
      "人工核对期限",
    );
    const edited = saveSectionBodyEdit(folder, a.id, {
      expectedBodyId: adoptedModel.body.id,
      markdown: editedMarkdown,
    });
    expect(edited.body).toMatchObject({
      origin: "manual",
      markdown: editedMarkdown,
      blocks: expect.arrayContaining([
        expect.objectContaining({
          kind: "table",
          rows: [["复核", "人工核对期限"]],
        }),
      ]),
    });
    expect(store.open(id)?.id).toBe(id);
    expect(readSectionDraft(folder, a.id).adopted).toEqual(edited);
    expect(edited.candidate).toEqual(adoptedModel.candidate);
    expect(() =>
      saveSectionBodyEdit(folder, a.id, {
        expectedBodyId: adoptedModel.body.id,
        markdown: candidateMarkdown,
      }),
    ).toThrow("正文版本已变化");
    const editedReview = previewDraftExport(folder);
    if (editedReview.status !== "ready") throw new Error("修订后应可导出");
    const revisedWord = await renderFrozenDraftExport(
      folder,
      freezeDraftExport(folder, editedReview.reviewKey).id,
    );
    expect(await extractBlocks(revisedWord)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "table",
          rows: [
            ["环节", "内容"],
            ["复核", "人工核对期限"],
          ],
        }),
      ]),
    );
    // Retake an earlier local candidate, then the model candidate without overwriting history.
    expect(() =>
      adoptSectionCandidate(
        folder,
        a.id,
        reviewableLocal.id,
        adoptedModel.body.id,
      ),
    ).toThrow("当前正文已变化");
    expect(readSectionDraft(folder, a.id).adopted?.body.id).toBe(
      edited.body.id,
    );
    const restored = adoptSectionCandidate(
      folder,
      a.id,
      reviewableLocal.id,
      edited.body.id,
    );
    expect(restored.id).not.toBe(previousBody.id);
    const retaken = adoptModelSectionCandidate(folder, a.id, {
      ...adoptionRequest,
      expectedBodyId: restored.body.id,
    });
    expect(retaken.id).not.toBe(adoptedModel.id);
    expect(await renderFrozenDraftExport(folder, frozen.id)).toEqual(buffer);

    send.mockImplementationOnce(
      (_model, _messages, _tokens, signal) =>
        new Promise((resolve) =>
          signal?.addEventListener(
            "abort",
            () =>
              resolve({
                ok: false,
                elapsedMs: 20,
                reason: "cancelled",
              }),
            { once: true },
          ),
        ),
    );
    const cancelId = randomUUID();
    const running = runner.generate(folder, a.id, {
      ...requestModel,
      runId: cancelId,
    });
    expect(runner.read(folder, a.id).latest?.status).toBe("running");
    await expect(
      runner.generate(folder, a.id, { ...requestModel, runId: randomUUID() }),
    ).resolves.toMatchObject({ status: "already_running" });
    expect(runner.cancel(folder, a.id, cancelId)).toBe(true);
    await expect(running).resolves.toMatchObject({
      status: "stored",
      run: { status: "cancelled" },
    });
    const taskSummaries = runner.list(folder, id);
    expect(taskSummaries.slice(0, 2).map(({ status }) => status)).toEqual([
      "cancelled",
      "completed",
    ]);
    expect(taskSummaries[1]).toMatchObject({
      chapterId: a.id,
      chapterTitle: a.title,
      inputTokens: 30,
      outputTokens: 44,
    });
    expect(JSON.stringify(taskSummaries)).not.toMatch(
      /development-key|request_json|按已确认服务期限建立履约记录/,
    );
    expect(runner.read(folder, a.id)).toMatchObject({
      latest: { status: "cancelled" },
      candidate: { id: requestModel.runId },
    });

    const suboutline = readSuboutline(folder, a.id);
    if (suboutline.status !== "ready" || !suboutline.outlineConfirmationId)
      throw new Error("当前一级目录应可细化");
    const subRequest = {
      outlineConfirmationId: suboutline.outlineConfirmationId,
      expectedSnapshotId: null,
    };
    expect(
      confirmSuboutline(folder, a.id, {
        ...subRequest,
        nodes: [
          { title: "重复", children: [] },
          { title: "重复", children: [] },
        ],
      }).status,
    ).toBe("invalid");
    const partitioned = confirmSuboutline(folder, a.id, {
      ...subRequest,
      nodes: [
        { title: "服务准备", children: [] },
        { title: "服务实施", children: [{ title: "现场巡检" }] },
      ],
    });
    if (partitioned.status !== "saved" || !partitioned.state.saved)
      throw new Error("应允许确认二三级目录");
    const firstSub = partitioned.state.saved;
    const leafId = firstSub.nodes[1].children[0].id;
    const initialTree = readWritingOutline(folder);
    const firstLeaf = initialTree.find(({ id }) => id === leafId);
    expect(firstLeaf).toMatchObject({ depth: 3, rootId: a.id, isLeaf: true });
    expect(initialTree.find(({ id }) => id === a.id)).toMatchObject({
      isLeaf: false,
    });
    expect(
      confirmSuboutline(folder, a.id, {
        ...subRequest,
        nodes: firstSub.nodes,
      }).status,
    ).toBe("changed");
    const reordered = confirmSuboutline(folder, a.id, {
      ...subRequest,
      expectedSnapshotId: firstSub.id,
      nodes: [...firstSub.nodes].reverse(),
    });
    expect(reordered.status).toBe("saved");
    store.open(id);
    const movedLeaf = readWritingOutline(folder).find(
      ({ id }) => id === leafId,
    );
    expect(movedLeaf?.nodeKey).toBe(firstLeaf?.nodeKey);
    expect(movedLeaf?.number).not.toBe(firstLeaf?.number);

    const childContext = read(leafId);
    expect(childContext).toMatchObject({
      status: "ready",
      scores: revisedA.scores,
    });
    expect(read(a.id)).toMatchObject({ status: "chapter_excluded" });
    const childDraft = readSectionDraft(folder, leafId);
    if (childDraft.review.status !== "ready")
      throw new Error("三级写作小节应可起草");
    const childCandidate = generateSectionCandidate(
      folder,
      leafId,
      childDraft.review.basisKey,
    );
    adoptSectionCandidate(folder, leafId, childCandidate.id);
    const treeReview = previewDraftExport(folder);
    if (treeReview.status !== "ready") throw new Error("三级正文应可导出");
    expect(treeReview.snapshot.chapters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: a.id, status: "container", depth: 1 }),
        expect.objectContaining({
          id: leafId,
          status: "ready",
          depth: 3,
          number: movedLeaf?.number,
        }),
      ]),
    );
    const treeSnapshot = freezeDraftExport(folder, treeReview.reviewKey);
    expect(
      await extractBlocks(
        await renderFrozenDraftExport(folder, treeSnapshot.id),
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "heading",
          level: 3,
          text: expect.stringContaining("现场巡检"),
        }),
      ]),
    );
    const siblingId = firstSub.nodes[0].id;
    const sibling = read(siblingId);
    const latestSub = readSuboutline(folder, a.id).saved;
    if (!latestSub) throw new Error("目录历史不可用");
    const renamed = confirmSuboutline(folder, a.id, {
      ...subRequest,
      expectedSnapshotId: latestSub.id,
      nodes: latestSub.nodes.map((node) => ({
        ...node,
        children: node.children.map((child) =>
          child.id === leafId ? { ...child, title: "现场巡检与复核" } : child,
        ),
      })),
    });
    expect(renamed.status).toBe("saved");
    expect(read(siblingId)).toEqual(sibling);
    expect(readSectionDraft(folder, leafId).adoptedNeedsReview).toBe(true);

    runAnalysis(folder, "techRequirements", scopeVersion, () => ({
      ...scoreResult,
      items: scoreResult.items.slice(0, 1),
    }));
    expect(read(b.id)).toEqual({ status: "outline_stale" });
    expect(readSuboutline(folder, a.id).needsReview).toBe(true);
    expect(runner.read(folder, a.id).candidate?.needsReview).toBe(true);
    expect(readSectionDraft(folder, a.id).adoptedNeedsReview).toBe(true);
    expect(() =>
      adoptModelSectionCandidate(folder, a.id, {
        ...adoptionRequest,
        expectedBodyId: retaken.body.id,
      }),
    ).toThrow("写作依据已变化");

    // A long-running section stays visible as other sections finish.
    const taskHistory = new DatabaseSync(join(folder, "project.db"));
    try {
      taskHistory.exec("BEGIN IMMEDIATE");
      const now = Date.now();
      const active = {
        id: randomUUID(),
        chapterId: a.id,
        planId: reviewedInput.plan.id,
        inputKey: reviewedInput.inputKey,
        requestKey: "taskHistory-test",
        workerId: "taskHistory-worker",
        workerPid: process.pid,
        expiresAt: now + 60_000,
        startedAt: new Date(now).toISOString(),
        model: "taskHistory-model",
        requestJson: "{}",
      };
      expect(insertModelRun(taskHistory, active)).toBe(true);
      for (let i = 0; i < 101; i++) {
        const finishedId = randomUUID();
        insertModelRun(taskHistory, {
          ...active,
          id: finishedId,
          chapterId: b.id,
        });
        finishModelRun(taskHistory, finishedId, active.workerId, {
          status: "cancelled",
          finishedAt: active.startedAt,
        });
      }
      taskHistory.exec("COMMIT; BEGIN IMMEDIATE");
      const visible = runner.list(folder, id);
      expect(visible).toHaveLength(101);
      expect(visible.at(-1)).toMatchObject({
        id: active.id,
        status: "running",
      });
      taskHistory
        .prepare("UPDATE section_model_run SET expires_at=0 WHERE id=?")
        .run(active.id);
      taskHistory.exec("COMMIT");
      runner.list(folder, id);
      expect(readModelRun(taskHistory, a.id, active.id)?.status).toBe(
        "interrupted",
      );
    } finally {
      taskHistory.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
