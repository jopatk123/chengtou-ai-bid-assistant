import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import {
  previewDraftExport,
  freezeDraftExport,
  readFrozenDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import mammoth from "mammoth";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
  saveSectionBodyEdit,
  readSectionDraft,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import type { DeliveryField } from "@chengtou/contracts";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { outlineCandidates } from "../../apps/desktop/src/main/modules/outline/outline-candidates";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/modules/outline/outline-draft";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { draftChapters } from "./support/outline";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  projectScopes,
  confirmScope,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  previewRange,
  confirmRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import {
  confirmAnalysis,
  saveManualConclusion,
  runAnalysis,
} from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  runProjectInfo,
  projectInfo,
} from "../../apps/desktop/src/main/modules/project/project-info";
import {
  projectOverview,
  runProjectOverview,
} from "../../apps/desktop/src/main/modules/project/project-overview";
import { runPurchaser } from "../../apps/desktop/src/main/modules/analysis/purchaser";
import {
  runTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/modules/outline/technical-scores";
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
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertSource(folder, sourceId);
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
      expectedVersion: 0,
      chapters: draftChapters([candidates[1], candidates[0]]),
    };
    expect(() =>
      saveOutlineDraft(folder, {
        ...draftRequest,
        chapters: draftChapters([candidates[0], candidates[0]]),
      }),
    ).toThrow("两次");
    expect(
      saveOutlineDraft(folder, { ...draftRequest, chapters: [] }),
    ).toMatchObject({ status: "saved", draft: { version: 1, chapters: [] } });
    const emptyReview = readOutlineSelection(folder).review!;
    expect(() =>
      confirmOutlineSelection(folder, emptyReview.reviewKey),
    ).toThrow("至少");
    expect(readOutlineSelection(folder).confirmation).toBeNull();
    const emptyDraft = readOutlineDraft(folder);
    expect(saveOutlineDraft(folder, draftRequest)).toEqual({
      status: "conflict",
      draft: emptyDraft,
    });
    expect(readOutlineDraft(folder)).toEqual(emptyDraft);
    expect(
      saveOutlineDraft(folder, { ...draftRequest, expectedVersion: 1 }),
    ).toMatchObject({
      status: "saved",
      // 保存按提交顺序落库：顺序由用户在目录里决定，不按原文候选顺序重排。
      draft: { version: 2, chapters: [candidates[1], candidates[0]] },
    });
    expect(
      saveOutlineDraft(folder, { ...draftRequest, expectedVersion: 1 }),
    ).toEqual({ status: "saved", draft: readOutlineDraft(folder) });
    const reopened = new ProjectStore(root);
    const mainV12Draft = readOutlineDraft(folder);
    const mainV12 = new DatabaseSync(join(folder, "project.db"));
    try {
      mainV12.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; DROP TABLE outline_confirmation; DROP TABLE outline_score_mapping; PRAGMA user_version=12",
      );
    } finally {
      mainV12.close();
    }
    expect(reopened.list().map((project) => project.id)).toContain(id);
    reopened.open(id);
    expect(readOutlineDraft(folder)).toEqual(mainV12Draft);
    expect(readOutlineScoreMappings(folder)?.items[0].status).toBe("unmapped");
    const legacy = new DatabaseSync(join(folder, "project.db"));
    try {
      legacy.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; DROP TABLE outline_confirmation; DROP TABLE outline_score_mapping; ALTER TABLE outline_draft DROP COLUMN version; ALTER TABLE outline_draft DROP COLUMN analysis_revision; PRAGMA user_version=10",
      );
    } finally {
      legacy.close();
    }
    reopened.open(id);
    const savedDraft = readOutlineDraft(reopened.projectFolder(id));
    expect(savedDraft).toMatchObject({
      scopeVersion: version,
      analysisConfirmedAt: confirmedAt,
      analysisRevision: draftRequest.analysisRevision,
      version: 1,
      chapters: [candidates[1], candidates[0]],
      needsReview: false,
    });
    saveOutlineDraft(folder, draftRequest);
    expect(readOutlineDraft(folder)).toEqual(savedDraft);
    expect(() =>
      saveOutlineDraft(folder, {
        ...draftRequest,
        chapters: [
          {
            id: "未知章节",
            title: "未知",
            contentMode: "ai",
            attribute: "general",
          },
        ],
      }),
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
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; DROP TABLE outline_confirmation; ALTER TABLE outline_draft DROP COLUMN version; PRAGMA user_version=12",
      );
    } finally {
      previousSchema.close();
    }
    reopened.open(id);
    const reviewed = readOutlineSelection(folder).review!;
    expect(reviewed.blockingScoreIds).toEqual([]);
    const firstSelection = confirmOutlineSelection(folder, reviewed.reviewKey);
    expect(firstSelection.snapshot.chapters).toMatchObject([
      {
        id: candidates[1].id,
        title: "应急修复方案",
        attribute: "general",
        contentMode: "ai",
      },
      {
        id: candidates[0].id,
        title: "巡检实施方案",
        attribute: "general",
        contentMode: "ai",
      },
    ]);
    const v13 = new DatabaseSync(join(folder, "project.db"));
    try {
      v13.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; PRAGMA user_version=13",
      );
    } finally {
      v13.close();
    }
    reopened.open(id);
    const fact = readServicePeriod(folder);
    expect(fact.confirmation).toBeNull();
    expect(fact.review).toMatchObject({
      status: "ready",
      fact: {
        key: "service_period",
        scopeVersion: version,
        analysisResultVersion: 1,
        value: "自开工通知之日起十二个月",
        source: { fileId: sourceId, generation: 1, ordinal: 6, row: 2 },
      },
    });
    if (fact.review.status === "ready")
      expect(fact.review.fact.outlineConfirmationId).toBeUndefined();
    if (fact.review.status !== "ready") throw new Error("预期有唯一的服务期限");
    const originalFactKey = fact.review.reviewKey;
    expect(fact.review.fact.source).not.toHaveProperty("block");
    expect(() => confirmServicePeriod(folder, "f".repeat(64))).toThrow(
      "已变化",
    );
    const writingChapter = candidates[1];
    expect(readSectionDraft(folder, writingChapter.id).review.status).toBe(
      "fact_required",
    );
    const confirmedFact = confirmServicePeriod(folder, originalFactKey);
    expect(confirmServicePeriod(folder, originalFactKey)).toEqual(
      confirmedFact,
    );
    expect(readServicePeriod(reopened.projectFolder(id))).toEqual({
      ...fact,
      confirmation: confirmedFact,
    });
    const v14 = new DatabaseSync(join(folder, "project.db"));
    try {
      v14.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; PRAGMA user_version=14",
      );
    } finally {
      v14.close();
    }
    reopened.open(id);
    const section = readSectionDraft(folder, writingChapter.id);
    expect(section).toMatchObject({
      review: { status: "ready" },
      candidate: null,
      adopted: null,
    });
    expect(readSectionDraft(folder, "别的章节").review.status).toBe(
      "chapter_excluded",
    );
    if (section.review.status !== "ready") throw new Error("预期写作依据有效");
    const writingKey = section.review.basisKey;
    expect(() =>
      generateSectionCandidate(folder, writingChapter.id, "旧依据"),
    ).toThrow("已变化");
    const candidate = generateSectionCandidate(
      folder,
      writingChapter.id,
      writingKey,
    );
    expect(candidate).toMatchObject({
      chapterId: writingChapter.id,
      chapterTitle: writingChapter.title,
      origin: "local_service_period",
      outlineConfirmationId: firstSelection.id,
      factConfirmationId: confirmedFact.id,
      source: confirmedFact.fact.source,
      paragraphs: ["本项目服务期限：自开工通知之日起十二个月"],
    });
    expect(
      generateSectionCandidate(folder, writingChapter.id, writingKey),
    ).toEqual(candidate);
    expect(readSectionDraft(folder, writingChapter.id).adopted).toBeNull();
    expect(previewDraftExport(folder)).toMatchObject({
      status: "no_current_body",
      chapters: [{ status: "missing" }, { status: "missing" }],
    });
    expect(() => freezeDraftExport(folder, "a".repeat(64))).toThrow("预检");

    expect(() =>
      adoptSectionCandidate(folder, candidates[0].id, candidate.id),
    ).toThrow("当前章节");
    const originalAdoption = adoptSectionCandidate(
      folder,
      writingChapter.id,
      candidate.id,
    );
    const v15 = new DatabaseSync(join(folder, "project.db"));
    try {
      v15.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; PRAGMA user_version=15",
      );
      v15.prepare("UPDATE project SET name=?").run("草稿核对 <A&B>");
    } finally {
      v15.close();
    }
    reopened.open(id);
    const exportPreview = previewDraftExport(folder);
    if (exportPreview.status !== "ready") throw new Error("预期有可导出的正文");
    // 导出快照按目录顺序排列（草稿里第一章是应急修复方案）。
    expect(exportPreview.snapshot.chapters).toMatchObject([
      {
        title: "应急修复方案",
        status: "ready",
        adoptedId: originalAdoption.id,
      },
      { title: "巡检实施方案", status: "missing" },
    ]);
    const lockedDraft = freezeDraftExport(folder, exportPreview.reviewKey);
    expect(freezeDraftExport(folder, exportPreview.reviewKey)).toEqual(
      lockedDraft,
    );
    const docx = await renderFrozenDraftExport(folder, lockedDraft.id);
    const extracted = (await mammoth.extractRawText({ buffer: docx })).value;
    expect(extracted).toContain("技术标草稿");
    expect(extracted).toContain("草稿核对 <A&B>");
    expect(extracted).toContain("【待填写】本章尚无采用的正文。");
    expect(extracted).toContain("本项目服务期限：自开工通知之日起十二个月");
    expect(extracted).toContain("块 6 · 行 2");
    expect((await readDraftExportPage(folder)).latest).toBeNull();
    await Promise.all([
      publishDraftExport(folder, exportPreview.reviewKey),
      publishDraftExport(folder, exportPreview.reviewKey),
    ]);
    const exported = await readDraftExportPage(folder);
    expect(exported.latest).toMatchObject({
      id: lockedDraft.id,
      fileStatus: "verified",
      isCurrent: true,
      placeholders: 1,
    });
    expect(exported.latest?.words).toBeGreaterThan(0);
    const savedPath = await verifiedDraftExportPath(folder, lockedDraft.id);
    expect(readFileSync(savedPath)).toEqual(docx);
    writeFileSync(savedPath, "用户手工修改的副本");
    expect((await readDraftExportPage(folder)).latest?.fileStatus).toBe(
      "changed",
    );
    await expect(
      verifiedDraftExportPath(folder, lockedDraft.id),
    ).rejects.toThrow("已被修改");
    await expect(
      publishDraftExport(folder, exportPreview.reviewKey),
    ).rejects.toThrow("未覆盖");
    expect(readFileSync(savedPath, "utf8")).toBe("用户手工修改的副本");
    rmSync(savedPath);
    expect((await readDraftExportPage(folder)).latest?.fileStatus).toBe(
      "missing",
    );
    await publishDraftExport(folder, exportPreview.reviewKey);
    expect(readFileSync(savedPath)).toEqual(docx);
    const v17 = new DatabaseSync(join(folder, "project.db"));
    try {
      v17.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; PRAGMA user_version=17",
      );
    } finally {
      v17.close();
    }
    reopened.open(id);
    expect((await readDraftExportPage(folder)).latest?.fileStatus).toBe(
      "verified",
    );
    const dotV18 = new DatabaseSync(join(folder, "project.db"));
    try {
      dotV18.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; ALTER TABLE outline_draft DROP COLUMN version; PRAGMA user_version=18",
      );
    } finally {
      dotV18.close();
    }
    expect(reopened.list().map((project) => project.id)).toContain(id);
    expect(reopened.open(id)?.steps.writing).toBe("in_progress");
    expect(readOutlineDraft(folder)).toEqual(savedDraft);
    expect((await readDraftExportPage(folder)).latest?.fileStatus).toBe(
      "verified",
    );
    const originalBodyId = originalAdoption.body.id;
    const writeBody = (expectedBodyId: string, paragraphs: string[]) =>
      saveSectionBodyEdit(folder, writingChapter.id, {
        expectedBodyId,
        paragraphs,
      });
    expect(writeBody(originalBodyId, originalAdoption.body.paragraphs)).toEqual(
      originalAdoption,
    );
    expect(() => writeBody(originalBodyId, [" "])).toThrow("不能为空");
    expect(() =>
      writeBody(originalBodyId, ["不合法" + String.fromCharCode(1)]),
    ).toThrow("无法写入 Word");
    const firstEdit = writeBody(originalBodyId, [
      "人工核对：按原服务期限安排巡检。",
    ]);
    expect(() => writeBody(originalBodyId, ["尝试覆盖旧版本"])).toThrow(
      "版本已变化",
    );
    const editedAdoption = writeBody(firstEdit.body.id, [
      "人工正文：核对 A&B <排期>。",
      "保留服务期限及原文参照。",
    ]);
    expect(editedAdoption.candidate).toEqual(originalAdoption.candidate);
    expect(editedAdoption.body.origin).toBe("manual");
    expect(editedAdoption.body.id).not.toBe(originalBodyId);
    const editDb = new DatabaseSync(join(folder, "project.db"), {
      readOnly: true,
    });
    try {
      expect(
        editDb
          .prepare(
            "SELECT parent_body_id FROM section_body_edit ORDER BY sequence",
          )
          .all(),
      ).toEqual([
        { parent_body_id: originalBodyId },
        { parent_body_id: firstEdit.body.id },
      ]);
    } finally {
      editDb.close();
    }
    reopened.open(id);
    expect(
      readSectionDraft(reopened.projectFolder(id), writingChapter.id).adopted,
    ).toEqual(editedAdoption);
    const editedExport = previewDraftExport(folder);
    if (editedExport.status !== "ready") throw new Error("预期导出修订正文");
    expect(editedExport.reviewKey).not.toBe(exportPreview.reviewKey);
    // 应急修复方案现在是第一章（目录顺序）。
    expect(editedExport.snapshot.chapters[0]).toMatchObject({
      adoptedId: originalAdoption.id,
      bodyVersionId: editedAdoption.body.id,
      paragraphs: editedAdoption.body.paragraphs,
    });
    expect(() => freezeDraftExport(folder, exportPreview.reviewKey)).toThrow(
      "已变化",
    );
    const revised = freezeDraftExport(folder, editedExport.reviewKey);
    const editedBytes = await renderFrozenDraftExport(folder, revised.id);
    expect(
      (await mammoth.extractRawText({ buffer: editedBytes })).value,
    ).toContain("人工正文：核对 A&B <排期>。");
    expect(
      (await mammoth.extractRawText({ buffer: editedBytes })).value,
    ).toContain("原草稿依据");
    expect(await renderFrozenDraftExport(folder, lockedDraft.id)).toEqual(docx);

    // 导出按目录顺序写章节标题。
    expect(extracted.indexOf("应急修复方案")).toBeLessThan(
      extracted.indexOf("巡检实施方案"),
    );

    expect(
      adoptSectionCandidate(folder, writingChapter.id, candidate.id),
    ).toEqual(editedAdoption);
    reopened.open(id);
    expect(
      readSectionDraft(reopened.projectFolder(id), writingChapter.id),
    ).toMatchObject({
      candidate,
      adopted: editedAdoption,
      candidateNeedsReview: false,
      adoptedNeedsReview: false,
    });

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
      expectedVersion: savedDraft!.version,
      chapters: draftChapters([candidates[1]]),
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
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: confirmedFact,
      needsReview: false,
      review: { status: "ready" },
    });
    expect(confirmServicePeriod(folder, originalFactKey)).toEqual(
      confirmedFact,
    );
    expect(readSectionDraft(folder, writingChapter.id)).toMatchObject({
      review: { status: "outline_required" },
      candidate,
      adopted: editedAdoption,
      candidateNeedsReview: true,
      adoptedNeedsReview: true,
    });
    expect(() =>
      writeBody(editedAdoption.body.id, ["不能改写待复核正文"]),
    ).toThrow("当前目录");
    expect(() =>
      adoptSectionCandidate(folder, writingChapter.id, candidate.id),
    ).toThrow("依赖版本");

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
    const refreshedFact = readServicePeriod(folder);
    expect(refreshedFact).toMatchObject({
      confirmation: confirmedFact,
      needsReview: false,
      review: { status: "ready" },
    });
    expect(confirmServicePeriod(folder, originalFactKey)).toEqual(
      confirmedFact,
    );

    expect(readSectionDraft(folder, writingChapter.id).review.status).toBe(
      "ready",
    );
    if (refreshedFact.review.status !== "ready")
      throw new Error("预期服务期限仍有效");
    const nextSection = readSectionDraft(folder, writingChapter.id);
    if (nextSection.review.status !== "ready")
      throw new Error("预期写作依据已更新");
    const nextCandidate = generateSectionCandidate(
      folder,
      writingChapter.id,
      nextSection.review.basisKey,
    );
    expect(nextCandidate.factConfirmationId).toBe(confirmedFact.id);
    expect(nextCandidate.id).not.toBe(candidate.id);
    expect(() =>
      adoptSectionCandidate(folder, writingChapter.id, candidate.id),
    ).toThrow("依赖版本");
    expect(readSectionDraft(folder, writingChapter.id)).toMatchObject({
      adopted: editedAdoption,
      adoptedNeedsReview: true,
      candidateNeedsReview: false,
    });
    const nextAdoption = adoptSectionCandidate(
      folder,
      writingChapter.id,
      nextCandidate.id,
      editedAdoption.body.id,
    );
    expect(nextAdoption.id).not.toBe(originalAdoption.id);
    expect(readSectionDraft(folder, writingChapter.id)).toMatchObject({
      adopted: nextAdoption,
      adoptedNeedsReview: false,
    });
    expect(() => freezeDraftExport(folder, exportPreview.reviewKey)).toThrow(
      "已变化",
    );
    expect((await readDraftExportPage(folder)).latest).toMatchObject({
      id: lockedDraft.id,
      isCurrent: false,
      fileStatus: "verified",
    });
    const newerExport = previewDraftExport(folder);
    expect(newerExport).toMatchObject({
      status: "ready",
      snapshot: { chapters: [{ status: "ready", adoptedId: nextAdoption.id }] },
    });
    reopened.open(id);
    expect(
      readFrozenDraftExport(reopened.projectFolder(id), lockedDraft.id),
    ).toEqual(lockedDraft);
    expect(
      await renderFrozenDraftExport(reopened.projectFolder(id), lockedDraft.id),
    ).toEqual(docx);

    expect(secondSelection.snapshot.coverage[0].decision).toEqual({
      kind: "not_applicable",
      reason: "范围说明已重新核对。",
    });
    saveOutlineScoreMapping(folder, { ...current, decision: null });
    expect(readOutlineScoreMappings(folder)?.items[0]).toMatchObject({
      decision: null,
      status: "unmapped",
    });
    saveOutlineDraft(folder, {
      ...draftRequest,
      expectedVersion: readOutlineDraft(folder)!.version,
    });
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
      expectedVersion: beforeRevision!.version,
      analysisRevision: nextConfirmation.analysisRevision!,
      chapters: draftChapters([candidates[0]]),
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

test.each([
  { label: "缺失", count: 0, expectedStatus: "not_found" },
  { label: "多处候选", count: 2, expectedStatus: "ambiguous" },
])(
  "服务期限状态 $label 不会生成默认的确认值",
  async ({ count, expectedStatus }) => {
    const root = mkdtempSync(join(tmpdir(), "bid-fact-"));
    try {
      const store = new ProjectStore(root);
      const { id } = store.create("事实核对");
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
        runTechnicalScores,
        runResponseRequirements,
      ])
        run(folder, scopeVersion);
      runDelivery(folder, scopeVersion);
      const sourceFields = delivery(folder).result!.fields;
      const [original] = sourceFields;
      const multiple: DeliveryField[] = [
        original,
        { ...original, label: "运维服务期", value: "自验收之日起六个月" },
      ];
      runAnalysis(folder, "deliveryAndServiceRequirements", scopeVersion, () =>
        count === 0 ? sourceFields.slice(1) : multiple,
      );
      confirmAnalysis(folder, {
        scopeVersion,
        versions: {
          projectInfo: 1,
          projectOverview: 1,
          partAInfo: 1,
          techRequirements: 1,
          deliveryAndServiceRequirements: 2,
          responseFileRequirements: 1,
        },
      });
      expect(readServicePeriod(folder).review.status).toBe(expectedStatus);
      expect(readOutlineSelection(folder).confirmation).toBeNull();
      const { confirmedAt, analysisRevision } = technicalScores(folder);
      const [chapter] = outlineCandidates(folder, scopeVersion, confirmedAt!);
      saveOutlineDraft(folder, {
        scopeVersion,
        analysisConfirmedAt: confirmedAt!,
        analysisRevision: analysisRevision!,
        expectedVersion: 0,
        chapters: draftChapters([chapter]),
      });
      const mappings = readOutlineScoreMappings(folder)!;
      for (const item of mappings.items)
        saveOutlineScoreMapping(folder, {
          basisKey: mappings.basisKey,
          scoreId: item.scoreId,
          decision: { kind: "chapter", chapterId: chapter.id },
        });
      confirmOutlineSelection(
        folder,
        readOutlineSelection(folder).review!.reviewKey,
      );
      const state = readServicePeriod(folder);
      expect(state.review.status).toBe(expectedStatus);
      if (state.review.status === "ambiguous")
        expect(state.review.candidates.map(({ value }) => value)).toEqual(
          multiple.map(({ value }) => value),
        );
      expect(state.confirmation).toBeNull();
      expect(() => confirmServicePeriod(folder, "a".repeat(64))).toThrow(
        "唯一",
      );
      if (state.review.status === "ambiguous") {
        const second = state.review.candidates[1];
        const saved = confirmServicePeriod(folder, second.reviewKey);
        expect(saved.fact.value).toBe(second.value);
        expect(readServicePeriod(folder)).toMatchObject({
          confirmation: saved,
          needsReview: false,
        });
        expect(confirmServicePeriod(folder, second.reviewKey).id).toBe(
          saved.id,
        );
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
