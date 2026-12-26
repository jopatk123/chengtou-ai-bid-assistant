import { adoptTechnicalOutline } from "./adopt-technical-outline";
import { confirmTechnicalAnalysis } from "./confirm-technical-analysis";
import {
  confirmTechnicalPeriod,
  periodKindOf,
} from "./confirm-technical-period";
import { periodNoun } from "@chengtou/contracts";
import { runTechnicalWriting } from "./run-technical-writing";
import type { DraftProgress, TechnicalDraftHost } from "./technical-draft-host";
import {
  rethrowDraftError,
  stop,
  throwIfAborted,
} from "./technical-draft-stop";

export {
  TechnicalDraftBlockedError,
  TechnicalDraftCancelledError,
} from "./technical-draft-stop";
export type { TechnicalDraftHost } from "./technical-draft-host";

export async function executeTechnicalDraft(
  host: TechnicalDraftHost,
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
): Promise<void> {
  throwIfAborted(signal);
  if (!projectId.trim()) stop("缺少项目编号，请从工作台重新授权自动制作。");

  const project = await host.projects.open(projectId);
  if (!project) stop("无法打开该项目，请确认项目仍在工作台中。");
  if (project.mode === "business")
    stop("当前项目为独立商务标，没有技术目录和正文，无法自动制作技术草稿。");

  report("开始自动制作技术草稿。");
  const analysis = await confirmTechnicalAnalysis(
    host.projects,
    projectId,
    signal,
    report,
  );
  await adoptTechnicalOutline(host, projectId, analysis, signal, report);
  await confirmTechnicalPeriod(host.projects, projectId, signal, report);
  const remaining = await runTechnicalWriting(host, projectId, signal, report);
  throwIfAborted(signal);
  if (remaining) {
    report(remaining);
    return;
  }
  report(
    `技术草稿自动制作完成。请抽查目录、${periodNoun(await periodKindOf(host.projects, projectId))}和正文后再导出。`,
  );
}

export async function runTechnicalDraft(
  projectId: string,
  signal: AbortSignal,
  report: (message: string) => void,
  authorizedRevision?: string,
): Promise<void> {
  try {
    await executeTechnicalDraft(
      {
        projects: window.projects,
        settings: window.settings,
        authorizedRevision,
      },
      projectId,
      signal,
      report,
    );
  } catch (error) {
    rethrowDraftError(error, "自动制作未完成，请按提示处理后重试。");
  }
}
