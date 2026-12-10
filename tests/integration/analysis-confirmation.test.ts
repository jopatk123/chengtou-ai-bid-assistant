import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/outline-confirmation";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/outline-score-mapping";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { outlineCandidates } from "../../apps/desktop/src/main/outline-candidates";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/outline-draft";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importDocx } from "../../apps/desktop/src/main/project-sources";
import { convertDocx } from "../../apps/desktop/src/main/source-conversion";
import {
  projectScopes,
  confirmScope,
} from "../../apps/desktop/src/main/bid-scopes";
import {
  previewRange,
  confirmRange,
} from "../../apps/desktop/src/main/working-range";
import {
  confirmAnalysis,
  saveManualConclusion,
  runAnalysis,
} from "../../apps/desktop/src/main/analysis-results";
import {
  runProjectInfo,
  projectInfo,
} from "../../apps/desktop/src/main/project-info";
import {
  projectOverview,
  runProjectOverview,
} from "../../apps/desktop/src/main/project-overview";
import { runPurchaser } from "../../apps/desktop/src/main/purchaser";
import {
  runTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/technical-scores";
import { delivery, runDelivery } from "../../apps/desktop/src/main/delivery";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";

test("人工确认绑定六项版本，重复确认和相同重跑幂等，结果或范围变化须重新核对", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-confirm-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("确认解析");
    const folder = store.projectFolder(id);
    const versions = {
      projectInfo: 1,
      projectOverview: 1,
      partAInfo: 1,
      techRequirements: 1,
      deliveryAndServiceRequirements: 1,
      responseFileRequirements: 1,
    };
    const expected = { scopeVersion: 1, versions };
    const confirm = () => confirmAnalysis(folder, expected);
    expect(confirm).toThrow("范围");
    const { sourceId } = await importDocx(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertDocx(folder, sourceId);
    const scope = projectScopes(folder);
    confirmScope(folder, scope.revision, scope.candidates[1].id);
    const version = confirmRange(folder, previewRange(folder).token);
    for (const run of [
      runDelivery,
      runProjectOverview,
      runPurchaser,
      runTechnicalScores,
      runResponseRequirements,
    ])
      run(folder, version);
    expect(confirm).toThrow("必选");
    runProjectInfo(folder, version);
    const pending = { scopeVersion: version, pendingOnly: true } as const;
    const unexpectedExtraction = () => {
      throw new Error("已完成项不应再次解析");
    };
    runProjectInfo(folder, pending, unexpectedExtraction);
    expect(projectInfo(folder).result?.version).toBe(1);
    const status = () => store.open(id)?.steps.analysis;
    expect(technicalScores(folder).confirmedAt).toBeUndefined();
    expect(status()).toBe("awaiting_confirmation");
    confirm();
    confirm();
    runProjectInfo(folder, version);
    expect(status()).toBe("completed");
    const confirmedAt = technicalScores(folder).confirmedAt!;
    expect(confirmedAt).toBeTruthy();
    const candidates = outlineCandidates(folder, version, confirmedAt);
    expect(
      candidates.map((c) => [c.title, c.source.ordinal, c.source.row]),
    ).toEqual([
      ["巡检实施方案", 10, 2],
      ["应急修复方案", 10, 3],
    ]);
    expect(outlineCandidates(folder, version, confirmedAt)).toEqual(candidates);
    expect(readOutlineDraft(folder)).toBeNull();
    const draftRequest = {
      scopeVersion: version,
      analysisConfirmedAt: confirmedAt,
      analysisRevision: technicalScores(folder).analysisRevision!,
      candidateIds: [candidates[1].id, candidates[0].id],
    };
    expect(() =>
      saveOutlineDraft(folder, {
        ...draftRequest,
        candidateIds: [candidates[0].id, candidates[0].id],
      }),
    ).toThrow("无效");
    saveOutlineDraft(folder, { ...draftRequest, candidateIds: [] });
    expect(readOutlineDraft(folder)?.chapters).toEqual([]);
    const emptyReview = readOutlineSelection(folder).review!;
    expect(() =>
      confirmOutlineSelection(folder, emptyReview.reviewKey),
    ).toThrow("至少");
    expect(readOutlineSelection(folder).confirmation).toBeNull();
    saveOutlineDraft(folder, draftRequest);
    const legacy = new DatabaseSync(join(folder, "project.db"));
    try {
      legacy.exec(
        "DROP TABLE outline_confirmation; DROP TABLE outline_score_mapping; ALTER TABLE outline_draft DROP COLUMN analysis_revision; PRAGMA user_version=10",
      );
    } finally {
      legacy.close();
    }
    const reopened = new ProjectStore(root);
    reopened.open(id);
    const savedDraft = readOutlineDraft(reopened.projectFolder(id));
    expect(savedDraft).toMatchObject({
      scopeVersion: version,
      analysisConfirmedAt: confirmedAt,
      chapters: candidates,
      needsReview: false,
    });
    saveOutlineDraft(folder, draftRequest);
    expect(readOutlineDraft(folder)).toEqual(savedDraft);
    expect(() =>
      saveOutlineDraft(folder, { ...draftRequest, candidateIds: ["未知章节"] }),
    ).toThrow("候选");
    expect(readOutlineDraft(folder)).toEqual(savedDraft);
    const mappings = readOutlineScoreMappings(folder)!;
    const [item] = mappings.items;
    const patch = {
      basisKey: mappings.basisKey,
      scoreId: item.scoreId,
      decision: { kind: "chapter", chapterId: candidates[0].id },
    } as const;
    expect(item.status).toBe("unmapped");
    const unassignedReview = readOutlineSelection(folder).review!;
    expect(unassignedReview.blockingScoreIds).toEqual([item.scoreId]);
    expect(() =>
      confirmOutlineSelection(folder, unassignedReview.reviewKey),
    ).toThrow("未覆盖");
    expect(() =>
      saveOutlineScoreMapping(folder, { ...patch, scoreId: "旧评分项" }),
    ).toThrow("当前确认");
    saveOutlineScoreMapping(folder, patch);
    expect(() =>
      confirmOutlineSelection(folder, unassignedReview.reviewKey),
    ).toThrow("已变化");
    const previousSchema = new DatabaseSync(join(folder, "project.db"));
    try {
      previousSchema.exec(
        "DROP TABLE outline_confirmation; PRAGMA user_version=12",
      );
    } finally {
      previousSchema.close();
    }
    reopened.open(id);
    const reviewed = readOutlineSelection(folder).review!;
    expect(reviewed.blockingScoreIds).toEqual([]);
    const firstSelection = confirmOutlineSelection(folder, reviewed.reviewKey);
    expect(firstSelection.snapshot.chapters).toEqual(candidates);
    expect(firstSelection.snapshot.coverage[0].decision).toEqual(
      patch.decision,
    );
    expect(confirmOutlineSelection(folder, reviewed.reviewKey)).toEqual(
      firstSelection,
    );
    reopened.open(id);
    expect(readOutlineSelection(reopened.projectFolder(id))).toMatchObject({
      confirmation: firstSelection,
      needsReview: false,
    });
    expect(
      readOutlineScoreMappings(reopened.projectFolder(id))?.items[0],
    ).toEqual({
      scoreId: item.scoreId,
      decision: patch.decision,
      status: "mapped",
    });
    saveOutlineDraft(folder, {
      ...draftRequest,
      candidateIds: [candidates[1].id],
    });
    const narrowed = readOutlineScoreMappings(folder)!;
    expect(narrowed.items[0]).toMatchObject({
      decision: patch.decision,
      status: "chapter_excluded",
    });
    expect(() => saveOutlineScoreMapping(folder, patch)).toThrow("已变化");
    const excluded = readOutlineSelection(folder);
    expect(excluded).toMatchObject({
      confirmation: firstSelection,
      needsReview: true,
    });
    expect(excluded.review?.blockingScoreIds).toEqual([item.scoreId]);
    expect(() =>
      confirmOutlineSelection(folder, excluded.review!.reviewKey),
    ).toThrow("未覆盖");
    const current = { ...patch, basisKey: narrowed.basisKey };
    expect(() => saveOutlineScoreMapping(folder, current)).toThrow("已选");
    expect(() =>
      saveOutlineScoreMapping(folder, {
        ...current,
        decision: { kind: "not_applicable", reason: " " },
      }),
    ).toThrow("理由");
    saveOutlineScoreMapping(folder, {
      ...current,
      decision: { kind: "not_applicable", reason: "  经人工复核不适用  " },
    });
    expect(readOutlineScoreMappings(folder)?.items[0]).toMatchObject({
      decision: { kind: "not_applicable", reason: "经人工复核不适用" },
      status: "not_applicable",
    });
    const reviewedExemption = readOutlineSelection(folder).review!;
    expect(reviewedExemption.blockingScoreIds).toEqual([]);
    saveOutlineScoreMapping(folder, {
      ...current,
      decision: { kind: "not_applicable", reason: "范围说明已重新核对。" },
    });
    expect(() =>
      confirmOutlineSelection(folder, reviewedExemption.reviewKey),
    ).toThrow("已变化");
    const secondSelection = confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    expect(secondSelection.id).not.toBe(firstSelection.id);
    expect(secondSelection.snapshot.coverage[0].decision).toEqual({
      kind: "not_applicable",
      reason: "范围说明已重新核对。",
    });
    saveOutlineScoreMapping(folder, { ...current, decision: null });
    expect(readOutlineScoreMappings(folder)?.items[0]).toMatchObject({
      decision: null,
      status: "unmapped",
    });
    saveOutlineDraft(folder, draftRequest);
    saveOutlineScoreMapping(folder, patch);
    const beforeRevision = readOutlineDraft(folder);

    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      expect(
        db.prepare("SELECT count(*) AS n FROM outline_confirmation").get()?.n,
      ).toBe(2);
      const original = db
        .prepare("SELECT snapshot_json FROM outline_confirmation WHERE id=?")
        .get(firstSelection.id);
      expect(JSON.parse(String(original?.snapshot_json))).toEqual(
        firstSelection.snapshot,
      );
      expect(
        db.prepare("SELECT count(*) AS n FROM analysis_confirmation").get()?.n,
      ).toBe(1);
      expect(
        JSON.parse(
          String(
            db
              .prepare("SELECT result_versions FROM analysis_confirmation")
              .get()?.result_versions,
          ),
        ),
      ).toEqual(versions);
    } finally {
      db.close();
    }
    runProjectInfo(folder, version, () => []);
    expect(readOutlineDraft(folder)).toEqual({
      ...beforeRevision,
      needsReview: true,
    });
    expect(readOutlineScoreMappings(folder)).toBeNull();
    expect(readOutlineSelection(folder)).toEqual({
      review: null,
      confirmation: secondSelection,
      needsReview: true,
    });
    expect(() => confirmOutlineSelection(folder, reviewed.reviewKey)).toThrow(
      "已变化",
    );
    expect(() => saveOutlineScoreMapping(folder, patch)).toThrow("已变化");
    expect(() => saveOutlineDraft(folder, draftRequest)).toThrow("确认");
    expect(technicalScores(folder).confirmedAt).toBeUndefined();
    expect(() => outlineCandidates(folder, version, confirmedAt)).toThrow(
      "确认",
    );
    expect(status()).toBe("in_progress");
    expect(confirm).toThrow("必选");
    runProjectInfo(folder, pending);
    expect(confirm).toThrow("版本");
    expected.versions.projectInfo = 3;
    confirm();
    const collision = new DatabaseSync(join(folder, "project.db"));
    try {
      collision
        .prepare(
          "UPDATE analysis_confirmation SET confirmed_at=? WHERE scope_version=?",
        )
        .run(confirmedAt, version);
    } finally {
      collision.close();
    }
    const nextConfirmation = technicalScores(folder);
    expect(nextConfirmation.confirmedAt).toBe(confirmedAt);
    expect(nextConfirmation.analysisRevision).not.toBe(
      draftRequest.analysisRevision,
    );
    expect(readOutlineDraft(folder)?.needsReview).toBe(true);
    expect(() => saveOutlineDraft(folder, draftRequest)).toThrow("确认");
    saveOutlineDraft(folder, {
      ...draftRequest,
      analysisRevision: nextConfirmation.analysisRevision!,
      candidateIds: [candidates[0].id],
    });
    expect(readOutlineDraft(folder)).toMatchObject({
      chapters: [candidates[0]],
      needsReview: false,
    });
    expect(readOutlineScoreMappings(folder)?.items[0].status).toBe("unmapped");
    const request = {
      key: "projectInfo",
      scopeVersion: version,
      resultVersion: 3,
      state: "not_mentioned",
      reason: "核对招标公告第 2 节，仅列联系人。",
    } as const;
    expect(() =>
      saveManualConclusion(folder, { ...request, reason: "   " }),
    ).toThrow("依据");
    saveManualConclusion(folder, request);
    saveManualConclusion(folder, request);
    expect(projectInfo(folder).result).toMatchObject({
      version: 4,
      manual: { state: "not_mentioned", reason: request.reason },
      fields: [],
    });
    expect(status()).toBe("awaiting_confirmation");
    expect(confirm).toThrow("版本");
    expected.versions.projectInfo = 4;
    confirm();
    runProjectInfo(folder, pending);
    expect(projectInfo(folder).result?.version).toBe(4);
    expect(() => runProjectInfo(folder, version)).toThrow("替换");
    expect(() =>
      saveManualConclusion(folder, { ...request, state: "not_applicable" }),
    ).toThrow("版本");
    saveManualConclusion(folder, {
      ...request,
      resultVersion: 4,
      state: "not_applicable",
      reason: "本标段使用独立项目编号。",
    });
    expect(() =>
      runProjectInfo(folder, { scopeVersion: version, replaceVersion: 4 }),
    ).toThrow("版本");
    runProjectInfo(folder, { scopeVersion: version, replaceVersion: 5 });
    expect(projectInfo(folder).result).toMatchObject({
      version: 6,
      manual: undefined,
    });
    saveManualConclusion(folder, { ...request, resultVersion: 6 });
    expected.versions.projectInfo = 7;
    confirm();
    confirmScope(folder, scope.revision, scope.candidates[0].id);
    expect(technicalScores(folder).confirmedAt).toBeUndefined();
    expect(() => outlineCandidates(folder, version, confirmedAt)).toThrow(
      "确认",
    );
    expect(status()).toBe("stale");
    expect(confirm).toThrow("范围");
    expected.scopeVersion = confirmRange(folder, previewRange(folder).token);
    expect(() => runProjectInfo(folder, pending)).toThrow("范围");
    runProjectInfo(folder, {
      scopeVersion: expected.scopeVersion,
      pendingOnly: true,
    });
    expect(projectInfo(folder).result?.version).toBe(7);
    expect(confirm).toThrow("必选");
    expect(() =>
      saveManualConclusion(folder, { ...request, resultVersion: 7 }),
    ).toThrow("范围");
    const nextBatch = {
      scopeVersion: expected.scopeVersion,
      pendingOnly: true,
    } as const;
    runAnalysis(folder, "projectOverview", nextBatch, () => {
      throw new Error("原文缺少概述");
    });
    runDelivery(folder, nextBatch);
    expect(projectOverview(folder).result?.error).toBe("原文缺少概述");
    expect(delivery(folder).result?.scopeVersion).toBe(nextBatch.scopeVersion);
    runProjectOverview(folder, nextBatch);
    expect(projectOverview(folder).result?.error).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
