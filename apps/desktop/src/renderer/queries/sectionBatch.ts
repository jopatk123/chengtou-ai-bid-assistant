import type {
  SectionBatchActionResult,
  SectionBatchItemStatus,
  SectionBatchStatus,
  StartSectionBatchResult,
} from "@chengtou/contracts";
import type { Tone } from "../components/Badge";

export function sectionBatchPreviewKey(projectId: string) {
  return ["section-batch-preview", projectId] as const;
}

export function sectionBatchKey(projectId: string) {
  return ["section-batch", projectId, "latest"] as const;
}

export const sectionBatchStatusLabel: Record<SectionBatchStatus, string> = {
  running: "正在批量生成",
  paused: "已暂停",
  completed: "批量已完成",
  cancelled: "批量已取消",
  interrupted: "批量已中断",
};

export const sectionBatchItemMeta: Record<
  SectionBatchItemStatus,
  { label: string; tone: Tone }
> = {
  queued: { label: "待发送", tone: "pending" },
  running: { label: "生成中", tone: "running" },
  completed: { label: "已完成", tone: "done" },
  failed: { label: "失败", tone: "failed" },
  cancelled: { label: "已取消", tone: "neutral" },
  blocked: { label: "未发送", tone: "stale" },
  interrupted: { label: "已中断", tone: "stale" },
};

export const retryableBatchItemStatuses = new Set<SectionBatchItemStatus>([
  "failed",
  "blocked",
  "cancelled",
  "interrupted",
]);

export type SectionBatchAction =
  | { kind: "pause" | "resume" | "cancel"; batchId: string }
  | { kind: "retry"; batchId: string; chapterId: string };

export function runSectionBatchAction(
  projectId: string,
  action: SectionBatchAction,
): Promise<SectionBatchActionResult> {
  if (action.kind === "retry")
    return window.projects.retrySectionBatchItem(
      projectId,
      action.batchId,
      action.chapterId,
    );
  return action.kind === "pause"
    ? window.projects.pauseSectionBatch(projectId, action.batchId)
    : action.kind === "resume"
      ? window.projects.resumeSectionBatch(projectId, action.batchId)
      : window.projects.cancelSectionBatch(projectId, action.batchId);
}

export const sectionBatchStartMessages: Record<
  Exclude<StartSectionBatchResult, { status: "started" }>["status"],
  string
> = {
  invalid_request: "本次请求无效，请刷新清单后重试。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  input_changed: "所选小节的材料已有变化，请刷新清单后重新选择。",
  already_running: "已有未结束的批量，请先暂停或取消。",
  empty: "请至少选择一个小节。",
};

export const sectionBatchActionMessages: Record<
  Exclude<SectionBatchActionResult, { status: "ok" }>["status"],
  string
> = {
  invalid_request: "本次操作无效，请刷新后重试。",
  not_found: "批量状态已变化，请刷新后重试。",
  not_running: "批量状态已变化，请刷新后重试。",
  not_retryable: "该小节当前不可重试。",
  already_running: "已有其他未结束的批量，请先处理。",
  input_changed: "该小节的材料已有变化，请重新核对后再试。",
  settings_changed: "模型配置已有变化，请核对最新配置后再试。",
  model_unavailable: "请先在设置中保存文本模型。",
};
