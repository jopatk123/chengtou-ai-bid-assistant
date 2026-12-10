import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import {
  confirmAnalysis,
  runAnalysis,
} from "../../apps/desktop/src/main/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/bid-scopes";
import { runDelivery } from "../../apps/desktop/src/main/delivery";
import { readSectionWritingContext } from "../../apps/desktop/src/main/modules/writing/section-context";
import { outlineCandidates } from "../../apps/desktop/src/main/outline-candidates";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/outline-confirmation";
import { saveOutlineDraft } from "../../apps/desktop/src/main/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/outline-score-mapping";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/project-facts";
import { runProjectInfo } from "../../apps/desktop/src/main/project-info";
import { runProjectOverview } from "../../apps/desktop/src/main/project-overview";
import { importDocx } from "../../apps/desktop/src/main/project-sources";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { runPurchaser } from "../../apps/desktop/src/main/purchaser";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";
import { convertDocx } from "../../apps/desktop/src/main/source-conversion";
import {
  extractTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/working-range";

test("仅装配指定章节已确认的评分和期限；版本改变时不返回旧材料", async () => {
  const root = mkdtempSync(join(tmpdir(), "writing-context-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("章节上下文测试");
    const folder = store.projectFolder(id);
    const { sourceId } = await importDocx(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertDocx(folder, sourceId);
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
    expect(read(a.id)).toEqual({ status: "outline_required" });
    saveOutlineDraft(folder, {
      scopeVersion,
      analysisConfirmedAt: confirmedAt!,
      analysisRevision: analysisRevision!,
      expectedVersion: 0,
      candidateIds: [a.id, b.id],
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
      chapter: { id: a.id, title: a.title },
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

    saveOutlineScoreMapping(folder, {
      basisKey,
      scoreId: "inspection",
      decision: { kind: "chapter", chapterId: b.id },
    });
    expect(read(a.id)).toEqual({ status: "outline_stale" });
    const revised = confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    expect(revised.id).not.toBe(outline.id);
    expect(read(a.id)).toEqual({ status: "fact_stale" });
    const period2 = readServicePeriod(folder).review;
    if (period2.status !== "ready") throw new Error("样本服务期限应可重新确认");
    confirmServicePeriod(folder, period2.reviewKey);
    const revisedA = read(a.id);
    expect(revisedA).toMatchObject({ status: "ready", scores: [] });
    if (revisedA.status !== "ready") throw new Error("预计重新确认后可读取");
    expect(revisedA.basisKey).not.toBe(first.basisKey);

    runAnalysis(folder, "techRequirements", scopeVersion, () => ({
      ...scoreResult,
      items: scoreResult.items.slice(0, 1),
    }));
    expect(read(b.id)).toEqual({ status: "outline_stale" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
