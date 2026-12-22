import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
  OutlineCandidate,
  OutlineDraftChapter,
} from "@chengtou/contracts";
import { confirmAnalysis } from "../../../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../../../apps/desktop/src/main/modules/project/bid-scopes";
import { runDelivery } from "../../../apps/desktop/src/main/delivery";
import { outlineCandidates } from "../../../apps/desktop/src/main/modules/outline/outline-candidates";
import { runProjectInfo } from "../../../apps/desktop/src/main/modules/project/project-info";
import { runProjectOverview } from "../../../apps/desktop/src/main/modules/project/project-overview";
import { importSource } from "../../../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../../../apps/desktop/src/main/projects";
import { runPurchaser } from "../../../apps/desktop/src/main/modules/analysis/purchaser";
import { runResponseRequirements } from "../../../apps/desktop/src/main/response-requirements";
import { convertSource } from "../../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  runTechnicalScores,
  technicalScores,
} from "../../../apps/desktop/src/main/modules/outline/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../../../apps/desktop/src/main/modules/project/working-range";

/**
 * 测试用：把原文候选转成草稿章节。
 *
 * 显式给「通用 + AI 写作」，不用标题猜属性——评分映射的用例要能稳定挂到这些章节上，
 * 不能让样本里的章节标题影响属性判定。
 */
export function draftChapters(
  candidates: OutlineCandidate[],
): OutlineDraftChapter[] {
  return candidates.map(({ id, title }) => ({
    id,
    title,
    contentMode: "ai",
    attribute: "general",
  }));
}

/** 建一个已确认招标解析的项目，供目录编辑用例直接拿到候选。 */
export async function prepareOutlineBasis() {
  const root = mkdtempSync(join(tmpdir(), "bid-outline-edit-"));
  const store = new ProjectStore(root);
  const { id } = store.create("目录编辑");
  const folder = store.projectFolder(id);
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
    runProjectInfo,
    runProjectOverview,
    runPurchaser,
    runTechnicalScores,
    runResponseRequirements,
  ])
    run(folder, version);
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
  const { confirmedAt, analysisRevision } = technicalScores(folder);
  const candidates = outlineCandidates(folder, version, confirmedAt!);
  return {
    store,
    id,
    folder,
    version,
    confirmedAt: confirmedAt!,
    analysisRevision: analysisRevision!,
    candidates,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
