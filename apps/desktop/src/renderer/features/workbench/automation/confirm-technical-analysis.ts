import {
  technicalAnalysisKeys,
  type AnalysisConfirmation,
  type DeliveryState,
  type ProjectInfoState,
  type PurchaserState,
  type SourcedTextState,
  type TechnicalAnalysisKey,
  type TechnicalScoreState,
} from "@chengtou/contracts";
import {
  findingRows,
  isMissing,
  reportChecks,
} from "../steps/analysis/report-checks";
import type {
  DraftProgress,
  TechnicalDraftProjects,
} from "./technical-draft-host";
import {
  rethrowDraftError,
  stop,
  throwIfAborted,
} from "./technical-draft-stop";

export const ANALYSIS_TITLES: Record<TechnicalAnalysisKey, string> = {
  projectInfo: "项目信息",
  projectOverview: "项目概述",
  partAInfo: "甲方信息",
  techRequirements: "技术评分要求",
  deliveryAndServiceRequirements: "交货和服务要求",
  responseFileRequirements: "响应文件要求",
};

type AnalysisResult = {
  version: number;
  scopeVersion: number;
  error?: string;
  manual?: { state: "not_mentioned" | "not_applicable"; reason: string };
  userEdited?: boolean;
} | null;

export type AnalysisBundle = {
  projectInfo: ProjectInfoState;
  technicalScores: TechnicalScoreState;
  projectOverview: SourcedTextState;
  responseRequirements: SourcedTextState;
  purchaser: PurchaserState;
  delivery: DeliveryState;
};

export type ConfirmedAnalysis = {
  scopeVersion: number;
  confirmedAt: string;
  analysisRevision: string;
};

function resultOf(
  bundle: AnalysisBundle,
  key: TechnicalAnalysisKey,
): AnalysisResult {
  switch (key) {
    case "projectInfo":
      return bundle.projectInfo.result;
    case "projectOverview":
      return bundle.projectOverview.result;
    case "partAInfo":
      return bundle.purchaser.result;
    case "techRequirements":
      return bundle.technicalScores.result;
    case "deliveryAndServiceRequirements":
      return bundle.delivery.result;
    case "responseFileRequirements":
      return bundle.responseRequirements.result;
  }
}

function settled(result: AnalysisResult, scope: number) {
  return (
    !!result &&
    result.scopeVersion === scope &&
    (result.manual?.state === "not_mentioned" ||
      result.manual?.state === "not_applicable" ||
      !result.error)
  );
}

export async function loadAnalysisBundle(
  api: TechnicalDraftProjects,
  projectId: string,
): Promise<AnalysisBundle> {
  const [
    projectInfo,
    technicalScores,
    projectOverview,
    responseRequirements,
    purchaser,
    delivery,
  ] = await Promise.all([
    api.projectInfo(projectId),
    api.technicalScores(projectId),
    api.projectOverview(projectId),
    api.responseRequirements(projectId),
    api.purchaser(projectId),
    api.delivery(projectId),
  ]);
  return {
    projectInfo,
    technicalScores,
    projectOverview,
    responseRequirements,
    purchaser,
    delivery,
  };
}

function confirmationBasis(
  scores: TechnicalScoreState,
  scopeVersion: number,
): ConfirmedAnalysis | null {
  if (
    !scores.confirmedAt ||
    !scores.analysisRevision ||
    scores.lockedVersion !== scopeVersion
  )
    return null;
  return {
    scopeVersion,
    confirmedAt: scores.confirmedAt,
    analysisRevision: scores.analysisRevision,
  };
}

function blockUnresolvedFindings(
  bundle: AnalysisBundle,
  scope: number,
  findings: Parameters<typeof findingRows>[2],
) {
  const unresolved = findingRows(bundle, scope, findings).filter(
    (row) => row.kind === "内容冲突" || row.kind === "风险与疑点",
  );
  if (!unresolved.length) return;
  const sample = unresolved[0];
  stop(
    (sample.kind === "内容冲突"
      ? "招标解析存在内容冲突，自动制作不会覆盖。请到招标解析核对「"
      : "招标解析仍有待处理的风险或疑点，需要人工决定。请到招标解析查看「") +
      sample.f.label +
      "」后再继续。",
  );
}

export async function confirmTechnicalAnalysis(
  api: TechnicalDraftProjects,
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
): Promise<ConfirmedAnalysis> {
  throwIfAborted(signal);
  report("正在核对招标解析…");
  const bundle = await loadAnalysisBundle(api, projectId);
  const scopeVersion = bundle.projectInfo.lockedVersion;
  if (!scopeVersion)
    stop("请先锁定投标范围后再自动制作技术草稿。可到导入招标文件确认范围。");

  const current = confirmationBasis(bundle.technicalScores, scopeVersion);
  if (current) {
    report("招标解析已确认，跳过。");
    return current;
  }

  const pending: string[] = [];
  const decisions: string[] = [];
  for (const key of technicalAnalysisKeys) {
    const result = resultOf(bundle, key);
    const title = ANALYSIS_TITLES[key];
    if (!result || result.scopeVersion !== scopeVersion) {
      pending.push(title);
      continue;
    }
    if (settled(result, scopeVersion)) continue;
    if (isMissing(result.error))
      decisions.push(
        title + "未找到明确原文，请到招标解析确认未提及或补录后再继续。",
      );
    else
      decisions.push(
        title + "解析失败，请到招标解析核对原文后重新解析，再继续自动制作。",
      );
  }
  if (pending.length)
    stop(
      "请先完成六项本地解析后再自动制作。未完成：" + pending.join("、") + "。",
    );
  if (decisions.length) stop(decisions[0]);

  const warningTexts = new Set(
    bundle.technicalScores.result?.scopeVersion === scopeVersion
      ? (bundle.technicalScores.warnings ?? [])
      : [],
  );
  let findings: Parameters<typeof findingRows>[2] = [];
  try {
    const tender = await api.tenderState(projectId, scopeVersion);
    if (tender.progress)
      stop("智能解析正在运行，请等待完成或取消后再试。自动制作不会并行抢跑。");
    findings = tender.report?.findings ?? [];
  } catch (error) {
    rethrowDraftError(error, "无法读取智能解析报告，请到招标解析刷新后再试。");
  }
  const conflicts = reportChecks(bundle, scopeVersion, findings).filter(
    (issue) => !warningTexts.has(issue.message),
  );
  if (conflicts.length)
    stop(
      conflicts[0].message +
        "自动制作不会覆盖冲突项，请到招标解析核对后再确认。",
    );
  blockUnresolvedFindings(bundle, scopeVersion, findings);

  const versions = Object.fromEntries(
    technicalAnalysisKeys.map((key) => {
      const version = resultOf(bundle, key)?.version;
      if (version === undefined)
        stop("必选解析尚未完成或版本已变化，请到招标解析重新核对。");
      return [key, version];
    }),
  ) as AnalysisConfirmation["versions"];

  throwIfAborted(signal);
  report("正在确认招标解析…");
  try {
    await api.confirmAnalysis(projectId, { scopeVersion, versions });
  } catch (error) {
    rethrowDraftError(
      error,
      "确认解析未完成，请核对最新范围和六项解析结果后重试。",
    );
  }
  throwIfAborted(signal);
  const scores = await api.technicalScores(projectId);
  const confirmed = confirmationBasis(scores, scopeVersion);
  if (!confirmed) stop("解析确认后状态已变化，请到招标解析刷新后重试。");
  report("已确认招标解析。");
  return confirmed;
}
